import { Inject, Injectable, Optional } from '@nestjs/common';
import { Transactional } from '@nestjs-cls/transactional';
import { BalanceTransactionType, Language } from '@eatfit/shared';
import { NotFoundError } from '../../common/errors/domain-error';
import { Money } from '../../common/money/money';
import { ClientRepository } from '../clients.repository';
import { BusinessCustomersRepository } from '../../businesses/business-customers.repository';
import { BalanceRepository } from './balance.repository';
import { INotifier, NOTIFIER } from '../../common/notifications/notifier';
import { formatSum } from '../../telegram/tariffs-format';

/** Порог низкого баланса: при падении ниже клиент получает уведомление в Telegram. */
export const LOW_BALANCE_THRESHOLD = Number(process.env.LOW_BALANCE_THRESHOLD ?? 100_000);

/**
 * Единственная точка изменения баланса (архитектура §Деньги). Кошелёк — строка
 * business_customers (per-бизнес); все операции в транзакции с FOR UPDATE на строке
 * КОШЕЛЬКА; баланс может быть отрицательным (долг клиента).
 * Каждое движение пишется в append-only ledger. Идемпотентность по orderId+type
 * обеспечивается уникальным индексом ledger.
 */
@Injectable()
export class BalanceService {
  constructor(
    private readonly clients: ClientRepository,
    private readonly wallets: BusinessCustomersRepository,
    private readonly ledger: BalanceRepository,
    @Optional() @Inject(NOTIFIER) private readonly notifier?: INotifier,
  ) {}

  /** Пополнение (только админом — вызывается из DepositsService). */
  @Transactional()
  deposit(
    clientId: string,
    businessId: string,
    amount: Money,
    idempotencyKey: string | null = null,
  ): Promise<ApplyResult> {
    return this.apply(clientId, businessId, amount, BalanceTransactionType.Deposit, null, idempotencyKey);
  }

  /** Ручное списание админом (коррекция баланса). Баланс может уйти в минус. */
  @Transactional()
  adminDebit(
    clientId: string,
    businessId: string,
    amount: Money,
    idempotencyKey: string | null = null,
  ): Promise<ApplyResult> {
    return this.apply(
      clientId,
      businessId,
      Money.zero().subtract(amount),
      BalanceTransactionType.AdminDebit,
      null,
      idempotencyKey,
    );
  }

  /** Списание за заказ. */
  @Transactional()
  charge(clientId: string, businessId: string, amount: Money, orderId: string): Promise<ApplyResult> {
    return this.apply(
      clientId,
      businessId,
      Money.zero().subtract(amount),
      BalanceTransactionType.OrderCharge,
      orderId,
      `charge:${orderId}`,
    );
  }

  /** Возврат при отмене заказа. */
  @Transactional()
  refund(clientId: string, businessId: string, amount: Money, orderId: string): Promise<ApplyResult> {
    return this.apply(clientId, businessId, amount, BalanceTransactionType.OrderRefund, orderId, `refund:${orderId}`);
  }

  /** Текущий баланс клиента у бизнеса (кошелька может ещё не быть — тогда ноль). */
  async balanceOf(clientId: string, businessId: string): Promise<Money> {
    const wallet = await this.wallets.find(businessId, clientId);
    return wallet?.balance ?? Money.zero();
  }

  private async apply(
    clientId: string,
    businessId: string,
    delta: Money,
    type: BalanceTransactionType,
    orderId: string | null,
    idempotencyKey: string | null,
  ): Promise<ApplyResult> {
    const client = await this.clients.findById(clientId);
    if (!client) {
      throw new NotFoundError('Клиент не найден');
    }

    // Кошелёк создаётся лениво и блокируется FOR UPDATE — конкурентные операции сериализуются.
    const wallet = await this.wallets.findForUpdateOrCreate(businessId, clientId);

    // Идемпотентность: проверка под блокировкой кошелька — повторная команда с тем же
    // ключом не применяется второй раз; возвращаем уже зафиксированный баланс.
    if (idempotencyKey) {
      const existing = await this.ledger.findByIdempotencyKey(businessId, idempotencyKey);
      if (existing) {
        return { balance: wallet.balance, applied: false };
      }
    }

    // Баланс может уходить в минус: клиент оплачивает позже, долг виден в карточке клиента.
    const previousBalance = wallet.balance;
    const newBalance = wallet.balance.add(delta);

    wallet.balance = newBalance;
    await this.wallets.save(wallet);
    await this.ledger.create({
      businessId,
      clientId,
      type,
      amount: delta,
      balanceAfter: newBalance,
      orderId,
      idempotencyKey,
    });
    if (delta.isNegative()) {
      this.notifyLowBalance(businessId, client, previousBalance, newBalance);
    }
    return { balance: newBalance, applied: true };
  }

  /**
   * Уведомление клиенту, когда баланс пересёк порог (ниже 100 000) или ушёл в минус.
   * Только в момент пересечения — без спама при каждом следующем списании.
   */
  private notifyLowBalance(
    businessId: string,
    client: { telegramId: string | null; language?: Language | null },
    before: Money,
    after: Money,
  ): void {
    if (!this.notifier || !client.telegramId) return;
    const threshold = LOW_BALANCE_THRESHOLD;
    const crossedDebt = !before.isNegative() && after.isNegative();
    const crossedLow = Number(before.toString()) >= threshold && Number(after.toString()) < threshold;
    if (!crossedDebt && !crossedLow) return;

    const uz = client.language === Language.Uz;
    const bal = formatSum(after.toString());
    const text = crossedDebt
      ? uz
        ? `⚠️ Balansingiz minusga tushdi: ${bal} so‘m. Iltimos, hisobingizni to‘ldiring.`
        : `⚠️ Ваш баланс ушёл в минус: ${bal} сум. Пожалуйста, пополните баланс.`
      : uz
        ? `⚠️ Balansingiz ${formatSum(threshold)} so‘mdan kam: ${bal} so‘m. Iltimos, hisobingizni to‘ldiring.`
        : `⚠️ Ваш баланс ниже ${formatSum(threshold)} сум: ${bal} сум. Пожалуйста, пополните баланс.`;
    void this.notifier.notifyUser(businessId, client.telegramId, text).catch(() => undefined);
  }
}

/** Результат проводки: баланс кошелька после операции и был ли он реально применён (vs дедуп). */
export interface ApplyResult {
  balance: Money;
  applied: boolean;
}
