import { Injectable } from '@nestjs/common';
import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { EntityTarget } from 'typeorm';
import { OrderStatus, Role } from '@eatfit/shared';
import { ActorContextService } from '../common/cls/actor-context.service';
import { AuditService } from '../audit/audit.service';
import { ForbiddenError, NotFoundError } from '../common/errors/domain-error';
import { Money } from '../common/money/money';
import { TransactionalRepository } from '../common/database/transactional-repository';
import { BusinessesRepository } from '../businesses/businesses.repository';
import { Expense, EXPENSE_CATEGORIES } from './entities/expense.entity';
import { CreateExpenseDto } from './dto/create-expense.dto';

export class ExpenseResponseDto {
  id: string;
  category: string;
  amount: string;
  note: string | null;
  spentOn: string;
  createdAt: Date;

  constructor(e: Expense) {
    this.id = e.id;
    this.category = e.category;
    this.amount = e.amount.toString();
    this.note = e.note;
    this.spentOn = typeof e.spentOn === 'string' ? e.spentOn.slice(0, 10) : String(e.spentOn);
    this.createdAt = e.createdAt;
  }
}

export interface FinanceStats {
  from: string;
  to: string;
  ordersDone: number;
  itemsSold: number;
  revenue: string;
  expensesTotal: string;
  salaryTotal: string;
  profit: string;
  expensesByCategory: Array<{ category: string; amount: string }>;
  daily: Array<{ date: string; revenue: string; expenses: string; profit: string }>;
  topItems: Array<{ name: string; quantity: number; revenue: string }>;
  depositsTotal: string;
  clientDebt: string;
  clientCredit: string;
}

@Injectable()
export class ExpensesRepository extends TransactionalRepository<Expense> {
  protected readonly entity: EntityTarget<Expense> = Expense;

  constructor(txHost: TransactionHost<TransactionalAdapterTypeOrm>) {
    super(txHost);
  }

  create(data: Partial<Expense>): Promise<Expense> {
    return this.repo.save(this.repo.create(data));
  }

  findById(businessId: string, id: string): Promise<Expense | null> {
    return this.repo.findOne({ where: { businessId, id } });
  }

  async remove(e: Expense): Promise<void> {
    await this.repo.remove(e);
  }

  list(businessId: string, from: string, to: string): Promise<Expense[]> {
    return this.repo
      .createQueryBuilder('e')
      .where('e.business_id = :businessId', { businessId })
      .andWhere('e.spent_on >= :from AND e.spent_on <= :to', { from, to })
      .orderBy('e.spent_on', 'DESC')
      .addOrderBy('e.created_at', 'DESC')
      .getMany();
  }

