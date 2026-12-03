import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { accountOptions, myWithdrawalsOptions, withdrawInfoOptions } from '@/features/account-query';
import { requestWithdrawal } from '@/features/withdrawal.functions';
import { AccountShell } from '@/features/AccountShell';
import { pageHead } from '@/features/meta';
import { rupees } from '@/features/deposit';
import { COINS_PER_RUPEE } from '@/features/recharge-policy';
import { MAX_WITHDRAW_RUPEES, MIN_WITHDRAW_RUPEES, coinsForWithdrawal, isValidWithdrawRupees, normaliseIfsc, validAccountNumber, validHolderName, validIfsc, withdrawLimitsText, withdrawalStatusLabel } from '@/features/withdrawal';
import { parseRupees } from '@/features/recharge-policy';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { WITHDRAWALS_ENABLED } from '@/game/social-policy';

export const Route = createFileRoute('/_authenticated/withdraw')({
  head: () => pageHead('Withdraw', 'Withdraw your JSK Rummy coins to your bank account.'),
  loader: ({ context }) => !WITHDRAWALS_ENABLED ? null : Promise.all([context.queryClient.ensureQueryData(accountOptions), context.queryClient.ensureQueryData(myWithdrawalsOptions), context.queryClient.ensureQueryData(withdrawInfoOptions)]),
  errorComponent: () => <AccountShell title="Withdraw"><p className="text-sm text-muted-foreground">Withdrawals are not available yet. Please try again later.</p></AccountShell>,
  component: () => WITHDRAWALS_ENABLED ? <Withdraw /> : <AccountShell title="Withdraw"><p data-testid="switched-off">Switched off. Coins are free play coins: nothing can be bought or cashed out.</p></AccountShell>,
});

