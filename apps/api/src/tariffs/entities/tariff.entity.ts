import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseEntity } from '../../common/database/base.entity';
import { Money } from '../../common/money/money';
import { moneyTransformer } from '../../common/money/money.transformer';
import { Business } from '../../businesses/entities/business.entity';

export type TariffKind = 'weekly' | 'daily';

/** Тариф (пакет питания). Пока — справочная информация для клиентов; цены задаёт бизнес. */
@Entity('tariffs')
@Index(['businessId', 'sortOrder'])
export class Tariff extends BaseEntity {
  @ManyToOne(() => Business, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'business_id' })
  business!: Business;

  @Column({ type: 'uuid' })
  businessId!: string;

  @Column({ type: 'varchar', default: 'daily' })
  kind!: TariffKind;

  @Column({ type: 'varchar' })
  nameRu!: string;

  @Column({ type: 'varchar' })
  nameUz!: string;

  @Column({ type: 'int', default: 0 })
  mealsCount!: number;

  @Column({ type: 'int', default: 0 })
  dessertsCount!: number;

  /** На сколько дней рассчитан пакет (6 — недельный, 1 — дневной). */
  @Column({ type: 'int', default: 1 })
  daysCount!: number;

  /** Стоимость блюд (без доставки). */
  @Column({ type: 'numeric', precision: 12, scale: 2, default: 0, transformer: moneyTransformer })
  mealsPrice!: Money;

  /** Стоимость курьерской услуги за весь пакет. */
  @Column({ type: 'numeric', precision: 12, scale: 2, default: 0, transformer: moneyTransformer })
  courierFee!: Money;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  /** Позиция меню, по которой этот тариф продаётся в админке (создаётся автоматически). */
  @Column({ type: 'uuid', nullable: true })
  menuItemId!: string | null;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;
}
