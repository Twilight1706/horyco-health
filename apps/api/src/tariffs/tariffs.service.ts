import { Injectable } from '@nestjs/common';
import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ActorContextService } from '../common/cls/actor-context.service';
import { NotFoundError } from '../common/errors/domain-error';
import { Money } from '../common/money/money';
import { TransactionalRepository } from '../common/database/transactional-repository';
import { EntityTarget } from 'typeorm';
import { Tariff } from './entities/tariff.entity';
import { DEFAULT_TARIFFS, TARIFF_NOTES } from './tariffs.defaults';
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
}

@Injectable()
export class TariffsService {
  constructor(
    private readonly repo: TariffsRepository,
    private readonly actorCtx: ActorContextService,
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
    return new TariffResponseDto(await this.repo.save(tariff));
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