  /** Сырой SQL-агрегат для панели прибыли/убытка. */
  query<T>(sql: string, params: unknown[]): Promise<T[]> {
    return this.txHost.tx.query(sql, params);
  }
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly repo: ExpensesRepository,
    private readonly actorCtx: ActorContextService,
    private readonly businesses: BusinessesRepository,
    private readonly audit: AuditService,
  ) {}

  private async tzOffset(businessId: string): Promise<number> {
    return (await this.businesses.findById(businessId))?.tzOffsetHours ?? 5;
  }

  /** Сегодняшняя локальная дата бизнеса (YYYY-MM-DD). */
  async localToday(): Promise<string> {
    return this.localDate(this.actorCtx.getBusinessIdOrThrow());
  }

  /** Локальная дата бизнеса (YYYY-MM-DD) со сдвигом в днях. */
  private async localDate(businessId: string, shiftDays = 0): Promise<string> {
    const off = await this.tzOffset(businessId);
    const d = new Date(Date.now() + off * 3_600_000 + shiftDays * 86_400_000);
    return d.toISOString().slice(0, 10);
  }

  @Transactional()
  async create(dto: CreateExpenseDto): Promise<ExpenseResponseDto> {
    const actor = this.actorCtx.getOrThrow();
    const spentOn = dto.date ?? (await this.localDate(actor.businessId));
    const e = await this.repo.create({
      businessId: actor.businessId,
      createdById: actor.userId,
      category: dto.category,
      amount: Money.fromMajor(dto.amount),
      note: dto.note?.trim() || null,
      spentOn,
    });
    await this.audit.log({
      action: 'expense.create',
      entityType: 'expense',
      entityId: e.id,
      summary: `Расход (${dto.category}): ${dto.amount} сум${dto.note ? ` — ${dto.note}` : ''}`,
    });
    return new ExpenseResponseDto(e);
  }

  async list(from?: string, to?: string): Promise<ExpenseResponseDto[]> {
    const businessId = this.actorCtx.getBusinessIdOrThrow();
    const today = await this.localDate(businessId);
    const rows = await this.repo.list(businessId, from ?? today, to ?? today);
    return rows.map((e) => new ExpenseResponseDto(e));
  }

  @Transactional()
  async remove(id: string): Promise<{ deleted: true }> {
    const actor = this.actorCtx.getOrThrow();
    const e = await this.repo.findById(actor.businessId, id);
    if (!e) throw new NotFoundError('Расход не найден');
    // Повар может удалить только свою запись; админ — любую.
    if (actor.role === Role.Cook && e.createdById !== actor.userId) {
      throw new ForbiddenError('Можно удалять только свои расходы');
    }
    await this.audit.log({
      action: 'expense.delete',
      entityType: 'expense',
      entityId: e.id,
      summary: `Расход удалён (${e.category}): ${e.amount.toString()} сум`,
    });
    await this.repo.remove(e);
    return { deleted: true };
  }

  /** Панель прибыли/убытка за период (локальные даты бизнеса, включительно). */
  async stats(from?: string, to?: string): Promise<FinanceStats> {
    const businessId = this.actorCtx.getBusinessIdOrThrow();
    const off = await this.tzOffset(businessId);
    const monthStart = (await this.localDate(businessId)).slice(0, 8) + '01';
    const f = from ?? monthStart;
    const t = to ?? (await this.localDate(businessId));
    // Границы периода в UTC: локальная полночь f … полночь после t.
    const startUtc = new Date(Date.parse(`${f}T00:00:00Z`) - off * 3_600_000);
    const endUtc = new Date(Date.parse(`${t}T00:00:00Z`) + 86_400_000 - off * 3_600_000);
    const done = OrderStatus.Done;

    const [rev] = await this.repo.query<{ revenue: string; n: string }>(
      `SELECT COALESCE(SUM(total), 0)::text AS revenue, count(*)::text AS n
       FROM orders WHERE business_id = $1 AND status = $2 AND created_at >= $3 AND created_at < $4`,
      [businessId, done, startUtc, endUtc],
    );
    const [units] = await this.repo.query<{ units: string }>(
      `SELECT COALESCE(SUM(oi.quantity), 0)::text AS units
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.business_id = $1 AND o.status = $2 AND o.created_at >= $3 AND o.created_at < $4`,
      [businessId, done, startUtc, endUtc],
    );
    const byCat = await this.repo.query<{ category: string; amount: string }>(
      `SELECT category, SUM(amount)::text AS amount FROM expenses
       WHERE business_id = $1 AND spent_on >= $2 AND spent_on <= $3
       GROUP BY category ORDER BY SUM(amount) DESC`,
      [businessId, f, t],
    );
    const revDaily = await this.repo.query<{ d: string; revenue: string }>(
      `SELECT to_char(created_at + ($5 || ' hours')::interval, 'YYYY-MM-DD') AS d, SUM(total)::text AS revenue
       FROM orders WHERE business_id = $1 AND status = $2 AND created_at >= $3 AND created_at < $4
       GROUP BY 1`,
      [businessId, done, startUtc, endUtc, String(off)],
    );
    const expDaily = await this.repo.query<{ d: string; amount: string }>(
      `SELECT to_char(spent_on, 'YYYY-MM-DD') AS d, SUM(amount)::text AS amount FROM expenses
       WHERE business_id = $1 AND spent_on >= $2 AND spent_on <= $3 GROUP BY 1`,
      [businessId, f, t],
    );
    const top = await this.repo.query<{ name: string; quantity: string; revenue: string }>(
      `SELECT COALESCE(mi.name_ru, cb.name_ru, '—') AS name, SUM(oi.quantity)::text AS quantity,
              SUM(oi.quantity * oi.price_at_order)::text AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
       LEFT JOIN combos cb ON cb.id = oi.combo_id
       WHERE o.business_id = $1 AND o.status = $2 AND o.created_at >= $3 AND o.created_at < $4
       GROUP BY COALESCE(mi.name_ru, cb.name_ru, '—') ORDER BY SUM(oi.quantity) DESC LIMIT 20`,
      [businessId, done, startUtc, endUtc],
    );
    const [dep] = await this.repo.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0)::text AS total FROM balance_transactions
       WHERE business_id = $1 AND type = 'deposit' AND created_at >= $2 AND created_at < $3`,
      [businessId, startUtc, endUtc],
    );
    const [bal] = await this.repo.query<{ debt: string; credit: string }>(
      `SELECT COALESCE(SUM(CASE WHEN balance < 0 THEN -balance ELSE 0 END), 0)::text AS debt,
              COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0)::text AS credit
       FROM business_customers WHERE business_id = $1`,
      [businessId],
    );

    const revenue = Number(rev?.revenue ?? 0);
    const expensesTotal = byCat.reduce((s, r) => s + Number(r.amount), 0);
    const salary = Number(byCat.find((r) => r.category === 'salary')?.amount ?? 0);

    const dates = new Map<string, { revenue: number; expenses: number }>();
    const ensure = (d: string) => dates.get(d) ?? dates.set(d, { revenue: 0, expenses: 0 }).get(d)!;
    for (const r of revDaily) ensure(r.d).revenue += Number(r.revenue);
    for (const r of expDaily) ensure(r.d).expenses += Number(r.amount);

    return {
      from: f,
      to: t,
      ordersDone: Number(rev?.n ?? 0),
      itemsSold: Number(units?.units ?? 0),
      revenue: String(revenue),
      expensesTotal: String(expensesTotal),
      salaryTotal: String(salary),
      profit: String(revenue - expensesTotal),
      expensesByCategory: byCat.map((r) => ({ category: r.category, amount: r.amount })),
      daily: [...dates.entries()]
        .sort(([a], [b]) => (a < b ? 1 : -1))
        .map(([date, v]) => ({
          date,
          revenue: String(v.revenue),
          expenses: String(v.expenses),
          profit: String(v.revenue - v.expenses),
        })),
      topItems: top.map((r) => ({ name: r.name, quantity: Number(r.quantity), revenue: r.revenue })),
      depositsTotal: dep?.total ?? '0',
      clientDebt: bal?.debt ?? '0',
      clientCredit: bal?.credit ?? '0',
    };
  }
}

export { EXPENSE_CATEGORIES };
