'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Pencil, Plus, Trash2, Users, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminUsers, useApproveClient, useDeleteClient } from '@/lib/admin-queries';
import { useT } from '@/lib/i18n';
import { formatMoney } from '@/lib/format';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AdminEmptyState,
  DashboardPageHeader,
  DataTableShell,
  FilterBar,
  type DataTableColumn,
} from '@/components/admin/ui';
import type { ClientDto } from '@/lib/types';

export function AdminUsers() {
  const t = useT();
  const router = useRouter();
  const [q, setQ] = useState('');
  const { data: rawUsers } = useAdminUsers(q);
  const approve = useApproveClient();
  const remove = useDeleteClient();
  // Заявки, ожидающие одобрения, — наверху списка.
  const users = useMemo(
    () =>
      [...(rawUsers ?? [])].sort(
        (a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'),
      ),
    [rawUsers],
  );

  const doDelete = (u: ClientDto) => {
    if (!window.confirm(`${t('adm_delete_client')}: ${u.name}\n\n${t('adm_delete_client_confirm')}`)) return;
    remove.mutate(u.id, {
      onSuccess: () => toast.success(t('adm_client_deleted')),
      onError: (e) => toast.error((e as Error).message || t('error_generic')),
    });
  };

  const columns: DataTableColumn<ClientDto>[] = useMemo(
    () => [
      {
        key: 'name',
        header: t('adm_client_name'),
        primary: true,
        render: (u) => (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <strong>{u.name}</strong>
              {!u.telegramId ? (
                <Badge variant="outline" className="text-xs">
                  {t('crm_not_linked')}
                </Badge>
              ) : null}
              {u.status === 'pending' ? (
                <Badge className="text-xs">{t('adm_client_pending')}</Badge>
              ) : null}
              {u.status === 'blocked' ? (
                <Badge variant="destructive" className="text-xs">
                  {t('adm_client_blocked')}
                </Badge>
              ) : null}
            </div>
            {u.username ? (
              <span className="text-xs text-muted-foreground">@{u.username}</span>
            ) : null}
          </div>
        ),
      },
      {
        key: 'phone',
        header: t('phone'),
        primary: true,
        render: (u) => <span className="text-muted-foreground">{u.phone ?? '—'}</span>,
      },
      {
        key: 'balance',
        header: t('balance'),
        primary: true,
        className: 'text-right',
        render: (u) => (
          <Badge
            variant="secondary"
            className={`tabular-nums ${Number(u.balance) < 0 ? 'text-red-600' : ''}`}
          >
            {formatMoney(u.balance)} {t('currency')}
          </Badge>
        ),
      },
    ],
    [t],
  );

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        title={t('adm_users')}
        actions={
          <Button asChild>
            <Link href="/b/customers/new">
              <Plus className="h-4 w-4" />
              {t('adm_add_client')}
            </Link>
          </Button>
        }
      />

      <FilterBar
        left={
          <Input
            className="max-w-sm"
            placeholder={t('adm_search_user')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        }
      />

      <DataTableShell
        columns={columns}
        rows={users}
        keyFn={(u) => u.id}
        onRowClick={(u) => router.push(`/b/customers/view?id=${u.id}`)}
        actions={(u) => (
          <div className="flex items-center justify-end gap-1">
            {u.status === 'pending' ? (
              <Button
                size="sm"
                disabled={approve.isPending}
                onClick={() =>
                  approve.mutate(u.id, {
                    onSuccess: () => toast.success(t('adm_client_approved')),
                    onError: () => toast.error(t('error_generic')),
                  })
                }
              >
                <Check className="h-4 w-4" />
                {t('adm_approve')}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="icon"
              aria-label={t('crm_view_profile')}
              onClick={() => router.push(`/b/customers/view?id=${u.id}`)}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={t('adm_deposit')}
              onClick={() => router.push(`/b/customers/view?id=${u.id}&action=deposit`)}
            >
              <Wallet className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={t('adm_delete_client')}
              disabled={remove.isPending}
              onClick={() => doDelete(u)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
        empty={
          <AdminEmptyState
            icon={Users}
            title={t('nothing_found')}
            description={q.trim() ? t('adm_search_user') : undefined}
            action={
              !q.trim() ? (
                <Button asChild>
                  <Link href="/b/customers/new">
                    <Plus className="h-4 w-4" />
                    {t('adm_add_client')}
                  </Link>
                </Button>
              ) : undefined
            }
          />
        }
      />
    </div>
  );
}
