import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useRef, useState } from 'react';
import { Coins } from 'lucide-react';
import { accountOptions, paymentOptions } from '@/features/account-query';
import { startGatewayPayment } from '@/features/payments.functions';
import { AccountShell } from '@/features/AccountShell';
import { pageHead } from '@/features/meta';
import { MAX_PENDING_DEPOSITS, depositStatusLabel, rupees } from '@/features/deposit';
import { COINS_PER_RUPEE, RECHARGE_AMOUNTS, coinsForRupees, isValidRechargeRupees, parseRupees, rechargeLimitsText } from '@/features/recharge-policy';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { DEPOSITS_ENABLED, WITHDRAWALS_ENABLED } from '@/game/social-policy';

export const Route = createFileRoute('/_authenticated/deposit')({
  head: () => pageHead('Deposit', 'Add coins to your JSK Rummy account.'),
  loader: ({ context }) => !DEPOSITS_ENABLED ? null : Promise.all([context.queryClient.ensureQueryData(accountOptions), context.queryClient.ensureQueryData(paymentOptions)]),
  component: () => DEPOSITS_ENABLED ? <Deposit /> : <AccountShell title="Deposit"><p data-testid="switched-off">Switched off. Coins are free play coins: nothing can be bought or cashed out.</p></AccountShell>,
});

