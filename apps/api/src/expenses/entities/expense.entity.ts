import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseEntity } from '../../common/database/base.entity';
import { Money } from '../../common/money/money';
import { moneyTransformer } from '../../common/money/money.transformer';
import { Business } from '../../businesses/entities/business.entity';

export const EXPENSE_CATEGORIES = [
  'ingredients',
  'salary',
  'rent',
  'utilities',
  'delivery',
  'equipment',
  'marketing',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** Расход бизнеса (закупка продуктов, зарплата, аренда ...). Вносит повар/админ. */
@Entity('expenses')
@Index(['businessId', 'spentOn'])
export class Expense extends BaseEntity {
  @ManyToOne(() => Business, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'business_id' })
  business!: Business;

  @Column({ type: 'uuid' })
  businessId!: string;

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @Column({ type: 'varchar', default: 'other' })
  category!: ExpenseCategory;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: moneyTransformer })
  amount!: Money;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  /** Дата расхода (локальная дата бизнеса, YYYY-MM-DD). */
  @Column({ type: 'date' })
  spentOn!: string;
}
