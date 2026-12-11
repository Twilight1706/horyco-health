import { Language } from '@eatfit/shared';

type Lang = Language;

export interface TariffView {
  kind: string;
  nameRu: string;
  nameUz: string;
  mealsCount: number;
  dessertsCount: number;
  mealsPrice: string;
  courierFee: string;
  total: string;
}

/** 270000.00 → «270 000». */
export function formatSum(value: string | number): string {
  const n = Math.round(Number(value));
  const sign = n < 0 ? '-' : '';
  return sign + Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function mealsLine(lang: Lang, t: TariffView): string {
  if (lang === Language.Uz) {
    return t.dessertsCount > 0
      ? `${t.mealsCount} ta taom + ${t.dessertsCount} ta desert`
      : `${t.mealsCount} ta taom`;
  }
  const meals = `${t.mealsCount} ${plural(t.mealsCount, 'блюдо', 'блюда', 'блюд')}`;
  return t.dessertsCount > 0
    ? `${meals} + ${t.dessertsCount} ${plural(t.dessertsCount, 'десерт', 'десерта', 'десертов')}`
    : meals;
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Текст со списком тарифов (справочная информация для клиента). */
export function formatTariffs(
  lang: Lang,
  tariffs: TariffView[],
  notes: { ru: string; uz: string },
): string {
  const uz = lang === Language.Uz;
  const cur = uz ? 'so‘m' : 'сум';
  const block = (t: TariffView): string =>
    [
      uz ? t.nameUz : t.nameRu,
      `${mealsLine(lang, t)} — ${formatSum(t.mealsPrice)} ${cur}`,
      `${uz ? 'Kuryer xizmati' : 'Курьерская доставка'} — ${formatSum(t.courierFee)} ${cur}`,
      `${uz ? 'Jami' : 'Итого'}: ${formatSum(t.total)} ${cur}`,
    ].join('\n');

  const weekly = tariffs.filter((t) => t.kind === 'weekly');
  const daily = tariffs.filter((t) => t.kind !== 'weekly');
  const parts: string[] = [uz ? '💳 TARIFLAR' : '💳 ТАРИФЫ'];
  if (weekly.length) {
    parts.push(
      `${uz ? 'HAFTALIK PAKETLAR — 6 KUN' : 'НЕДЕЛЬНЫЕ ПАКЕТЫ — 6 ДНЕЙ'}\n\n${weekly.map(block).join('\n\n')}`,
    );
  }
  if (daily.length) {
    parts.push(`${uz ? 'KUNLIK PAKETLAR' : 'ДНЕВНЫЕ ПАКЕТЫ'}\n\n${daily.map(block).join('\n\n')}`);
  }
  parts.push(uz ? notes.uz : notes.ru);
  return parts.join('\n\n');
}
