import { Injectable } from '@nestjs/common';
import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ActorContextService } from '../common/cls/actor-context.service';
import { AuditService } from '../audit/audit.service';
import { NotFoundError } from '../common/errors/domain-error';
import { Money } from '../common/money/money';
import { TransactionalRepository } from '../common/database/transactional-repository';
import { EntityTarget } from 'typeorm';
import { Tariff } from './entities/tariff.entity';
import { BASE_PRODUCTS, DEFAULT_TARIFFS, TARIFF_NOTES } from './tariffs.defaults';
import { UpdateTariffDto } from './dto/update-tariff.dto';

export class TariffResponseDto {
  id: string;
  kind: string;
  nameRu: string;
  nameUz: string;
  mealsCount: number;
  dessertsCount: number;
  daysCount: number;
  mealsPrice: string;
  courierFee: string;
  total: string;
  isActive: boolean;

  constructor(t: Tariff) {
    this.id = t.id;
    this.kind = t.kind;
    this.nameRu = t.nameRu;
    this.nameUz = t.nameUz;
    this.mealsCount = t.mealsCount;
    this.dessertsCount = t.dessertsCount;
    this.daysCount = t.daysCount;
    this.mealsPrice = t.mealsPrice.toString();
    this.courierFee = t.courierFee.toString();
    this.total = t.mealsPrice.add(t.courierFee).toString();
    this.isActive = t.isActive;
  }
}

@Injectable()
export class TariffsRepository extends TransactionalRepository<Tariff> {
  protected readonly entity: EntityTarget<Tariff> = Tariff;

  constructor(txHost: TransactionHost<TransactionalAdapterTypeOrm>) {
    super(txHost);
  }

  list(businessId: string, onlyActive: boolean): Promise<Tariff[]> {
    return this.repo.find({
      where: onlyActive ? { businessId, isActive: true } : { businessId },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
  }

  count(businessId: string): Promise<number> {
    return this.repo.count({ where: { businessId } });
  }

  findById(businessId: string, id: string): Promise<Tariff | null> {
    return this.repo.findOne({ where: { businessId, id } });
  }

  save(t: Tariff): Promise<Tariff> {
    return this.repo.save(t);
  }

  create(data: Partial<Tariff>): Promise<Tariff> {
    return this.repo.save(this.repo.create(data));
  }

  /** Блокировка на время засева каталога (два админа не создадут дубли). */
  async lockCatalog(businessId: string): Promise<void> {
    await this.txHost.tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`catalog:${businessId}`]);
  }

