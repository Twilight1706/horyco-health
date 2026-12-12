import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Allergens, Category, ExtendedNutrition, Ingredient, Nutrition, NutritionDetail, PricingMode, RecipeStep, StorageHandling } from '@eatfit/shared';
import { ActorContextService } from '../common/cls/actor-context.service';
import { DefaultBusinessService } from '../businesses/default-business.service';
import { NotFoundError } from '../common/errors/domain-error';
import { Money } from '../common/money/money';
import { currentIsoWeekday } from '../common/time/weekday';
import { MenuRepository } from './menu.repository';
import { TariffsService } from '../tariffs/tariffs.service';
import { MenuItem } from './entities/menu-item.entity';
import { ModifiersService } from '../modifiers/modifiers.service';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { AllergensDto, ExtendedNutritionDto, IngredientDto, NutritionDetailDto, NutritionDto, RecipeStepDto, StorageHandlingDto } from './dto/menu-detail.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { MenuItemResponseDto } from './dto/menu-item-response.dto';

@Injectable()
export class MenuService {
  constructor(
    private readonly repo: MenuRepository,
    private readonly config: ConfigService,
    private readonly actorCtx: ActorContextService,
    private readonly defaultBusiness: DefaultBusinessService,
    private readonly modifiers: ModifiersService,
    private readonly tariffs: TariffsService,
  ) {}

  /** Резолв businessId: из актора (API) или дефолтный (публичная витрина — актора нет). */
  private async bizId(): Promise<string> {
    return this.actorCtx.get()?.businessId ?? this.defaultBusiness.getId();
  }

  async showcase(category?: Category): Promise<MenuItemResponseDto[]> {
    // Витрина — только блюда на сегодняшний день недели (по локальному TZ).
    const bizId = await this.bizId();
    const items = await this.repo.findActive(bizId, category, this.currentIsoWeekday());
    const [requiredIds, modifierGroupIds] = await Promise.all([
      this.modifiers.requiredModifierMenuItemIds(),
      this.modifiers.modifierGroupMenuItemIds(),
    ]);
    return items.map(
      (i) =>
        new MenuItemResponseDto(i, {
          hasRequiredModifiers: requiredIds.has(i.id),
          hasModifierGroups: modifierGroupIds.has(i.id),
        }),
    );
  }

  /** Текущий день недели ISO (1=Пн…7=Вс) с учётом часового пояса приложения. */
  private currentIsoWeekday(): number {
    return currentIsoWeekday(this.config.get<number>('reports.tzOffsetHours') ?? 5);
  }

  async listAll(): Promise<MenuItemResponseDto[]> {
    const bizId = await this.bizId();
    // Тарифы, базовые позиции и доставка для кнопок «быстрой продажи» в админке.
    await this.tariffs.ensureCatalog(bizId);
    const items = await this.repo.findAll(bizId);
    return items.map((i) => new MenuItemResponseDto(i));
  }

  async getEntityOrThrow(id: string): Promise<MenuItem> {
    const bizId = await this.bizId();
    const item = await this.repo.findById(bizId, id);
    if (!item) throw new NotFoundError('Блюдо не найдено');
    return item;
  }

  async getOne(id: string): Promise<MenuItemResponseDto> {
    const item = await this.getEntityOrThrow(id);
    if (!item.isActive) throw new NotFoundError('Блюдо не найдено');
    const [hasRequiredModifiers, hasModifierGroups] = await Promise.all([
      this.modifiers.hasRequiredModifiers(id),
      this.modifiers.hasModifierGroups(id),
    ]);
    return new MenuItemResponseDto(item, { hasRequiredModifiers, hasModifierGroups });
  }

  async create(dto: CreateMenuItemDto): Promise<MenuItemResponseDto> {
    const bizId = await this.bizId();
    const item = await this.repo.create({
      businessId: bizId,
      category: dto.category,
      nameRu: dto.nameRu,
      nameUz: dto.nameUz,
      descriptionRu: dto.descriptionRu ?? null,
      descriptionUz: dto.descriptionUz ?? null,
      price: Money.fromMajor(dto.price),
      pricingMode: dto.pricingMode ?? PricingMode.Fixed,
      unitKind: dto.unitKind ?? null,
      unitStep: dto.unitStep ?? null,
      unitMin: dto.unitMin ?? null,
      unitMax: dto.unitMax ?? null,
      pricePerStep: dto.pricePerStep != null ? Money.fromMajor(dto.pricePerStep) : null,
      unitDefault: dto.unitDefault ?? null,
      photoFileId: dto.photoFileId ?? null,
      photoUrl: dto.photoUrl ?? null,
      isActive: dto.isActive ?? true,
      days: dto.days ?? [],
      weightGrams: dto.weightGrams ?? null,
      price2: dto.price2 != null ? Money.fromMajor(dto.price2) : null,
      weightGrams2: dto.weightGrams2 ?? null,
      orderDeadline: normalizeDeadline(dto.orderDeadline),
      ingredients: normalizeIngredients(dto.ingredients),
      allergens: normalizeAllergens(dto.allergens),
      nutrition: normalizeNutrition(dto.nutrition),
      nutrition2: normalizeNutrition(dto.nutrition2),
      nutritionDetail: normalizeNutritionDetail(dto.nutritionDetail),
      storageHandling: normalizeStorageHandling(dto.storageHandling),
      instructions: normalizeInstructions(dto.instructions),
      tipRu: normalizeTip(dto.tipRu),
      tipUz: normalizeTip(dto.tipUz),
    });
    return new MenuItemResponseDto(item);
  }

