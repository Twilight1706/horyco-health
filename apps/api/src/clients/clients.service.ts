import { Inject, Injectable, Optional } from '@nestjs/common';
import { BusinessCustomerStatus, Role, normalizePhone } from '@eatfit/shared';
import { Transactional } from '@nestjs-cls/transactional';
import { ActorContextService } from '../common/cls/actor-context.service';
import { ConflictError, ForbiddenError, NotFoundError } from '../common/errors/domain-error';
import { INotifier, NOTIFIER } from '../common/notifications/notifier';
import { BusinessMembersRepository } from '../businesses/business-members.repository';
import { BalanceRepository } from './balance/balance.repository';
import { AuditService } from '../audit/audit.service';
import { Money } from '../common/money/money';
import { AnalyticsRepository } from '../analytics/analytics.repository';
import { BusinessCustomersRepository } from '../businesses/business-customers.repository';
import { ClientRepository } from './clients.repository';
import { Client } from './entities/client.entity';
import { BalanceService } from './balance/balance.service';
import {
  ClientCrmDetailDto,
  ClientCrmListItemDto,
  ClientResponseDto,
  ClientTopItemDto,
} from './dto/client-response.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateAdminClientDto } from './dto/update-admin-client.dto';
import { CreateAdminClientDto } from './dto/create-admin-client.dto';
import { hashPassword } from '../auth/password';
import { OrderRepository } from '../orders/orders.repository';

@Injectable()
export class ClientsService {
  constructor(
    private readonly clients: ClientRepository,
    private readonly actorCtx: ActorContextService,
    private readonly balance: BalanceService,
    private readonly wallets: BusinessCustomersRepository,
    private readonly analyticsRepo: AnalyticsRepository,
    private readonly orders: OrderRepository,
    private readonly members: BusinessMembersRepository,
    private readonly ledger: BalanceRepository,
    private readonly audit: AuditService,
    @Optional() @Inject(NOTIFIER) private readonly notifier?: INotifier,
  ) {}

  /** Профиль текущего пользователя (actor из CLS — без IDOR). */
  async getMyProfile(): Promise<ClientResponseDto> {
    const actor = this.actorCtx.getOrThrow();
    const client = await this.loadOrThrow(actor.userId);
    const bal = await this.balance.balanceOf(actor.userId, actor.businessId);
    const wallet = await this.wallets.find(actor.businessId, actor.userId);
    const status =
      actor.role !== Role.Client ? BusinessCustomerStatus.Active : (wallet?.status ?? BusinessCustomerStatus.Active);
    return new ClientResponseDto(client, bal, status);
  }

  async updateMyProfile(dto: UpdateProfileDto): Promise<ClientResponseDto> {
    const actor = this.actorCtx.getOrThrow();
    const client = await this.loadOrThrow(actor.userId);
    if (dto.name !== undefined) client.name = dto.name;
    if (dto.phone !== undefined) {
      const normalized = normalizePhone(dto.phone);
      await this.assertPhoneAvailable(normalized, client.id);
      const stub = await this.clients.findPhoneStub(normalized);
      if (stub && stub.id !== client.id) {
        throw new ConflictError('Этот телефон уже используется');
      }
      client.phone = normalized;
    }
    if (dto.address !== undefined) client.address = dto.address;
    if (dto.deliveryLat !== undefined) client.deliveryLat = String(dto.deliveryLat);
    if (dto.deliveryLng !== undefined) client.deliveryLng = String(dto.deliveryLng);
    if (dto.language !== undefined) client.language = dto.language;
    if (dto.password !== undefined) client.passwordHash = hashPassword(dto.password);
    const saved = await this.clients.save(client);
    const bal = await this.balance.balanceOf(actor.userId, actor.businessId);
    const wallet = await this.wallets.find(actor.businessId, actor.userId);
    const status =
      actor.role !== Role.Client ? BusinessCustomerStatus.Active : (wallet?.status ?? BusinessCustomerStatus.Active);
    return new ClientResponseDto(saved, bal, status);
  }

  // --- admin ---

  @Transactional()
  async createAdmin(dto: CreateAdminClientDto): Promise<ClientCrmListItemDto> {
    const actor = this.actorCtx.getOrThrow();
    const phone = normalizePhone(dto.phone);
    if (!phone) {
      throw new ConflictError('Укажите телефон');
    }

    let client = await this.clients.findByPhone(phone);
    if (client) {
      if (client.passwordHash || client.telegramId) {
        const wallet = await this.wallets.find(actor.businessId, client.id);
        if (wallet) {
          throw new ConflictError('Клиент уже в CRM — найдите через поиск');
        }
        await this.wallets.ensureExists(actor.businessId, client.id);
      } else {
        client.name = dto.name.trim();
        if (dto.address?.trim()) client.address = dto.address.trim();
        client = await this.clients.save(client);
        await this.wallets.ensureExists(actor.businessId, client.id);
      }
    } else {
      client = await this.clients.create({
        telegramId: null,
        passwordHash: null,
        name: dto.name.trim(),
        phone,
        address: dto.address?.trim() || null,
        role: Role.Client,
      });
      await this.wallets.ensureExists(actor.businessId, client.id);
    }

    await this.audit.log({
      action: 'client.create',
      entityType: 'client',
      entityId: client.id,
      summary: `Клиент добавлен: ${client.name}`,
    });
    const wallet = await this.wallets.find(actor.businessId, client.id);
    const bal = await this.balance.balanceOf(client.id, actor.businessId);
    const spend = await this.analyticsRepo.clientLifetimeSpend(actor.businessId, client.id);
    return new ClientCrmListItemDto(client, bal, {
      ordersCount: wallet?.ordersCount ?? 0,
      lastOrderAt: wallet?.lastOrderAt ?? null,
      lifetimeSpend: Money.fromMajor(Number(spend)),
      status: wallet?.status ?? BusinessCustomerStatus.Active,
    });
  }

