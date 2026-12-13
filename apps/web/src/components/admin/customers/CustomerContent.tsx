'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  useDeposit,
  useWithdraw,
  useCreateAdminClient,
  useApproveClient,
  useBlockClient,
  useDeleteClient,
  useClientHistory,
  useUpdateClient,
} from '@/lib/admin-queries';
import { useClientCrm, useClientOrders } from '@/lib/offers-queries';
import { useT, useStatusText } from '@/lib/i18n';
import { formatMoney } from '@/lib/format';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { HistoryList } from '@/components/HistoryList';
import { Field, FormPageLayout } from '@/components/admin/ui';
import { toast } from 'sonner';

export function CustomerDetailContent({ clientId }: { clientId: string }) {
  const t = useT();
  const st = useStatusText();
  const router = useRouter();
  const searchParams = useSearchParams();
  const deposit = useDeposit();
  const withdraw = useWithdraw();
  const approve = useApproveClient();
  const block = useBlockClient();
  const remove = useDeleteClient();
  const update = useUpdateClient();
  const [edit, setEdit] = useState<{ name: string; phone: string; address: string } | null>(null);
  const { data: crm } = useClientCrm(clientId);
  const { data: history } = useClientHistory(clientId);
  const { data: clientOrders } = useClientOrders(clientId);
  const [amount, setAmount] = useState('');
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchParams.get('action') === 'deposit' && amountRef.current) {
      amountRef.current.focus();
    }
  }, [searchParams]);

  if (!crm) {
    return <p className="py-8 text-center text-muted-foreground">{t('loading')}</p>;
  }

  const applyPreset = (v: number) => setAmount(String(v));

  const doDelete = () => {
    if (!window.confirm(`${t('adm_delete_client')}: ${crm.name}\n\n${t('adm_delete_client_confirm')}`)) return;
    remove.mutate(crm.id, {
      onSuccess: () => {
        toast.success(t('adm_client_deleted'));
        router.push('/b/customers');
      },
      onError: (e) => toast.error((e as Error).message || t('error_generic')),
    });
  };

  const doDeposit = () => {
    const n = Number(amount);
    if (!n) return;
    deposit.mutate(
      { clientId: crm.id, amount: n },
      {
        onSuccess: () => {
          toast.success(t('adm_deposit_done'));
          setAmount('');
        },
      },
    );
  };

  const doWithdraw = () => {
    const n = Number(amount);
    if (!n) return;
    withdraw.mutate(
      { clientId: crm.id, amount: n },
      {
        onSuccess: () => {
          toast.success(t('saved'));
          setAmount('');
        },
      },
    );
  };

  return (
    <FormPageLayout backHref="/b/customers" title={crm.name}>
      <div className="space-y-6">
        {crm.status === 'pending' || crm.status === 'blocked' ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
            <Badge variant={crm.status === 'blocked' ? 'destructive' : 'default'}>
              {crm.status === 'blocked' ? t('adm_client_blocked') : t('adm_client_pending')}
            </Badge>
            <Button
              size="sm"
              disabled={approve.isPending}
              onClick={() =>
                approve.mutate(crm.id, { onSuccess: () => toast.success(t('adm_client_approved')) })
              }
            >
              {t('adm_approve')}
            </Button>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {crm.status === 'active' || !crm.status ? (
            <Button className="w-full sm:w-auto" asChild>
              <Link href={`/b/orders/new/?clientId=${crm.id}`}>{t('crm_create_order')}</Link>
            </Button>
          ) : null}
          {crm.status === 'active' || !crm.status ? (
            <Button
              variant="outline"
              disabled={block.isPending}
              onClick={() => block.mutate(crm.id)}
            >
              {t('adm_block')}
            </Button>
          ) : null}
          <Button variant="destructive" disabled={remove.isPending} onClick={doDelete}>
            {t('adm_delete_client')}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Card>
            <CardContent className="py-3">
              <p className="text-xs text-muted-foreground">{t('balance')}</p>
              <p className={`font-bold tabular-nums ${Number(crm.balance) < 0 ? 'text-red-600' : ''}`}>
                {formatMoney(crm.balance)} {t('currency')}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-3">
              <p className="text-xs text-muted-foreground">{t('phone')}</p>
              <p className="font-medium">{crm.phone ?? '—'}</p>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-3 rounded-lg border p-4">
          <Field label={t('adm_amount')}>
            <Input
              ref={amountRef}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {[50000, 100000, 200000].map((v) => (
              <Button key={v} type="button" variant="outline" size="sm" onClick={() => applyPreset(v)}>
                {formatMoney(v)}
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button disabled={deposit.isPending} onClick={doDeposit}>
              {t('adm_deposit')}
            </Button>
            <Button variant="secondary" disabled={withdraw.isPending} onClick={doWithdraw}>
              {t('adm_withdraw')}
            </Button>
          </div>
        </div>

        {clientOrders?.length ? (
          <div className="space-y-2">
            <h3 className="font-medium">{t('adm_orders')}</h3>
            {clientOrders.map((o) => (
              <Link
                key={o.id}
                href={`/b/orders/view?id=${o.id}`}
                className="block rounded-lg border p-3 text-sm hover:bg-muted/50"
              >
                <div className="flex justify-between">
                  <span>#{o.number}</span>
                  <span>{st(o.status)}</span>
                </div>
                <div className="text-muted-foreground">
                  {formatMoney(o.total)} {t('currency')}
                </div>
              </Link>
            ))}
          </div>
        ) : null}

        <div className="space-y-2 rounded-lg border p-3">
          <h3 className="text-base font-semibold">{t('cust_edit')}</h3>
          {(() => {
            const form = edit ?? {
              name: crm.name ?? '',
              phone: crm.phone ?? '',
              address: crm.address ?? '',
            };
            return (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input
                    aria-label={t('cust_edit_name')}
                    placeholder={t('cust_edit_name')}
                    value={form.name}
                    onChange={(e) => setEdit({ ...form, name: e.target.value })}
                  />
                  <Input
                    aria-label={t('cust_edit_phone')}
                    placeholder={t('cust_edit_phone')}
                    value={form.phone}
                    onChange={(e) => setEdit({ ...form, phone: e.target.value })}
                  />
                  <Input
                    aria-label={t('cust_edit_address')}
                    placeholder={t('cust_edit_address')}
                    value={form.address}
                    onChange={(e) => setEdit({ ...form, address: e.target.value })}
                  />
                </div>
                <Button
                  size="sm"
                  disabled={!edit || update.isPending}
                  onClick={() =>
                    update.mutate(
                      { id: crm.id, name: form.name, phone: form.phone, address: form.address },
                      {
                        onSuccess: () => {
                          toast.success(t('cust_edit_saved'));
                          setEdit(null);
                        },
                        onError: (e) => toast.error((e as Error).message || t('error_generic')),
                      },
                    )
                  }
                >
                  {t('save')}
                </Button>
              </>
            );
          })()}
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold">{t('hist_title')}</h3>
          <HistoryList entries={history} />
        </div>
      </div>
    </FormPageLayout>
  );
}

export function CustomerFormContent() {
  const t = useT();
  const router = useRouter();
  const createClient = useCreateAdminClient();
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');

  const submit = () => {
    if (!newName.trim() || !newPhone.trim()) return;
    createClient.mutate(
      { name: newName.trim(), phone: newPhone.trim(), address: newAddress.trim() || undefined },
      {
        onSuccess: (client) => {
          toast.success(t('adm_client_created'));
          router.push(`/b/customers/view?id=${client.id}`);
        },
        onError: () => toast.error(t('error_generic')),
      },
    );
  };

  return (
    <FormPageLayout
      backHref="/b/customers"
      title={t('adm_add_client')}
      actions={
        <Button disabled={createClient.isPending} onClick={submit}>
          {createClient.isPending ? t('loading') : t('save')}
        </Button>
      }
    >
      <div className="max-w-lg space-y-4">
        <Field label={t('adm_client_name')}>
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} />
        </Field>
        <Field label={t('phone')}>
          <Input inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
        </Field>
        <Field label={t('adm_client_address')}>
          <Input value={newAddress} onChange={(e) => setNewAddress(e.target.value)} />
        </Field>
      </div>
    </FormPageLayout>
  );
}