  async update(id: string, dto: UpdateMenuItemDto): Promise<MenuItemResponseDto> {
    const item = await this.getEntityOrThrow(id);
    if (dto.category !== undefined) item.category = dto.category;
    if (dto.nameRu !== undefined) item.nameRu = dto.nameRu;
    if (dto.nameUz !== undefined) item.nameUz = dto.nameUz;
    if (dto.descriptionRu !== undefined) item.descriptionRu = dto.descriptionRu;
    if (dto.descriptionUz !== undefined) item.descriptionUz = dto.descriptionUz;
    if (dto.price !== undefined) item.price = Money.fromMajor(dto.price);
    if (dto.pricingMode !== undefined) item.pricingMode = dto.pricingMode;
    if (dto.unitKind !== undefined) item.unitKind = dto.unitKind ?? null;
    if (dto.unitStep !== undefined) item.unitStep = dto.unitStep ?? null;
    if (dto.unitMin !== undefined) item.unitMin = dto.unitMin ?? null;
    if (dto.unitMax !== undefined) item.unitMax = dto.unitMax ?? null;
    if (dto.pricePerStep !== undefined) {
      item.pricePerStep = dto.pricePerStep != null ? Money.fromMajor(dto.pricePerStep) : null;
    }
    if (dto.unitDefault !== undefined) item.unitDefault = dto.unitDefault ?? null;
    if (dto.photoFileId !== undefined) item.photoFileId = dto.photoFileId;
    if (dto.photoUrl !== undefined) item.photoUrl = dto.photoUrl;
    if (dto.isActive !== undefined) item.isActive = dto.isActive;
    if (dto.days !== undefined) item.days = dto.days;
    if (dto.weightGrams !== undefined) item.weightGrams = dto.weightGrams ?? null;
    if (dto.price2 !== undefined) item.price2 = dto.price2 != null ? Money.fromMajor(dto.price2) : null;
    if (dto.weightGrams2 !== undefined) item.weightGrams2 = dto.weightGrams2 ?? null;
    if (dto.orderDeadline !== undefined) item.orderDeadline = normalizeDeadline(dto.orderDeadline);
    if (dto.ingredients !== undefined) item.ingredients = normalizeIngredients(dto.ingredients);
    if (dto.allergens !== undefined) item.allergens = normalizeAllergens(dto.allergens);
    if (dto.nutrition !== undefined) item.nutrition = normalizeNutrition(dto.nutrition);
    if (dto.nutrition2 !== undefined) item.nutrition2 = normalizeNutrition(dto.nutrition2);
    if (dto.nutritionDetail !== undefined) item.nutritionDetail = normalizeNutritionDetail(dto.nutritionDetail);
    if (dto.storageHandling !== undefined) item.storageHandling = normalizeStorageHandling(dto.storageHandling);
    if (dto.instructions !== undefined) item.instructions = normalizeInstructions(dto.instructions);
    if (dto.tipRu !== undefined) item.tipRu = normalizeTip(dto.tipRu);
    if (dto.tipUz !== undefined) item.tipUz = normalizeTip(dto.tipUz);
    return new MenuItemResponseDto(await this.repo.save(item));
  }

  async setActive(id: string, isActive: boolean): Promise<MenuItemResponseDto> {
    const item = await this.getEntityOrThrow(id);
    item.isActive = isActive;
    return new MenuItemResponseDto(await this.repo.save(item));
  }

  async remove(id: string): Promise<void> {
    const bizId = await this.bizId();
    await this.getEntityOrThrow(id);
    await this.repo.delete(bizId, id);
  }

  /** Бинарь загруженного фото (для прокси-эндпоинта). */
  async loadPhotoBytes(id: string): Promise<{ data: Buffer; mime: string } | null> {
    const bizId = await this.bizId();
    return this.repo.findPhotoBytes(bizId, id);
  }

  /** Сохранить загруженное фото (Mini App/сайт). Сбрасывает file_id/URL — источник один. */
  async setPhoto(id: string, data: Buffer, mime: string): Promise<MenuItemResponseDto> {
    const item = await this.getEntityOrThrow(id);
    item.photoData = data;
    item.photoMime = mime;
    item.photoFileId = null;
    item.photoUrl = null;
    return new MenuItemResponseDto(await this.repo.save(item));
  }

