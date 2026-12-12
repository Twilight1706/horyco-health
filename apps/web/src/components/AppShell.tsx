'use client';

import { useAuthStore } from '@/store/auth.store';
import { useUiStore } from '@/store/ui.store';
import { useT } from '@/lib/i18n';
import { BottomNav } from './BottomNav';
import { TariffsScreen } from './screens/TariffsScreen';
import { OrdersScreen } from './screens/OrdersScreen';
import { ProfileScreen } from './screens/ProfileScreen';

/** Каркас Mini App: вкладки + нижняя навигация (регистрация — при checkout в CartScreen). */
export function AppShell() {
  const t = useT();
  const client = useAuthStore((s) => s.client);
  const tab = useUiStore((s) => s.tab);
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
        {tab === 'tariffs' && <TariffsScreen />}
        {tab === 'orders' && <OrdersScreen />}
        {tab === 'profile' && <ProfileScreen />}
      </div>
      <BottomNav />
    </div>
  );
}