function Deposit() {
  const { data: account } = useSuspenseQuery(accountOptions);
  const { data: pay } = useSuspenseQuery(paymentOptions);
  const query = useQueryClient();
  const startOnline = useServerFn(startGatewayPayment);
  const [picked, setPicked] = useState<number | null>(null); // one of the quick buttons
  const [manual, setManual] = useState(''); // an amount the player types
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = pay.orders.filter((o) => o.status === 'pending').length;
  // When a payment turns paid (the server asked CBS and added the coins), refresh the coin balance shown at the top.
  const paidCount = pay.orders.filter((o) => o.status === 'paid').length;
  const lastPaid = useRef(paidCount);
  useEffect(() => {
    if (paidCount > lastPaid.current) void query.invalidateQueries({ queryKey: ['account'] });
    lastPaid.current = paidCount;
  }, [paidCount, query]);

  // The amount to pay: what is typed in the box (when it is a valid amount), otherwise the button picked. Coins are 2 per rupee.
  const typed = manual === '' ? null : parseRupees(manual);
  const manualBad = manual !== '' && (typed === null || !isValidRechargeRupees(typed));
  const amount = manual !== '' ? (manualBad ? null : typed) : picked;
  const coins = amount === null ? null : coinsForRupees(amount);

  // Online payment: the server creates a payment link; the player pays on the payment service's page. Coins arrive by themselves.
  async function payOnline(testRupees?: number) {
    const rupeesToPay = testRupees ?? amount;
    if (rupeesToPay === null) return;
    setMessage(null);
    setBusy(true);
    // Open the new tab right now (inside the click) so the browser allows it; it is pointed at the payment page once we have the link.
    const tab = window.open('', '_blank');
    try {
      const { payUrl } = await startOnline({ data: { rupees: rupeesToPay } });
      if (tab) tab.location.href = payUrl;
      else window.open(payUrl, '_blank'); // tab was blocked: try again; the "Continue payment" link below always works
      setMessage({ ok: true, text: 'The payment page opened in a new tab. Your coins are added here automatically after you pay.' });
      await query.invalidateQueries({ queryKey: ['payment-settings'] });
      setBusy(false);
    } catch (err) {
      tab?.close();
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not start the payment.' });
      setBusy(false);
    }
  }
  return (
    <AccountShell title="Deposit" coins={account.coins}>
      <p className="mb-6 max-w-xl text-sm text-muted-foreground">
        {pay.gatewayEnabled
          ? `Choose how much to add and pay securely on the payment page. You get ${COINS_PER_RUPEE} coins for every ₹1, added to your account automatically as soon as the payment is confirmed.`
          : `Choose how much to add, pay with any UPI app, then enter the 12-digit reference (UTR) of your payment. You get {COINS_PER_RUPEE} coins for every ₹1. An admin checks the payment and adds the coins to your account.`}
      </p>

      <h2 className="mb-3 font-bold">1. Choose an amount</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="Recharge amounts">
        {RECHARGE_AMOUNTS.map((a) => {
          const selected = manual === '' && picked === a;
          return (
            <button
              type="button"
              key={a}
              role="radio"
              aria-checked={selected}
              data-testid={`amount-${a}`}
              onClick={() => { setPicked(a); setManual(''); setMessage(null); }}
              className={cn('flex flex-col items-start justify-start rounded-lg border p-4 text-left transition', selected ? 'border-gold bg-gold/10' : 'border-border bg-card hover:border-gold/60')}
            >
              <span className="text-xl font-extrabold">{rupees(a * 100)}</span>
              <span className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><Coins className="h-4 w-4 text-gold" />{coinsForRupees(a).toLocaleString()} coins</span>
            </button>
          );
        })}
      </div>
      <div className="mt-5 max-w-sm">
        <Label htmlFor="manual-amount">Or type your own amount (₹{RECHARGE_AMOUNTS[0].toLocaleString('en-IN')} to ₹{RECHARGE_AMOUNTS[RECHARGE_AMOUNTS.length - 1]!.toLocaleString('en-IN')})</Label>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-lg font-bold">₹</span>
          <Input id="manual-amount" data-testid="manual-amount" inputMode="numeric" autoComplete="off" maxLength={7} placeholder="for example 750" value={manual} onChange={(e) => { setManual(e.target.value.replace(/[^\d,]/g, '')); setMessage(null); }} />
        </div>
        {manualBad && <p role="alert" data-testid="manual-hint" className="mt-2 text-sm text-destructive">{rechargeLimitsText()}</p>}
        {!manualBad && manual !== '' && amount !== null && coins !== null && <p data-testid="manual-hint" className="mt-2 text-sm text-gold">You get {coins.toLocaleString()} coins.</p>}
      </div>

      {account.isAdmin && pay.gatewayEnabled && (
        <div className="mt-6 max-w-md rounded-lg border border-dashed border-border p-4 text-sm">
          <p className="mb-2 text-muted-foreground">Admin only: test the online payment with a real ₹1 (you get 2 coins once it is confirmed).</p>
          <Button type="button" variant="secondary" data-testid="pay-test" disabled={busy} onClick={() => payOnline(1)}>Test payment ₹1</Button>
        </div>
      )}
      {amount !== null && coins !== null && pay.gatewayEnabled && (
        <div data-testid="gateway-box" className="mt-8 max-w-md space-y-4 border-t border-border pt-6">
          <h2 className="font-bold">2. Pay {rupees(amount * 100)} for {coins.toLocaleString()} coins</h2>
          <Button type="button" data-testid="pay-online" onClick={() => payOnline()} disabled={busy || waiting >= MAX_PENDING_DEPOSITS} className="w-full">{busy ? 'Opening payment page…' : `Pay ${rupees(amount * 100)}`}</Button>
          {waiting >= MAX_PENDING_DEPOSITS && <p className="text-sm text-muted-foreground">You have {MAX_PENDING_DEPOSITS} payments waiting. Finish them below or wait a little.</p>}
        </div>
      )}
      {!pay.gatewayEnabled && <p data-testid="gateway-off" className="mt-8 text-sm text-muted-foreground">Online payment is not available right now. Please try again later.</p>}

      {message && <p role="status" className={cn('mt-6 text-sm', message.ok ? 'text-success' : 'text-destructive')}>{message.text}</p>}


      <h2 className="mb-3 mt-8 font-bold">Your recent deposits</h2>
      {!pay.orders.length && <p className="text-sm text-muted-foreground">No deposits yet.</p>}
      {pay.orders.map((o) => (
        <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-4 text-sm" data-testid="deposit-row">
          <div>
            <p className="font-medium">{o.coins.toLocaleString()} coins · {rupees(o.amount_paise)}</p>
            <p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleString()} · online payment</p>
          </div>
          {o.continueUrl && <a href={o.continueUrl} target="_blank" rel="noopener noreferrer" data-testid="continue-pay" className="text-xs font-semibold text-gold underline">Continue payment</a>}
          <span className={cn('rounded px-2 py-1 text-xs font-semibold', o.status === 'paid' ? 'bg-success/20 text-success' : o.status === 'pending' ? 'bg-gold/20 text-gold' : 'bg-destructive/20 text-destructive')}>{depositStatusLabel(o.status)}</span>
        </div>
      ))}
      {WITHDRAWALS_ENABLED&&<Button asChild variant="secondary" className="mt-10"><Link to="/withdraw">Withdraw</Link></Button>}
    </AccountShell>
  );
}
