'use client';

import { useEffect } from 'react';
import { getStartParam } from '@/lib/telegram';
import { useAuthStore } from '@/store/auth.store';
import { useUiStore } from '@/store/ui.store';
import { useT } from '@/lib/i18n';
import { BottomNav } from './BottomNav';
import { MenuScreen } from './screens/MenuScreen';
import { DishDetail } from './screens/DishDetail';
import { TariffsScreen } from './screens/TariffsScreen';
import { OrdersScreen } from './screens/OrdersScreen';
import { ComboDetail } from './screens/ComboDetail';
import { ProfileScreen } from './screens/ProfileScreen';
import { OfferCompositionScreen } from './screens/OfferCompositionScreen';

/** Каркас Mini App: вкладки + нижняя навигация (регистрация — при checkout в CartScreen). */
export function AppShell() {
  const t = useT();
  const client = useAuthStore((s) => s.client);
  const tab = useUiStore((s) => s.tab);
  const detailId = useUiStore((s) => s.detailId);
  const openDetail = useUiStore((s) => s.openDetail);
  const openCombo = useUiStore((s) => s.openCombo);
  const openOfferDetails = useUiStore((s) => s.openOfferDetails);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('dish');
    const comboQuery = params.get('combo');
    const offerDetailsQuery = params.get('offer_details');
    const sp = getStartParam();
    const fromStart = sp.startsWith('dish_') ? sp.slice('dish_'.length) : null;
    const comboStart = sp.startsWith('combo_') ? sp.slice('combo_'.length) : null;
    const id = fromQuery || fromStart;
    if (offerDetailsQuery) {
      openOfferDetails(offerDetailsQuery);
    } else if (id) openDetail(id);
    else if (comboQuery || comboStart) openCombo(comboQuery ?? comboStart!);
  }, [openDetail, openCombo, openOfferDetails]);

  if (!client) return null;

  // Новый клиент ждёт одобрения админа; заблокированному доступ закрыт.
  if (client.status === 'pending' || client.status === 'blocked') {
    const blocked = client.status === 'blocked';
    return (
      <div className="app">
        <div
          className="screen"
          style={{ textAlign: 'center', paddingTop: 80, color: 'var(--hint)' }}
        >
          <div style={{ fontSize: 40 }}>{blocked ? '⛔' : '⏳'}</div>
          {!blocked && (
            <h2 className="screen-title" style={{ marginTop: 12 }}>
              {t('pending_title')}
            </h2>
          )}
          <p>{blocked ? t('blocked_text') : t('pending_text')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="screen">
        {tab === 'menu' && <MenuScreen />}
        {tab === 'tariffs' && <TariffsScreen />}
        {tab === 'orders' && <OrdersScreen />}
        {tab === 'profile' && <ProfileScreen />}
      </div>
      <BottomNav />
      {detailId && <DishDetail />}
      <ComboDetail />
      <OfferCompositionScreen />
    </div>
  );
}
