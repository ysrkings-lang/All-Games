import { createFileRoute, Link } from '@tanstack/react-router';
import { DEPOSITS_ENABLED } from '@/game/social-policy';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminPaymentsOptions } from '@/features/account-query';
import { adminPaymentAction } from '@/features/payments.functions';
import { AccountShell } from '@/features/AccountShell';
import { pageHead } from '@/features/meta';
import { depositStatusLabel, rupees } from '@/features/deposit';
import { COINS_PER_RUPEE, MAX_RECHARGE, MIN_RECHARGE } from '@/features/recharge-policy';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/_authenticated/admin-payments')({
  head: () => pageHead('Deposits', 'Approve or reject JSK Rummy deposit payments.'),
  loader: ({ context }) => DEPOSITS_ENABLED ? context.queryClient.ensureQueryData(adminPaymentsOptions) : null,
  errorComponent: () => <AccountShell title="Admin access required"><p>Only administrators can review deposits.</p></AccountShell>,
  component: DepositsGate,
});

function Deposits() {
  const { data } = useSuspenseQuery(adminPaymentsOptions);
  const act = useServerFn(adminPaymentAction);
  const query = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  type Order = (typeof data.orders)[number];
  const pending = data.orders.filter((o) => o.status === 'pending' && o.method !== 'gateway');
  const online = data.orders.filter((o) => o.status === 'pending' && o.method === 'gateway'); // confirmed by the payment service, not by an admin
  const history = data.orders.filter((o) => o.status !== 'pending');

  async function review(o: Order, action: 'approve' | 'reject') {
    const text = action === 'approve' && o.method === 'gateway'
      ? `Confirm the online payment of ${rupees(o.amount_paise)} from ${o.player} by hand?

First open your CBS dashboard and check that order ${o.payment_reference} shows as PAID for ${rupees(o.amount_paise)}.
This adds ${o.coins.toLocaleString()} coins to their account.`
      : action === 'approve'
      ? `Approve ${rupees(o.amount_paise)} from ${o.player}?\n\nFirst check in your UPI app that ${rupees(o.amount_paise)} arrived with reference ${o.payment_reference}.\nThis adds ${o.coins.toLocaleString()} coins to their account.`
      : `Reject the payment of ${rupees(o.amount_paise)} from ${o.player}? No coins are added.`;
    if (!window.confirm(text)) return;
    setBusy(true);
    setMessage('');
    try {
      await act({ data: { action, id: o.id } });
      await Promise.all([query.invalidateQueries({ queryKey: ['admin'] }), query.invalidateQueries({ queryKey: ['account'] }), query.invalidateQueries({ queryKey: ['payment-settings'] })]);
      setMessage(action === 'approve' ? 'Approved: coins added and the payment is recorded in the audit log.' : 'Rejected and recorded in the audit log.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccountShell title="Deposits">
      <Button asChild variant="secondary"><Link to="/admin">Admin panel</Link></Button>
      <p className="my-6 max-w-xl text-sm text-muted-foreground">
        Players choose an amount from ₹{MIN_RECHARGE} to ₹{MAX_RECHARGE.toLocaleString('en-IN')} and get {COINS_PER_RUPEE} coins for every ₹1. Players pay online and the coins are added automatically when the payment service confirms the payment. Nothing needs approving here. Pay to: <strong>{data.settings?.upi_id}</strong> ({data.settings?.payee_name}).
      </p>
      {message && <p role="status" className="mb-4 text-sm">{message}</p>}

      {online.length > 0 && (
        <>
          <h2 className="mb-3 mt-10 font-bold">Started but not paid yet · {online.length}</h2>
          <p className="mb-2 text-xs text-muted-foreground">Coins are added automatically as soon as the payment service confirms a payment. These were started but not paid. You can cancel the ones that were abandoned.</p>
          {online.map((o) => (
            <div key={o.id} data-testid="online-payment" className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 text-sm">
              <span>{o.player} · {rupees(o.amount_paise)} → {o.coins.toLocaleString()} coins · order <span className="font-mono">{o.payment_reference}</span> · {new Date(o.created_at).toLocaleString()}</span>
              <Button disabled={busy} variant="outline" onClick={() => review(o, 'reject')}>Cancel</Button>
            </div>
          ))}
        </>
      )}

      <h2 className="mb-3 mt-10 font-bold">History</h2>
      {history.map((o) => (
        <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 text-sm">
          <span>{o.player} · {o.coins.toLocaleString()} coins · {rupees(o.amount_paise)}</span>
          <span className="text-muted-foreground">{depositStatusLabel(o.status)} · {new Date(o.created_at).toLocaleDateString()}</span>
        </div>
      ))}
    </AccountShell>
  );
}

/** The page body with the on/off switch applied. Used by this old address and by the new admin shell. */
export function DepositsGate() {
  return DEPOSITS_ENABLED ? <Deposits /> : <AccountShell title="Deposits"><p data-testid="switched-off">Switched off. Coins are free play coins: nothing can be bought or cashed out.</p></AccountShell>;
}
