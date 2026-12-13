import { MemberRole } from '@eatfit/shared';
import { useAuthStore } from '@/store/auth.store';

/** Роль текущего сотрудника в активном бизнесе (owner | manager | cook | courier) или null. */
export function useStaffRole(): MemberRole | null {
  const businesses = useAuthStore((s) => s.staffBusinesses);
  const slug = useAuthStore((s) => s.activeBusinessSlug);
  if (!slug) return businesses[0]?.role ?? null;
  return businesses.find((b) => b.slug === slug)?.role ?? null;
}

/** Какие статусы заказа сотрудник может ставить кнопками (сервер проверяет то же самое). */
export function canSetStatus(role: MemberRole | null, status: string): boolean {
  if (role === MemberRole.Owner || role === MemberRole.Manager) return true;
  if (role === MemberRole.Cook) return ['cooking', 'ready'].includes(status);
  if (role === MemberRole.Courier) return ['delivering', 'done'].includes(status);
  return false;
}

export function isManagerRole(role: MemberRole | null): boolean {
  return role === MemberRole.Owner || role === MemberRole.Manager;
}
