'use client';

import { Language } from '@eatfit/shared';
import { useT, type I18nKey } from '@/lib/i18n';
import { useAuthStore } from '@/store/auth.store';
import { formatMoney } from '@/lib/format';

export interface HistoryEntry {
  id: string;
  type: string;
  amount: string;
  balanceAfter: string;
  createdAt: string;
  orderNumber: number | null;
}

const TYPE_LABEL: Record<string, I18nKey> = {
  deposit: 'hist_deposit',
  order_charge: 'hist_charge',
  order_refund: 'hist_refund',
  admin_debit: 'hist_debit',
};

function fmtDate(iso: string, lang: Language): string {
  const d = new Date(iso);
  return d.toLocaleString(lang === Language.Uz ? 'uz-UZ' : 'ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** История пополнений и покупок с точными датами (клиентский Mini App и админка). */
export function HistoryList({ entries }: { entries: HistoryEntry[] | undefined }) {
  const t = useT();
  const lang = useAuthStore((s) => s.client?.language ?? Language.Ru);
  const cur = t('currency');

  if (!entries?.length) {
    return <p style={{ color: 'var(--hint, #888)', fontSize: 14 }}>{t('hist_empty')}</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {entries.map((e) => {
        const n = Number(e.amount);
        const plus = n >= 0;
        const key = TYPE_LABEL[e.type];
        return (
          <div
            key={e.id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 12,
              padding: '8px 0',
              borderBottom: '1px solid rgba(128,128,128,0.2)',
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>
                {key ? t(key) : e.type}
                {e.orderNumber ? ` · ${t('hist_order')} #${e.orderNumber}` : ''}
              </div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>{fmtDate(e.createdAt, lang)}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 700, color: plus ? '#16a34a' : '#dc2626' }}>
                {plus ? '+' : '−'}
                {formatMoney(Math.abs(n))} {cur}
              </div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>
                {t('hist_balance_after')}: {formatMoney(e.balanceAfter)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
