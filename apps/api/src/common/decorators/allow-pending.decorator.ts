import { SetMetadata } from '@nestjs/common';

export const ALLOW_PENDING_KEY = 'allowPending';

/** Маршрут доступен клиенту, который ещё не одобрен админом (например, GET /me — экран «ожидайте»). */
export const AllowPending = () => SetMetadata(ALLOW_PENDING_KEY, true);
