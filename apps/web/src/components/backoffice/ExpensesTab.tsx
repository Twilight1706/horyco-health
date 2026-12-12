'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useT, type I18nKey } from '@/lib/i18n';
import { formatMoney } from '@/lib/format';
import {
  EXPENSE_CATEGORIES,
  isoDay,
  useCreateExpense,
  useDeleteExpense,
  useExpenses,
  type ExpenseCategory,
} from '@/lib/finance-queries';
import { PageContainer } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** Раздел расходов: повар/админ вносит траты, список за выбранный день. */
export function ExpensesTab() {
  const t = useT();
  const [category, setCategory] = useState<ExpenseCategory>('ingredients');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(isoDay());
  const { data: list } = useExpenses(date, date);
  const create = useCreateExpense();
  const remove = useDeleteExpense();

  const total = (list ?? []).reduce((s, e) => s + Number(e.amount), 0);
  const catLabel = (c: string) => t(`exp_cat_${c}` as I18nKey);

  const submit = () => {
    const n = Number(amount.replace(/\s/g, ''));
    if (!n || n <= 0) return;
    create.mutate(
      { category, amount: n, note: note.trim() || undefined, date },
      {
        onSuccess: () => {
          toast.success(t('exp_saved'));
          setAmount('');
          setNote('');
        },
        onError: (e) => toast.error((e as Error).message || t('error_generic')),
      },
    );
  };

  return (
    <PageContainer>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">{t('exp_title')}</h1>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('exp_add')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {EXPENSE_CATEGORIES.map((c) => (
                <Button
                  key={c}
                  type="button"
                  size="sm"
                  variant={category === c ? 'default' : 'outline'}
                  onClick={() => setCategory(c)}
                >
                  {catLabel(c)}
                </Button>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                inputMode="numeric"
                placeholder={t('exp_amount')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Input
                placeholder={t('exp_note')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <Button className="w-full sm:w-auto" disabled={create.isPending} onClick={submit}>
              {create.isPending ? t('loading') : t('save')}
            </Button>
          </CardContent>
        </Card>

        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{date}</h2>
          <Badge variant="secondary" className="tabular-nums">
            {t('exp_total')}: {formatMoney(total)} {t('currency')}
          </Badge>
        </div>

        {(list ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('exp_empty')}</p>
        ) : (
          <div className="divide-y rounded-md border">
            {(list ?? []).map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div>
                  <div className="text-sm font-medium">{catLabel(e.category)}</div>
                  {e.note ? <div className="text-xs text-muted-foreground">{e.note}</div> : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums font-semibold">
                    {formatMoney(e.amount)} {t('currency')}
                  </span>
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="delete"
                    disabled={remove.isPending}
                    onClick={() =>
                      remove.mutate(e.id, {
                        onSuccess: () => toast.success(t('exp_deleted')),
                        onError: (err) => toast.error((err as Error).message || t('error_generic')),
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
