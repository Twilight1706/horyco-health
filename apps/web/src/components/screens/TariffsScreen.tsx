'use client';

import { CreditCard } from 'lucide-react';
import { Language } from '@eatfit/shared';
import { useTariffs, type TariffDto } from '@/lib/queries';
import { useAuthStore } from '@/store/auth.store';
import { useT } from '@/lib/i18n';
import { formatMoney } from '@/lib/format';
import { Card, EmptyState, ListSkeleton } from '@/components/consumer';

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function mealsText(lang: Language, t: TariffDto): string {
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

/** Тарифы: только информация о ценах. Оформляет заказ администратор. */
export function TariffsScreen() {
  const t = useT();
  const lang = useAuthStore((s) => s.client?.language ?? Language.Ru);
  const { data, isLoading } = useTariffs();

  if (isLoading) return <ListSkeleton count={4} />;
  if (!data?.tariffs.length) return <EmptyState icon={CreditCard} title={t('tariffs_empty')} />;

  const uz = lang === Language.Uz;
  const cur = t('currency');
  const weekly = data.tariffs.filter((x) => x.kind === 'weekly');
  const daily = data.tariffs.filter((x) => x.kind !== 'weekly');

  const card = (x: TariffDto) => (
    <Card key={x.id} className="order-card">
      <div className="order-card-head">
        <span className="order-number">{uz ? x.nameUz : x.nameRu}</span>
      </div>
      <div>
        {mealsText(lang, x)} — {formatMoney(x.mealsPrice)} {cur}
      </div>
      <div>
        {t('tariffs_courier')} — {formatMoney(x.courierFee)} {cur}
      </div>
      <div style={{ fontWeight: 700, marginTop: 6 }}>
        {t('tariffs_total')}: {formatMoney(x.total)} {cur}
      </div>
    </Card>
  );

  return (
    <div>
      <h2 className="screen-title">{t('tariffs_title')}</h2>
      <p style={{ color: 'var(--hint)', marginTop: 0 }}>{t('tariffs_hint')}</p>
      {weekly.length > 0 && (
        <>
          <div className="cat-title">{t('tariffs_weekly')}</div>
          {weekly.map(card)}
        </>
      )}
      {daily.length > 0 && (
        <>
          <div className="cat-title">{t('tariffs_daily')}</div>
          {daily.map(card)}
        </>
      )}
      <p style={{ color: 'var(--hint)', fontSize: 13, marginTop: 12 }}>
        {uz ? data.notes.uz : data.notes.ru}
      </p>
    </div>
  );
}