function Withdraw() {
  const { data: account } = useSuspenseQuery(accountOptions);
  const { data: requests } = useSuspenseQuery(myWithdrawalsOptions);
  const { data: info } = useSuspenseQuery(withdrawInfoOptions);
  const withdrawable = Math.max(0, account.coins - info.locked); // the free welcome coins are playable but not withdrawable until a first coin purchase
  const query = useQueryClient();
  const send = useServerFn(requestWithdrawal);
  const [amount, setAmount] = useState('');
  const [holder, setHolder] = useState('');
  const [account1, setAccount1] = useState('');
  const [account2, setAccount2] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = requests.some((r) => r.status === 'pending');

  const rupeesValue = amount === '' ? null : parseRupees(amount);
  const amountOk = rupeesValue !== null && isValidWithdrawRupees(rupeesValue);
  const coins = amountOk ? coinsForWithdrawal(rupeesValue) : null;
  const maxByCoins = Math.min(MAX_WITHDRAW_RUPEES, Math.floor(withdrawable / COINS_PER_RUPEE));

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage(null);
    if (!amountOk || rupeesValue === null || coins === null) return setMessage({ ok: false, text: withdrawLimitsText() });
    if (coins > account.coins) return setMessage({ ok: false, text: 'You do not have enough coins for this withdrawal.' });
    if (coins > withdrawable) return setMessage({ ok: false, text: `The free welcome coins (${info.locked}) cannot be withdrawn until you buy coins once.` });
    if (!validHolderName(holder)) return setMessage({ ok: false, text: 'Enter the account holder name as it is in the bank.' });
    if (!validAccountNumber(account1)) return setMessage({ ok: false, text: 'Account number must be 9 to 18 digits.' });
    if (account1 !== account2) return setMessage({ ok: false, text: 'The two account numbers do not match.' });
    if (!validIfsc(normaliseIfsc(ifsc))) return setMessage({ ok: false, text: 'Enter a valid IFSC code, for example SBIN0001234.' });
    if (!window.confirm(`Withdraw ${rupees(rupeesValue * 100)}?\n\n${coins.toLocaleString()} coins are taken from your balance now. If the request is rejected, they are returned.`)) return;
    setBusy(true);
    try {
      await send({ data: { rupees: rupeesValue, holder, account: account1, account2, ifsc } });
      setAmount(''); setHolder(''); setAccount1(''); setAccount2(''); setIfsc('');
      setMessage({ ok: true, text: 'Request sent. An admin will pay it to your bank account and mark it paid.' });
      await Promise.all([query.invalidateQueries({ queryKey: ['withdrawals'] }), query.invalidateQueries({ queryKey: ['account'] })]);
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not send the request.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccountShell title="Withdraw" coins={account.coins}>
      <p className="mb-6 max-w-xl text-sm text-muted-foreground">
        Cash out your coins to your bank account. {COINS_PER_RUPEE} coins = ₹1, from ₹{MIN_WITHDRAW_RUPEES.toLocaleString('en-IN')} to ₹{MAX_WITHDRAW_RUPEES.toLocaleString('en-IN')} per request. The coins are taken when you send the request. An admin pays the money by bank transfer and marks it paid. If it is rejected, your coins come back.
      </p>

      {info.locked > 0 && <p data-testid="welcome-locked" className="mb-6 max-w-xl rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground">{info.locked.toLocaleString()} of your coins are free welcome coins. You can play with them, but they cannot be withdrawn until you buy coins once. You can withdraw up to {withdrawable.toLocaleString()} coins now.</p>}
      {waiting
        ? <p data-testid="withdraw-waiting" className="max-w-md rounded-lg border border-border bg-card p-4 text-sm">You already have a withdrawal waiting for payout. You can send another once it is paid.</p>
        : (
          <form onSubmit={onSubmit} data-testid="withdraw-form" className="max-w-md space-y-4">
            <div>
              <Label htmlFor="w-amount">Amount to withdraw (₹)</Label>
              <Input id="w-amount" data-testid="w-amount" inputMode="numeric" autoComplete="off" maxLength={7} placeholder="for example 500" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^\d,]/g, '')); setMessage(null); }} className="mt-2" />
              <p data-testid="w-hint" className={cn('mt-1 text-xs', amount !== '' && !amountOk ? 'text-destructive' : 'text-muted-foreground')}>
                {amount !== '' && !amountOk ? withdrawLimitsText() : coins !== null ? `This takes ${coins.toLocaleString()} coins.` : `You can withdraw up to ₹${maxByCoins.toLocaleString('en-IN')} with your coins.`}
              </p>
            </div>
            <div>
              <Label htmlFor="w-holder">Account holder name</Label>
              <Input id="w-holder" name="holder" autoComplete="off" maxLength={80} value={holder} onChange={(e) => setHolder(e.target.value)} className="mt-2" />
            </div>
            <div>
              <Label htmlFor="w-account">Account number</Label>
              <Input id="w-account" name="account" inputMode="numeric" autoComplete="off" maxLength={18} value={account1} onChange={(e) => setAccount1(e.target.value.replace(/\D/g, ''))} className="mt-2" />
            </div>
            <div>
              <Label htmlFor="w-account2">Re-enter account number</Label>
              <Input id="w-account2" name="account2" inputMode="numeric" autoComplete="off" maxLength={18} value={account2} onChange={(e) => setAccount2(e.target.value.replace(/\D/g, ''))} onPaste={(e) => e.preventDefault()} className="mt-2" />
            </div>
            <div>
              <Label htmlFor="w-ifsc">IFSC code</Label>
              <Input id="w-ifsc" name="ifsc" autoComplete="off" maxLength={11} placeholder="SBIN0001234" value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} className="mt-2" />
            </div>
            <Button disabled={busy} className="w-full" data-testid="w-submit">{busy ? 'Sending…' : 'Request withdrawal'}</Button>
          </form>
        )}

      {message && <p role="status" className={cn('mt-6 text-sm', message.ok ? 'text-success' : 'text-destructive')}>{message.text}</p>}

      <h2 className="mb-3 mt-10 font-bold">Your withdrawals</h2>
      {!requests.length && <p className="text-sm text-muted-foreground">No withdrawals yet.</p>}
      {requests.map((r) => (
        <div key={r.id} data-testid="withdraw-row" className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-4 text-sm">
          <div>
            <p className="font-medium">{rupees(r.amount_paise)} · {r.coins.toLocaleString()} coins</p>
            <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()} · {r.holder_name} · {r.account} · {r.ifsc}</p>
          </div>
          <span className={cn('rounded px-2 py-1 text-xs font-semibold', r.status === 'paid' ? 'bg-success/20 text-success' : r.status === 'pending' ? 'bg-gold/20 text-gold' : 'bg-destructive/20 text-destructive')}>{withdrawalStatusLabel(r.status)}</span>
        </div>
      ))}
      <Button asChild variant="secondary" className="mt-8"><Link to="/deposit">Deposit</Link></Button>
    </AccountShell>
  );
}