  /** Сколько позиций быстрой продажи (не тарифов) уже создавалось, включая удалённые. */
  async countBaseProducts(businessId: string): Promise<number> {
    const rows: Array<{ n: string }> = await this.txHost.tx.query(
      `SELECT count(*)::text AS n FROM menu_items
       WHERE business_id = $1 AND sale_group IN ('item', 'delivery')`,
      [businessId],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async insertMenuItem(input: {
    businessId: string;
    category: string;
    nameRu: string;
    nameUz: string;
    descriptionRu?: string | null;
    descriptionUz?: string | null;
    price: number;
    saleGroup: 'tariff' | 'item' | 'delivery';
  }): Promise<string> {
    const rows: Array<{ id: string }> = await this.txHost.tx.query(
      `INSERT INTO menu_items
         (business_id, category, name_ru, name_uz, description_ru, description_uz, price, days, sale_group)
       VALUES ($1, $2, $3, $4, $5, $6, $7, ARRAY[1,2,3,4,5,6,7], $8)
       RETURNING id`,
      [
        input.businessId,
        input.category,
        input.nameRu,
        input.nameUz,
        input.descriptionRu ?? null,
        input.descriptionUz ?? null,
        input.price,
        input.saleGroup,
      ],
    );
    return rows[0].id;
  }

  async setMenuItemPrice(businessId: string, menuItemId: string, price: string): Promise<void> {
    await this.txHost.tx.query(
      `UPDATE menu_items SET price = $3, updated_at = now() WHERE business_id = $1 AND id = $2`,
      [businessId, menuItemId, price],
    );
  }
}

@Injectable()
export class TariffsService {
  constructor(
    private readonly repo: TariffsRepository,
    private readonly actorCtx: ActorContextService,
    private readonly audit: AuditService,
  ) {}

  /** Пояснения (скидка на доставку) на двух языках. */
  notes(): { ru: string; uz: string } {
    return TARIFF_NOTES;
  }

  /** Активные тарифы бизнеса (для клиентов). Если таблица пуста — создаём тарифы по умолчанию. */
  async listActive(businessId?: string): Promise<Tariff[]> {
    const id = businessId ?? this.actorCtx.getBusinessIdOrThrow();
    await this.ensureDefaults(id);
    return this.repo.list(id, true);
  }

  async listActiveDto(): Promise<{ tariffs: TariffResponseDto[]; notes: { ru: string; uz: string } }> {
    const rows = await this.listActive();
    return { tariffs: rows.map((t) => new TariffResponseDto(t)), notes: this.notes() };
  }

  async listAllAdmin(): Promise<TariffResponseDto[]> {
    const id = this.actorCtx.getBusinessIdOrThrow();
    await this.ensureDefaults(id);
    const rows = await this.repo.list(id, false);
    return rows.map((t) => new TariffResponseDto(t));
  }

  @Transactional()
  async update(tariffId: string, dto: UpdateTariffDto): Promise<TariffResponseDto> {
    const businessId = this.actorCtx.getBusinessIdOrThrow();
    const tariff = await this.repo.findById(businessId, tariffId);
    if (!tariff) throw new NotFoundError('Тариф не найден');
    if (dto.mealsPrice !== undefined) tariff.mealsPrice = Money.fromMajor(dto.mealsPrice);
    if (dto.courierFee !== undefined) tariff.courierFee = Money.fromMajor(dto.courierFee);
    if (dto.isActive !== undefined) tariff.isActive = dto.isActive;
    const saved = await this.repo.save(tariff);
    // Цена позиции, по которой тариф продаётся в админке, всегда = блюда + курьер.
    if (saved.menuItemId && (dto.mealsPrice !== undefined || dto.courierFee !== undefined)) {
      await this.repo.setMenuItemPrice(
        businessId,
        saved.menuItemId,
        saved.mealsPrice.add(saved.courierFee).toString(),
      );
    }
    await this.audit.log({
      action: 'tariff.update',
      entityType: 'tariff',
      entityId: saved.id,
      summary: `Тариф ${saved.nameRu}: ${saved.mealsPrice.toString()} + ${saved.courierFee.toString()} сум`,
    });
    return new TariffResponseDto(saved);
  }

  /**
   * Каталог для админки: тарифы (6 позиций «Тарифы»), базовые позиции (основное блюдо, салат,
   * десерт, сок) и доставка. Создаётся один раз при первом открытии; удалённое не воскрешается.
   */
  @Transactional()
  async ensureCatalog(businessId?: string): Promise<void> {
    const id = businessId ?? this.actorCtx.getBusinessIdOrThrow();
    await this.repo.lockCatalog(id);
    await this.ensureDefaults(id);

    for (const tariff of await this.repo.list(id, false)) {
      if (tariff.menuItemId) continue;
      const uz = tariff.dessertsCount > 0 ? ` + ${tariff.dessertsCount} ta desert` : '';
      const ru = tariff.dessertsCount > 0 ? ` + ${tariff.dessertsCount} десертов` : '';
      tariff.menuItemId = await this.repo.insertMenuItem({
        businessId: id,
        category: 'main',
        nameRu: `Тариф ${tariff.nameRu}`,
        nameUz: `Tarif ${tariff.nameUz}`,
        descriptionRu: `${tariff.mealsCount} блюд${ru} + курьерская доставка`,
        descriptionUz: `${tariff.mealsCount} ta taom${uz} + kuryer xizmati`,
        price: Number(tariff.mealsPrice.add(tariff.courierFee).toString()),
        saleGroup: 'tariff',
      });
      await this.repo.save(tariff);
    }

    if ((await this.repo.countBaseProducts(id)) === 0) {
      for (const p of BASE_PRODUCTS) {
        await this.repo.insertMenuItem({
          businessId: id,
          category: p.category,
          nameRu: p.nameRu,
          nameUz: p.nameUz,
          price: p.price,
          saleGroup: p.group,
        });
      }
    }
  }

  private async ensureDefaults(businessId: string): Promise<void> {
    if ((await this.repo.count(businessId)) > 0) return;
    let order = 0;
    for (const seed of DEFAULT_TARIFFS) {
      await this.repo.create({
        businessId,
        kind: seed.kind,
        nameRu: seed.nameRu,
        nameUz: seed.nameUz,
        mealsCount: seed.mealsCount,
        dessertsCount: seed.dessertsCount,
        daysCount: seed.daysCount,
        mealsPrice: Money.fromMajor(seed.mealsPrice),
        courierFee: Money.fromMajor(seed.courierFee),
        sortOrder: order++,
        isActive: true,
      });
    }
  }
}
