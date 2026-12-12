'use client';

import { Minus } from 'lucide-react';
import { Language } from '@eatfit/shared';
import type { MenuItemDto } from '@/lib/types';
import type { ComposerLine } from '@/components/backoffice/ProductComposer';
import { useT } from '@/lib/i18n';
import { useAuthStore } from '@/store/auth.store';
import { formatMoney, pick } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface Props {
  menu: MenuItemDto[] | undefined;
  lines: ComposerLine[];
  onLinesChange: (lines: ComposerLine[]) => void;
}

/** Кнопки быстрой продажи: тарифы, блюда (45 000 / 40 000 / 20 000 / 20 000) и доставка. */
export function QuickSellPanel({ menu, lines, onLinesChange }: Props) {
  const t = useT();
  const lang = useAuthStore((s) => s.client?.language ?? Language.Ru);
  const items = (menu ?? []).filter((m) => m.isActive && m.saleGroup);

  const qtyOf = (id: string) =>
    lines.filter((l) => l.kind === 'dish' && l.menuItemId === id).reduce((n, l) => n + l.quantity, 0);

  const add = (id: string) => {
    const existing = lines.find(
      (l) => l.kind === 'dish' && l.menuItemId === id && (l.modifierIds?.length ?? 0) === 0,
    );
    if (existing) {
      onLinesChange(lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l)));
    } else {
      onLinesChange([...lines, { kind: 'dish', menuItemId: id, modifierIds: [], quantity: 1 }]);
    }
  };

  const remove = (id: string) => {
    const existing = lines.find((l) => l.kind === 'dish' && l.menuItemId === id);
    if (!existing) return;
    onLinesChange(
      existing.quantity <= 1
        ? lines.filter((l) => l !== existing)
        : lines.map((l) => (l === existing ? { ...l, quantity: l.quantity - 1 } : l)),
    );
  };

  const groups: Array<{ key: 'tariff' | 'item' | 'delivery'; title: string }> = [
    { key: 'tariff', title: t('qs_tariffs') },
    { key: 'item', title: t('qs_items') },
    { key: 'delivery', title: t('qs_delivery') },
  ];

  if (items.length === 0) return null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('qs_hint')}</p>
      {groups.map((g) => {
        const list = items.filter((m) => m.saleGroup === g.key);
        if (list.length === 0) return null;
        return (
          <div key={g.key} className="space-y-2">
            <h3 className="text-sm font-semibold">{g.title}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {list.map((m) => {
                const qty = qtyOf(m.id);
                return (
                  <div key={m.id} className="relative">
                    <Button
                      type="button"
                      variant={qty > 0 ? 'default' : 'outline'}
                      className="h-auto w-full flex-col items-start gap-1 whitespace-normal py-3 text-left"
                      onClick={() => add(m.id)}
                    >
                      <span className="text-sm font-semibold leading-tight">
                        {pick(lang, m.nameRu, m.nameUz)}
                      </span>
                      <span className="text-xs tabular-nums opacity-80">
                        {formatMoney(m.price)} {t('currency')}
                      </span>
                    </Button>
                    {qty > 0 ? (
                      <div className="absolute right-1 top-1 flex items-center gap-1">
                        <Badge variant="secondary" className="tabular-nums">
                          ×{qty}
                        </Badge>
                        <Button
                          type="button"
                          size="icon"
                          variant="secondary"
                          className="h-6 w-6"
                          aria-label="−"
                          onClick={() => remove(m.id)}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