  private async assertPhoneAvailable(phone: string, selfId: string): Promise<void> {
    const other = await this.clients.findByPhone(phone);
    if (!other || other.id === selfId) return;
    if (other.passwordHash || other.telegramId) {
      throw new ConflictError('Этот телефон уже зарегистрирован');
    }
  }

  async search(term?: string): Promise<ClientCrmListItemDto[]> {
    const actor = this.actorCtx.getOrThrow();
    const list = await this.clients.searchWithCrm(actor.businessId, term);
    if (!list.length) return [];

    const spendEntries = await Promise.all(
      list.map(async (row) => {
        const spend = await this.analyticsRepo.clientLifetimeSpend(actor.businessId, row.client.id);
        return [row.client.id, Money.fromMajor(Number(spend))] as const;
      }),
    );
    const spendMap = new Map(spendEntries);

    return list.map(
      (row) =>
        new ClientCrmListItemDto(row.client, Money.fromMajor(Number(row.balance)), {
          ordersCount: row.ordersCount,
          lastOrderAt: row.lastOrderAt,
          lifetimeSpend: spendMap.get(row.client.id) ?? Money.zero(),
          status: row.status,
        }),
    );
  }

  async getByIdAdmin(id: string): Promise<ClientResponseDto> {
    const actor = this.actorCtx.getOrThrow();
    const wallet = await this.wallets.find(actor.businessId, id);
    if (!wallet) {
      throw new NotFoundError('Клиент не найден');
    }
    const client = await this.loadOrThrow(id);
    const bal = await this.balance.balanceOf(id, actor.businessId);
    return new ClientResponseDto(client, bal, wallet.status);
  }

  async getCrmDetail(id: string): Promise<ClientCrmDetailDto> {
    const actor = this.actorCtx.getOrThrow();
    const wallet = await this.wallets.find(actor.businessId, id);
    if (!wallet) {
      throw new NotFoundError('Клиент не найден');
    }
    const client = await this.loadOrThrow(id);
    const bal = await this.balance.balanceOf(id, actor.businessId);
    const spendRaw = await this.analyticsRepo.clientLifetimeSpend(actor.businessId, id);
    const topRows = await this.analyticsRepo.clientTopItems(actor.businessId, id);
    const topItems: ClientTopItemDto[] = topRows.map((r) => ({
      name: r.name,
      quantity: Number(r.quantity),
    }));
    return new ClientCrmDetailDto(
      client,
      bal,
      {
        ordersCount: wallet.ordersCount,
        lastOrderAt: wallet.lastOrderAt,
        lifetimeSpend: Money.fromMajor(Number(spendRaw)),
        status: wallet.status,
      },
      topItems,
    );
  }

  async getClientOrders(id: string, limit = 20) {
    const actor = this.actorCtx.getOrThrow();
    const wallet = await this.wallets.find(actor.businessId, id);
    if (!wallet) {
      throw new NotFoundError('Клиент не найден');
    }
    const rows = await this.orders.findByClient(actor.businessId, id);
    return rows.slice(0, limit);
  }

  /** История пополнений и покупок текущего клиента с точными датами. */
  async myHistory() {
    const actor = this.actorCtx.getOrThrow();
    return this.ledger.historyWithOrders(actor.businessId, actor.userId);
  }

  /** История пополнений и покупок клиента (админ). */
  async historyForAdmin(id: string) {
    const actor = this.actorCtx.getOrThrow();
    const wallet = await this.wallets.find(actor.businessId, id);
    if (!wallet) throw new NotFoundError('Клиент не найден');
    return this.ledger.historyWithOrders(actor.businessId, id);
  }

