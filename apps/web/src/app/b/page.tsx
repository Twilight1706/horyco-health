'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { isManagerRole, useStaffRole } from '@/lib/staff-role';
import { useAuthStore } from '@/store/auth.store';

/** Владелец/менеджер — на дашборд; повар и курьер — сразу к заказам. */
export default function BackofficeIndexPage() {
  const router = useRouter();
  const role = useStaffRole();
  const status = useAuthStore((s) => s.status);
  useEffect(() => {
    if (status !== 'authed') return;
    router.replace(role && !isManagerRole(role) ? '/b/orders/' : '/b/dashboard/');
  }, [router, role, status]);
  return null;
}
