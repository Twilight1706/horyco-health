import { Injectable } from '@nestjs/common';
import { EntityTarget } from 'typeorm';
import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { TransactionalRepository } from '../../common/database/transactional-repository';
import { BalanceTransaction } from './entities/balance-transaction.entity';

@Injectable()
export class BalanceRepository extends TransactionalRepository<BalanceTransaction> {
  protected readonly entity: EntityTarget<BalanceTransaction> = BalanceTransaction;

  constructor(txHost: TransactionHost<TransactionalAdapterTypeOrm>) {
    super(txHost);
  }

  create(data: Partial<BalanceTransaction>): Promise<BalanceTransaction> {
    return this.repo.save(this.repo.create(data));
  }

  findByClient(businessId: string, clientId: string): Promise<BalanceTransaction[]> {
    return this.repo.find({ where: { clientId, businessId }, order: { createdAt: 'DESC' } });
  }

  /** История движений по балансу клиента с номерами заказов (для клиента и админа). */
  async historyWithOrders(
    businessId: string,
    clientId: string,
    limit = 300,
  ): Promise<
    Array<{
      id: string;
      type: string;
      amount: string;
      balanceAfter: string;
      createdAt: Date;
      orderNumber: number | null;
    }>
  > {
    const rows: Array<{
      id: string;
      type: string;
      amount: string;
      balance_after: string;
      created_at: Date;
      order_number: number | null;
    }> = await this.txHost.tx.query(
      `SELECT bt.id, bt.type, bt.amount::text AS amount, bt.balance_after::text AS balance_after,
              bt.created_at, o.order_number
       FROM balance_transactions bt
       LEFT JOIN orders o ON o.id = bt.order_id
       WHERE bt.business_id = $1 AND bt.client_id = $2
       ORDER BY bt.created_at DESC
       LIMIT $3`,
      [businessId, clientId, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      amount: r.amount,
      balanceAfter: r.balance_after,
      createdAt: r.created_at,
      orderNumber: r.order_number ?? null,
    }));
  }

  /** Проводка по ключу идемпотентности (scoped by business for tenant safety). */
  findByIdempotencyKey(businessId: string, key: string): Promise<BalanceTransaction | null> {
    return this.repo.findOne({ where: { idempotencyKey: key, businessId } });
  }
}
