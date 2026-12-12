import type { TariffKind } from './entities/tariff.entity';

/** Тарифы по умолчанию (создаются бизнесу при первом обращении, если таблица пуста). */
export interface TariffSeed {
  kind: TariffKind;
  nameRu: string;
  nameUz: string;
  mealsCount: number;
  dessertsCount: number;
  daysCount: number;
  mealsPrice: number;
  courierFee: number;
}

export const DEFAULT_TARIFFS: TariffSeed[] = [
  // Недельные пакеты — 6 дней
  { kind: 'weekly', nameRu: 'ОБЕД 6', nameUz: 'TUSHLIK 6', mealsCount: 6, dessertsCount: 0, daysCount: 6, mealsPrice: 270_000, courierFee: 30_000 },
  { kind: 'weekly', nameRu: 'ДЕНЬ 6', nameUz: 'KUNLIK 6', mealsCount: 12, dessertsCount: 0, daysCount: 6, mealsPrice: 510_000, courierFee: 30_000 },
  { kind: 'weekly', nameRu: 'СПОРТ 6', nameUz: 'SPORT 6', mealsCount: 12, dessertsCount: 6, daysCount: 6, mealsPrice: 630_000, courierFee: 30_000 },
  // Дневные пакеты
  { kind: 'daily', nameRu: 'ОБЕД', nameUz: 'TUSHLIK', mealsCount: 1, dessertsCount: 0, daysCount: 1, mealsPrice: 45_000, courierFee: 10_000 },
  { kind: 'daily', nameRu: 'ДЕНЬ', nameUz: 'KUNLIK', mealsCount: 2, dessertsCount: 0, daysCount: 1, mealsPrice: 85_000, courierFee: 10_000 },
  { kind: 'daily', nameRu: 'СПОРТ', nameUz: 'SPORT', mealsCount: 2, dessertsCount: 1, daysCount: 1, mealsPrice: 105_000, courierFee: 10_000 },
];

/** Пояснение про скидку на доставку недельных пакетов. */
export const TARIFF_NOTES = {
  ru: 'При покупке недельного пакета — скидка 50% на курьерскую услугу. Обычная доставка — 10 000 сум, для недельного пакета — 5 000 сум.',
  uz: 'Haftalik paket xaridida kuryer xizmatiga 50% chegirma taqdim etiladi. Oddiy kuryer xizmati — 10 000 so‘m, haftalik paket uchun — 5 000 so‘m.',
};

/** Позиции «быстрой продажи» в админке (кроме тарифов): цены задал владелец. */
export interface BaseProductSeed {
  group: 'item' | 'delivery';
  category: 'main' | 'drink' | 'dessert';
  nameRu: string;
  nameUz: string;
  price: number;
}

export const BASE_PRODUCTS: BaseProductSeed[] = [
  { group: 'item', category: 'main', nameRu: 'Основное блюдо', nameUz: 'Asosiy taom', price: 45_000 },
  { group: 'item', category: 'main', nameRu: 'Салат', nameUz: 'Salat', price: 40_000 },
  { group: 'item', category: 'dessert', nameRu: 'Десерт', nameUz: 'Desert', price: 20_000 },
  { group: 'item', category: 'drink', nameRu: 'Сок', nameUz: 'Sok', price: 20_000 },
  { group: 'delivery', category: 'main', nameRu: 'Курьерская доставка', nameUz: 'Kuryer xizmati', price: 10_000 },
];
