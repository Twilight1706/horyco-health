import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export const EXPENSE_CATEGORIES = [
  'ingredients',
  'salary',
  'rent',
  'utilities',
  'delivery',
  'equipment',
  'marketing',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface ExpenseDto {
  id: string;
  category: ExpenseCategory;
  amount: string;
  note: string | null;
  spentOn: string;
  createdAt: string;
}

export interface FinanceStats {
  from: string;
  to: string;
  ordersDone: number;
  itemsSold: number;
  revenue: string;
  expensesTotal: string;
  salaryTotal: string;
  profit: string;
  expensesByCategory: Array<{ category: string; amount: string }>;
  daily: Array<{ date: string; revenue: string; expenses: string; profit: string }>;
  topItems: Array<{ name: string; quantity: number; revenue: string }>;
  depositsTotal: string;
  clientDebt: string;
  clientCredit: string;
}

export function useExpenses(from: string, to: string) {
  return useQuery({
    queryKey: ['admin', 'expenses', from, to],
    queryFn: () => api<ExpenseDto[]>(`/admin/expenses?from=${from}&to=${to}`),
  });
}

export function useCreateExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { category: ExpenseCategory; amount: number; note?: string; date?: string }) =>
      api<ExpenseDto>('/admin/expenses', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
}

export function useDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ deleted: true }>(`/admin/expenses/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
}

export function useFinanceStats(from: string, to: string) {
  return useQuery({
    queryKey: ['admin', 'finance', from, to],
    queryFn: () => api<FinanceStats>(`/admin/finance/stats?from=${from}&to=${to}`),
  });
}

/** YYYY-MM-DD по локальному времени устройства со сдвигом в днях. */
export function isoDay(shift = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + shift);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export interface AuditRowDto {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string;
}

export function useAudit(action?: string) {
  return useQuery({
    queryKey: ['admin', 'audit', action ?? ''],
    queryFn: () => api<AuditRowDto[]>(`/admin/audit?limit=200${action ? `&action=${action}` : ''}`),
    refetchInterval: 30_000,
  });
}
