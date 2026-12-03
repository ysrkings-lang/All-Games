import { createFileRoute, Link } from '@tanstack/react-router';
import { WITHDRAWALS_ENABLED } from '@/game/social-policy';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminWithdrawalsOptions } from '@/features/account-query';
import { adminWithdrawalAction } from '@/features/withdrawal.functions';
import { AccountShell } from '@/features/AccountShell';
import { pageHead } from '@/features/meta';
import { rupees } from '@/features/deposit';
import { withdrawalStatusLabel } from '@/features/withdrawal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin-withdrawals')({
  head: () => pageHead('Withdrawals', 'Pay or reject JSK Rummy withdrawal requests.'),
  loader: ({ context }) => WITHDRAWALS_ENABLED ? context.queryClient.ensureQueryData(adminWithdrawalsOptions) : null,
  errorComponent: () => <AccountShell title="Admin access required"><p>Only administrators can review withdrawals (and they need the withdrawals database update).</p></AccountShell>,
  component: WithdrawalsGate,
});

function Withdrawals() {
  const { data } = useSuspenseQuery(adminWithdrawalsOptions);
  const act = useServerFn(adminWithdrawalAction);
  const query = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [refs, setRefs] = useState<Record<string, string>>({});
  const pending = data.filter((o) => o.status === 'pending');
  const history = data.filter((o) => o.status !== 'pending');

  async function review(id: string, action: 'paid' | 'rejected') {
    const o = data.find((x) => x.id === id);
    if (!o) return;
    const reference = (refs[id] ?? '').trim();
    if (action === 'paid' && reference.length < 6) { setMessage('First pay the money by bank transfer, then enter the transfer reference (UTR) here.'); return; }
    const text = action === 'paid'
      ? `Mark ${rupees(o.amount_paise)} to ${o.holder_name} as PAID?\n\nOnly do this after the bank transfer is made (reference ${reference}).`
      : `Reject the withdrawal of ${rupees(o.amount_paise)} for ${o.player}? ${o.coins.toLocaleString()} coins go back to their balance.`;
    if (!window.confirm(text)) return;
    setBusy(true);
    setMessage('');
    try {
      await act({ data: action === 'paid' ? { action, id, reference } : { action, id } });
      await Promise.all([query.invalidateQueries({ queryKey: ['admin'] }), query.invalidateQueries({ queryKey: ['account'] }), query.invalidateQueries({ queryKey: ['withdrawals'] })]);
      setMessage(action === 'paid' ? 'Marked paid and recorded in the audit log.' : 'Rejected: coins returned and recorded in the audit log.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccountShell title="Withdrawals">
      <Button asChild variant="secondary"><Link to="/admin">Admin panel</Link></Button>
      <p className="my-6 max-w-xl text-sm text-muted-foreground">
        Players ask to cash out. Their coins are already taken. Pay each request by bank transfer to the account shown, then enter the transfer reference and mark it paid. Reject it to give the coins back.
      </p>
      {message && <p role="status" className="mb-4 text-sm">{message}</p>}

      <h2 className="mb-3 font-bold">Waiting for payout · {pending.length}</h2>
      {!pending.length && <p className="text-sm text-muted-foreground">Nothing is waiting.</p>}
      {pending.map((o) => (
        <div key={o.id} data-testid="pending-withdrawal" className="border-t border-border py-4 text-sm">
          <p className="font-medium">{o.player} · {rupees(o.amount_paise)} ({o.coins.toLocaleString()} coins)</p>
          <p className="mt-1 text-xs text-muted-foreground">Pay to: <strong>{o.holder_name}</strong> · account <span className="font-mono">{o.account_number}</span> · IFSC <span className="font-mono">{o.ifsc}</span> · asked {new Date(o.created_at).toLocaleString()}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Input aria-label="Bank transfer reference" placeholder="Transfer reference (UTR)" className="max-w-xs" value={refs[o.id] ?? ''} onChange={(e) => setRefs({ ...refs, [o.id]: e.target.value })} />
            <Button disabled={busy} onClick={() => review(o.id, 'paid')}>Mark paid</Button>
            <Button disabled={busy} variant="outline" onClick={() => review(o.id, 'rejected')}>Reject</Button>
          </div>
        </div>
      ))}

      <h2 className="mb-3 mt-10 font-bold">History</h2>
      {history.map((o) => (
        <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 text-sm">
          <span>{o.player} · {rupees(o.amount_paise)} · {o.coins.toLocaleString()} coins{o.payout_reference ? ` · ref ${o.payout_reference}` : ''}</span>
          <span className="text-muted-foreground">{withdrawalStatusLabel(o.status)} · {new Date(o.created_at).toLocaleDateString()}</span>
        </div>
      ))}
    </AccountShell>
  );
}

/** The page body with the on/off switch applied. Used by this old address and by the new admin shell. */
export function WithdrawalsGate() {
  return WITHDRAWALS_ENABLED ? <Withdrawals /> : <AccountShell title="Withdrawals"><p data-testid="switched-off">Switched off. Coins are free play coins: nothing can be bought or cashed out.</p></AccountShell>;
}
