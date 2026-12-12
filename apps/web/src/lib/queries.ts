import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Language, PaymentMethod } from '@eatfit/shared';
import { api } from './api';
import { CartDto, ClientDto, MenuItemDto, OrderDto } from './types';
import { useAuthStore } from '@/store/auth.store';

/** Витрина меню (активные блюда). */
export function useMenu() {
  return useQuery({ queryKey: ['menu'], queryFn: () => api<MenuItemDto[]>('/menu') });
}

/** Одно блюдо по id (для детальной карточки — в т.ч. по deep-link из бота). */
export function useMenuItem(id: string | null) {
  return useQuery({
    queryKey: ['menu', id],
    queryFn: () => api<MenuItemDto>(`/menu/${id}`),
    enabled: Boolean(id),
  });
}

export interface MenuComboDto {
  id: string;
  nameRu: string;
  nameUz: string;
  descriptionRu: string | null;
  descriptionUz: string | null;
  price: string;
  originalPrice: string | null;
  photoUrl: string | null;
  isActive: boolean;
}

/** Витрина активных комбо (для секции «Комбо» в меню). */
export function useMenuCombos() {
  return useQuery({ queryKey: ['combos'], queryFn: () => api<MenuComboDto[]>('/combos') });
}

/** Корзина закрыта для клиентов (заказы создаёт администратор) — запрос не выполняется. */
export function useCart() {
  return useQuery({ queryKey: ['cart'], queryFn: () => api<CartDto>('/cart'), enabled: false });
}

export interface TariffDto {
  id: string;
  kind: 'weekly' | 'daily';
  nameRu: string;
  nameUz: string;
  mealsCount: number;
  dessertsCount: number;
  daysCount: number;
  mealsPrice: string;
  courierFee: string;
  total: string;
}

export interface TariffsResponse {
  tariffs: TariffDto[];
  notes: { ru: string; uz: string };
}

/** История пополнений и покупок текущего клиента (с датами). */
export function useMyHistory() {
  return useQuery({
    queryKey: ['me', 'history'],
    queryFn: () => api<import('@/components/HistoryList').HistoryEntry[]>('/me/history'),
  });
}

/** Тарифы — справочная информация для клиента. */
export function useTariffs() {
  return useQuery({ queryKey: ['tariffs'], queryFn: () => api<TariffsResponse>('/tariffs') });
}

export function useOrders() {
  return useQuery({ queryKey: ['orders'], queryFn: () => api<OrderDto[]>('/orders') });
}

export function useAddToCart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: string | { menuItemId: string; portion?: number }) => {
      const { menuItemId, portion } = typeof v === 'string' ? { menuItemId: v, portion: 1 } : v;
      return api<CartDto>('/cart/items', {
        method: 'POST',
        body: { menuItemId, quantity: 1, portion: portion ?? 1 },
      });
    },
    onSuccess: (data) => qc.setQueryData(['cart'], data),
  });
}

export function useSetQuantity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { menuItemId: string; quantity: number; portion?: number }) =>
      api<CartDto>(`/cart/items/${v.menuItemId}`, {
        method: 'PATCH',
        body: { quantity: v.quantity, portion: v.portion ?? 1 },
      }),
    onSuccess: (data) => qc.setQueryData(['cart'], data),
  });
}

/** Изменение количества строки корзины по lineId (работает для блюд/комбо/модификаторов). */
export function usePatchCartLine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { lineId: string; quantity: number }) =>
      api<CartDto>(`/cart/lines/${v.lineId}`, {
        method: 'PATCH',
        body: { quantity: v.quantity },
      }),
    onSuccess: (data) => qc.setQueryData(['cart'], data),
  });
}

/** Удаление строки корзины по lineId. */
export function useDeleteCartLine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (lineId: string) =>
      api<CartDto>(`/cart/lines/${lineId}`, { method: 'DELETE' }),
    onSuccess: (data) => qc.setQueryData(['cart'], data),
  });
}

export function useCheckout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { paymentMethod: PaymentMethod; comment?: string }) =>
      api<OrderDto>('/orders', { method: 'POST', body: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cart'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export type ProfilePatch = Partial<{
  name: string;
  phone: string;
  address: string;
  deliveryLat: number;
  deliveryLng: number;
  language: Language;
  password: string;
}>;

export function useUpdateProfile() {
  const qc = useQueryClient();
  const setClient = useAuthStore((s) => s.setClient);
  return useMutation({
    mutationFn: (dto: ProfilePatch) => api<ClientDto>('/me', { method: 'PUT', body: dto }),
    onSuccess: (client) => {
      setClient(client);
      qc.setQueryData(['me'], client);
    },
  });
}
