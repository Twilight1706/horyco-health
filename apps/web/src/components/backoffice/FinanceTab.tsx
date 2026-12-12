'use client';

import { useState } from 'react';
import { useT, type I18nKey } from '@/lib/i18n';
import { formatMoney } from '@/lib/format';
import { isoDay, useFinanceStats } from '@/lib/finance-queries';
import { PageContainer } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  const color = tone === 'good' ? 'text-green-600' : tone === 'bad' ? 'text-red-600' : '';
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className={`text-lg font-bold tabular-nums ${color}`}>{value}</div>
      </CardContent>
    </Card>
  );
}

/** Панель статистики: выручка, расходы, зарплаты, прибыль/убыток по периодам. */
export function FinanceTab() {
  const t = useT();
  const [from, setFrom] = useState(isoDay(-(new Date().getDate() - 1)));
  const [to, setTo] = useState(isoDay());
  const { data } = useFinanceStats(from, to);
  const cur = t('currency');
  const money = (v: string | number) => `${formatMoney(v)} ${cur}`;

  const preset = (days: number) => {
    setFrom(isoDay(-days));
    setTo(isoDay());
  };

  const profit = Number(data?.profit ?? 0);

  return (
    <PageContainer>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">{t('fin_title')}</h1>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => preset(0)}>
            {t('fin_today')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => preset(6)}>
            {t('fin_week')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFrom(isoDay(-(new Date().getDate() - 1)));
              setTo(isoDay());
            }}
          >
            {t('fin_month')}
          </Button>
          <Input type="date" className="w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input type="date" className="w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>

        {data ? (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label={t('fin_revenue')} value={money(data.revenue)} />
              <Stat label={t('fin_expenses')} value={money(data.expensesTotal)} />
              <Stat
                label={profit >= 0 ? t('fin_profit') : t('fin_loss')}
                value={money(data.profit)}
                tone={profit >= 0 ? 'good' : 'bad'}
              />
              <Stat label={t('fin_salary')} value={money(data.salaryTotal)} />
              <Stat label={t('fin_items_sold')} value={String(data.itemsSold)} />
              <Stat label={t('fin_orders_done')} value={String(data.ordersDone)} />
              <Stat label={t('fin_deposits')} value={money(data.depositsTotal)} />
              <Stat label={t('fin_debt')} value={money(data.clientDebt)} tone="bad" />
            </div>
            <Stat label={t('fin_credit')} value={money(data.clientCredit)} />

            <section className="space-y-2">
              <h2 className="text-base font-semibold">{t('fin_by_category')}</h2>
              <div className="divide-y rounded-md border">
                {data.expensesByCategory.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">{t('exp_empty')}</p>
                ) : (
                  data.expensesByCategory.map((c) => (
                    <div key={c.category} className="flex justify-between px-3 py-2 text-sm">
                      <span>{t(`exp_cat_${c.category}` as I18nKey)}</span>
                      <span className="tabular-nums font-semibold">{money(c.amount)}</span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold">{t('fin_top_items')}</h2>
              <div className="divide-y rounded-md border">
                {data.topItems.map((i) => (
                  <div key={i.name} className="flex justify-between px-3 py-2 text-sm">
                    <span>
                      {i.name} × {i.quantity}
                    </span>
                    <span className="tabular-nums font-semibold">{money(i.revenue)}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold">{t('fin_by_day')}</h2>
              <div className="divide-y rounded-md border text-sm">
                {data.daily.map((d) => (
                  <div key={d.date} className="grid grid-cols-4 gap-2 px-3 py-2 tabular-nums">
                    <span>{d.date}</span>
                    <span>{formatMoney(d.revenue)}</span>
                    <span>{formatMoney(d.expenses)}</span>
                    <span className={Number(d.profit) >= 0 ? 'text-green-600' : 'text-red-600'}>
                      {formatMoney(d.profit)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </PageContainer>
  );
}