  /** Удалить любое фото блюда. */
  async clearPhoto(id: string): Promise<MenuItemResponseDto> {
    const item = await this.getEntityOrThrow(id);
    item.photoData = null;
    item.photoMime = null;
    item.photoFileId = null;
    item.photoUrl = null;
    return new MenuItemResponseDto(await this.repo.save(item));
  }
}

/** Дедлайн "H:MM"/"HH:MM" → нормализуем в "HH:MM" (час с ведущим нулём). Пусто/мусор → null. */
function normalizeDeadline(v?: string | null): string | null {
  if (!v) return null;
  const m = v.trim().match(/^(\d{1,2}):([0-5]\d)$/);
  if (!m) return null;
  const h = Number(m[1]);
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** Состав: отбрасываем строки без названия; пустой список → null. */
function normalizeIngredients(rows?: IngredientDto[] | null): Ingredient[] | null {
  if (!rows?.length) return null;
  const cleaned = rows
    .filter((r) => r?.nameRu?.trim())
    .map<Ingredient>((r) => ({
      nameRu: r.nameRu.trim(),
      nameUz: (r.nameUz ?? '').trim(),
      grams: r.grams ?? null,
      amountText: normalizeTip(r.amountText),
      section: normalizeTip(r.section),
    }));
  return cleaned.length ? cleaned : null;
}

/** Аллергены: пустые поля → null; если всё пусто → null целиком. */
function normalizeAllergens(a?: AllergensDto | null): Allergens | null {
  if (!a) return null;
  const norm = (s?: string | null) => {
    const v = (s ?? '').trim();
    return v ? v : null;
  };
  const result: Allergens = {
    containsRu: norm(a.containsRu),
    containsUz: norm(a.containsUz),
    mayContainRu: norm(a.mayContainRu),
    mayContainUz: norm(a.mayContainUz),
  };
  return Object.values(result).some((v) => v !== null) ? result : null;
}

/** Приготовление: отбрасываем пустые шаги; пустой список → null. */
function normalizeInstructions(rows?: RecipeStepDto[] | null): RecipeStep[] | null {
  if (!rows?.length) return null;
  const cleaned = rows
    .filter((r) => r?.textRu?.trim())
    .map<RecipeStep>((r) => ({
      textRu: r.textRu.trim(),
      textUz: (r.textUz ?? r.textRu).trim(),
    }));
  return cleaned.length ? cleaned : null;
}

/** Короткий текст (tip, amountText, section): пусто → null. */
function normalizeTip(v?: string | null): string | null {
  const s = (v ?? '').trim();
  return s ? s : null;
}

/** КБЖУ: пустые значения → null; если всё пусто → null целиком. */
function normalizeNutrition(n?: NutritionDto | null): Nutrition | null {
  if (!n) return null;
  const num = (v?: number | null) => (v === null || v === undefined ? null : v);
  const result: Nutrition = {
    calories: num(n.calories),
    protein: num(n.protein),
    fat: num(n.fat),
    carbs: num(n.carbs),
  };
  return Object.values(result).some((v) => v !== null) ? result : null;
}

function normalizeExtendedNutrition(n?: ExtendedNutritionDto | null): ExtendedNutrition | null {
  if (!n) return null;
  const num = (v?: number | null) => (v === null || v === undefined ? null : v);
  const result: ExtendedNutrition = {
    calories: num(n.calories),
    protein: num(n.protein),
    fat: num(n.fat),
    carbs: num(n.carbs),
    fiber: num(n.fiber),
    saturatedFat: num(n.saturatedFat),
    sugars: num(n.sugars),
    sodium: num(n.sodium),
    potassium: num(n.potassium),
    calcium: num(n.calcium),
    magnesium: num(n.magnesium),
    iron: num(n.iron),
    vitaminA: num(n.vitaminA),
    vitaminC: num(n.vitaminC),
    vitaminE: num(n.vitaminE),
  };
  return Object.values(result).some((v) => v !== null) ? result : null;
}

function normalizeNutritionDetail(n?: NutritionDetailDto | null): NutritionDetail | null {
  if (!n) return null;
  const perPortion = normalizeExtendedNutrition(n.perPortion);
  const per100g = normalizeExtendedNutrition(n.per100g);
  if (!perPortion && !per100g) return null;
  return {
    perPortion: perPortion ?? {
      calories: null,
      protein: null,
      fat: null,
      carbs: null,
    },
    per100g: per100g ?? {
      calories: null,
      protein: null,
      fat: null,
      carbs: null,
    },
  };
}

function normalizeStorageHandling(s?: StorageHandlingDto | null): StorageHandling | null {
  if (!s) return null;
  const result: StorageHandling = {
    storageRu: normalizeTip(s.storageRu),
    reheatRu: normalizeTip(s.reheatRu),
    storageUz: normalizeTip(s.storageUz),
    reheatUz: normalizeTip(s.reheatUz),
  };
  return Object.values(result).some((v) => v !== null) ? result : null;
}
