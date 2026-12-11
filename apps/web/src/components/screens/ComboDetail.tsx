'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Language } from '@eatfit/shared';
import { api } from '@/lib/api';
import { useCart, useDeleteCartLine } from '@/lib/queries';
import { useUpsertCartLine } from '@/lib/offers-queries';
import { useUiStore } from '@/store/ui.store';
import { useAuthStore } from '@/store/auth.store';
import { useT } from '@/lib/i18n';
import { formatMoney, pick } from '@/lib/format';
import { sumModifierDeltas } from '@/lib/pricing';
import { Stepper } from '@/components/Stepper';
import { DetailSkeleton, PriceTag } from '@/components/consumer';
import { ModifierPicker, type ModifierGroupDto } from '@/components/backoffice/ModifierPicker';
import {
  SlotPicker,
  defaultSlotSelections,
  type ComboSlotView,
} from '@/components/SlotPicker';

interface ComboDetailDto {
  id: string;
  nameRu: string;
  nameUz: string;
  descriptionRu: string | null;
  descriptionUz: string | null;
  price: string;
  originalPrice: string | null;
  photoUrl: string | null;
  slots: ComboSlotView[];
}

export function ComboDetail() {
  const comboId = useUiStore((s) => s.comboId);
  const editComboLineId = useUiStore((s) => s.editComboLineId);
  const closeCombo = useUiStore((s) => s.closeCombo);
  const t = useT();
  const lang = useAuthStore((s) => s.client?.language ?? Language.Ru);
  const { data: combo, isLoading } = useQuery({
    queryKey: ['combo', comboId],
    queryFn: () => api<ComboDetailDto>(`/combos/${comboId}`),
    enabled: Boolean(comboId),
  });
  const { data: cart } = useCart();
  const upsertLine = useUpsertCartLine();
  const deleteLine = useDeleteCartLine();
  const [slotSelections, setSlotSelections] = useState<Record<string, string>>({});
  const [modifierIds, setModifierIds] = useState<string[]>([]);
  const [prefilled, setPrefilled] = useState(false);
  const [headScrolled, setHeadScrolled] = useState(false);
  const ddRef = useRef<HTMLDivElement>(null);

  const { data: modifierGroups } = useQuery({
    queryKey: ['combo', comboId, 'modifier-groups'],
    queryFn: () => api<ModifierGroupDto[]>(`/combos/${comboId}/modifier-groups`),
    enabled: Boolean(comboId),
  });

  useEffect(() => {
    if (!combo) return;
    setSlotSelections(defaultSlotSelections(combo.slots));
    setModifierIds([]);
    setPrefilled(false);
  }, [combo?.id]);

  useEffect(() => {
    const el = ddRef.current;
    if (!el) return;
    const onScroll = () => setHeadScrolled(el.scrollTop > 8);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [comboId]);

  useEffect(() => {
    if (!editComboLineId || !cart || !combo || prefilled) return;
    const line = cart.items.find((i) => i.lineId === editComboLineId);
    if (!line || line.comboId !== combo.id) return;
    const sel: Record<string, string> = {};
    for (const slot of line.comboSlots) {
      sel[slot.slotId] = slot.menuItemId;
    }
    setSlotSelections(sel);
    setModifierIds(line.modifiers.map((m) => m.id));
    setPrefilled(true);
  }, [editComboLineId, cart, combo, prefilled]);

  const resolvedSelections = useMemo(() => {
    if (!combo) return {};
    const sel: Record<string, string> = {};
    for (const slot of combo.slots) {
      const picked = slotSelections[slot.id];
      const opt =
        (picked ? slot.options.find((o) => o.menuItemId === picked) : undefined) ??
        slot.options.find((o) => o.isDefault) ??
        slot.options[0];
      if (opt) sel[slot.id] = opt.menuItemId;
    }
    return sel;
  }, [combo, slotSelections]);

  const surchargeTotal = useMemo(() => {
    if (!combo) return 0;
    let sum = 0;
    for (const slot of combo.slots) {
      const menuItemId = resolvedSelections[slot.id];
      const opt = slot.options.find((o) => o.menuItemId === menuItemId);
      if (opt) sum += Number(opt.priceOverride);
    }
    return sum;
  }, [combo, resolvedSelections]);

  const modDelta = useMemo(
    () => sumModifierDeltas(modifierGroups, modifierIds),
    [modifierGroups, modifierIds],
  );

  const displayPrice = combo ? Number(combo.price) + surchargeTotal + modDelta : 0;

  const line = cart?.items.find((i) => {
    if (i.kind !== 'combo' || i.comboId !== comboId) return false;
    if (i.comboSlots.length !== (combo?.slots.length ?? 0)) return false;
    for (const slot of i.comboSlots) {
      if (resolvedSelections[slot.slotId] !== slot.menuItemId) return false;
    }
    const modIds = i.modifiers.map((m) => m.id).sort();
    const cur = [...modifierIds].sort();
    return JSON.stringify(modIds) === JSON.stringify(cur);
  });

  const qty = editComboLineId
    ? (cart?.items.find((i) => i.lineId === editComboLineId)?.quantity ?? 0)
    : (line?.quantity ?? 0);
  const busy = upsertLine.isPending || deleteLine.isPending;

  if (!comboId) return null;

  const change = (q: number) => {
    if (!combo) return;
    if (q <= 0) {
      const targetId = editComboLineId ?? line?.lineId;
      if (targetId) deleteLine.mutate(targetId);
      return;
    }
    upsertLine.mutate({
      kind: 'combo',
      comboId: combo.id,
      slotSelections: resolvedSelections,
      modifierIds,
      quantity: q,
      lineId: editComboLineId ?? line?.lineId,
    });
  };

  const header = (
    <div className={`dd-head${headScrolled ? ' scrolled' : ''}`}>
      <button type="button" className="dd-back" onClick={closeCombo} aria-label={t('detail_back')}>
        <ArrowLeft size={20} strokeWidth={2.25} />
      </button>
      <div className="dd-logo">
        EAT<span>&</span>FIT
      </div>
      <div className="dd-head-spacer" aria-hidden />
    </div>
  );

  if (isLoading || !combo) {
    return (
      <div className="dd" ref={ddRef}>
        {header}
        <DetailSkeleton />
      </div>
    );
  }

  const primaryName = pick(lang, combo.nameRu, combo.nameUz);
  const desc = pick(lang, combo.descriptionRu, combo.descriptionUz);

  return (
    <div className="dd" ref={ddRef}>
      {header}

      <div className="dd-hero-wrap">
        {combo.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="dd-img" src={combo.photoUrl} alt={primaryName} />
        ) : (
          <div className="dd-img dd-img-empty">{t('detail_photo_soon')}</div>
        )}
      </div>

      <div className="dd-name-block">
        <div className="dd-name">{primaryName}</div>
        {desc ? <div className="dd-desc">{desc}</div> : null}
      </div>

      <div className="dd-body">
        <SlotPicker slots={combo.slots} selections={resolvedSelections} onChange={setSlotSelections} />

        {modifierGroups && modifierGroups.length > 0 ? (
          <ModifierPicker groups={modifierGroups} selectedIds={modifierIds} onChange={setModifierIds} />
        ) : null}

        <div className="dd-price-row">
          <div>
            <PriceTag amount={displayPrice} className="dd-price" />
            {combo.originalPrice ? (
              <PriceTag amount={combo.originalPrice} className="dd-weight u-strike" />
            ) : null}
          </div>
        </div>
      </div>

      <div className="dd-bottom">
        <PriceTag amount={displayPrice} className="dd-bottom-total" />
      </div>
    </div>
  );
}
