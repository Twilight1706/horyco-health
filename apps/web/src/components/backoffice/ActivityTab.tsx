'use client';

import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { useAudit } from '@/lib/finance-queries';
import { PageContainer } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

function fmt(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** Журнал действий: кто (админ 1, админ 2, повар, курьер) и что сделал. */
export function ActivityTab() {
  const t = useT();
  const [filter, setFilter] = useState('');
  const { data } = useAudit(filter || undefined);

  const filters = [
    { key: '', label: t('act_all') },
    { key: 'order', label: t('act_order') },
    { key: 'balance', label: t('act_balance') },
    { key: 'client', label: t('act_client') },
    { key: 'expense', label: t('act_expense') },
    { key: 'staff', label: t('act_staff') },
  ];

  return (
    <PageContainer>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">{t('act_title')}</h1>
        <div className="flex flex-wrap gap-2">
          {filters.map((f) => (
            <Button
              key={f.key}
              size="sm"
              variant={filter === f.key ? 'default' : 'outline'}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>
        {(data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('act_empty')}</p>
        ) : (
          <div className="divide-y rounded-md border">
            {(data ?? []).map((r) => (
              <div key={r.id} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm">{r.summary}</div>
                <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary">{r.actorName ?? '—'}</Badge>
                  <span className="tabular-nums">{fmt(r.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