  /** Изменить имя, телефон или адрес клиента (админ). Действие записывается в журнал. */
  @Transactional()
  async updateAdmin(id: string, dto: UpdateAdminClientDto): Promise<ClientResponseDto> {
    const actor = this.actorCtx.getOrThrow();
    const wallet = await this.wallets.find(actor.businessId, id);
    if (!wallet) throw new NotFoundError('Клиент не найден');
    const client = await this.loadOrThrow(id);
    if (client.isPlatformAdmin && client.id !== actor.userId) {
      throw new ForbiddenError('Нельзя изменить администратора платформы');
    }
    const changes: string[] = [];
    if (dto.name !== undefined && dto.name.trim() && dto.name.trim() !== client.name) {
      changes.push(`имя «${client.name}» → «${dto.name.trim()}»`);
      client.name = dto.name.trim();
    }
    if (dto.phone !== undefined) {
      const normalized = normalizePhone(dto.phone);
      if (!normalized) throw new ConflictError('Укажите телефон');
      if (normalized !== client.phone) {
        await this.assertPhoneAvailable(normalized, client.id);
        const stub = await this.clients.findPhoneStub(normalized);
        if (stub && stub.id !== client.id) throw new ConflictError('Этот телефон уже используется');
        changes.push(`телефон ${client.phone ?? '—'} → ${normalized}`);
        client.phone = normalized;
      }
    }
    if (dto.address !== undefined && (dto.address.trim() || null) !== (client.address ?? null)) {
      changes.push('адрес изменён');
      client.address = dto.address.trim() || null;
    }
    const saved = await this.clients.save(client);
    if (changes.length) {
      await this.audit.log({
        action: 'client.update',
        entityType: 'client',
        entityId: id,
        summary: `Изменены данные клиента ${saved.name}: ${changes.join('; ')}`,
      });
    }
    const bal = await this.balance.balanceOf(id, actor.businessId);
    return new ClientResponseDto(saved, bal, wallet.status);
  }

  /** Одобрить нового клиента (или вернуть заблокированного) — клиент получает уведомление в Telegram. */
  @Transactional()
  async approve(id: string): Promise<ClientResponseDto> {
    const actor = this.actorCtx.getOrThrow();
    const wallet = await this.wallets.find(actor.businessId, id);
    if (!wallet) throw new NotFoundError('Клиент не найден');
    const wasPending = wallet.status !== BusinessCustomerStatus.Active;
    await this.wallets.setStatus(actor.businessId, id, BusinessCustomerStatus.Active);
    const client = await this.loadOrThrow(id);
    await this.audit.log({
      action: 'client.approve',
      entityType: 'client',
      entityId: id,
      summary: `Клиент одобрен: ${client.name}`,
    });
    if (wasPending && client.telegramId && this.notifier) {
      const uz = client.language === 'uz';
      const text = uz
        ? '✅ Arizangiz tasdiqlandi! Endi menyu, tariflar va balansingizni ko‘rishingiz mumkin. /start ni bosing.'
        : '✅ Ваша заявка одобрена! Теперь вам доступны меню, тарифы и баланс. Нажмите /start.';
      void this.notifier.notifyUser(actor.businessId, client.telegramId, text).catch(() => undefined);
    }
    const bal = await this.balance.balanceOf(id, actor.businessId);
    return new ClientResponseDto(client, bal, BusinessCustomerStatus.Active);
  }

  @Transactional()
  async block(id: string): Promise<ClientResponseDto> {
    const actor = this.actorCtx.getOrThrow();
    await this.assertCustomerOnly(actor.businessId, id, actor.userId);
    const ok = await this.wallets.setStatus(actor.businessId, id, BusinessCustomerStatus.Blocked);
    if (!ok) throw new NotFoundError('Клиент не найден');
    const client = await this.loadOrThrow(id);
    await this.audit.log({
      action: 'client.block',
      entityType: 'client',
      entityId: id,
      summary: `Клиент заблокирован: ${client.name}`,
    });
    const bal = await this.balance.balanceOf(id, actor.businessId);
    return new ClientResponseDto(client, bal, BusinessCustomerStatus.Blocked);
  }

  /** Удалить клиента вместе с его историей в этом бизнесе (необратимо). */
  @Transactional()
  async deleteClient(id: string): Promise<{ deleted: true }> {
    const actor = this.actorCtx.getOrThrow();
    const wallet = await this.wallets.find(actor.businessId, id);
    if (!wallet) throw new NotFoundError('Клиент не найден');
    await this.assertCustomerOnly(actor.businessId, id, actor.userId);
    const doomed = await this.loadOrThrow(id);
    await this.audit.log({
      action: 'client.delete',
      entityType: 'client',
      entityId: id,
      summary: `Клиент удалён: ${doomed.name}`,
    });
    await this.wallets.deleteClientData(actor.businessId, id);
    return { deleted: true };
  }

  /** Сотрудников, платформенных админов и самого себя удалять/блокировать нельзя. */
  private async assertCustomerOnly(businessId: string, id: string, actorId: string): Promise<void> {
    if (id === actorId) throw new ForbiddenError('Нельзя изменить самого себя');
    const client = await this.loadOrThrow(id);
    if (client.isPlatformAdmin) throw new ForbiddenError('Нельзя изменить администратора платформы');
    const membership = await this.members.findActive(businessId, id);
    if (membership) throw new ForbiddenError('Это сотрудник — управляйте им в разделе «Сотрудники»');
  }

  private async loadOrThrow(id: string): Promise<Client> {
    const client = await this.clients.findById(id);
    if (!client) {
      throw new NotFoundError('Клиент не найден');
    }
    return client;
  }
}
