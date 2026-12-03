import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { paymentSettings, submitPayment } from '@/features/payments.functions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { QrCode, Smartphone, Copy, Send } from 'lucide-react';
import { cn } from '@/lib/utils';

const rupees = (p: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(p / 100);
const STATUS: Record<string, string> = { pending: 'Waiting for payment', paid: 'Coins added', failed: 'Rejected', refunded: 'Refunded' };

export function PaymentPanel({ coins, amountPaise, packId, onClose }: { coins: number; amountPaise: number; packId?: string | undefined; onClose: () => void }) {
  const fetchSettings = useServerFn(paymentSettings);
  const submit = useServerFn(submitPayment);
  const query = useQueryClient();
  const settings = useQuery({ queryKey: ['payment-settings'], queryFn: () => fetchSettings() });
  const [method, setMethod] = useState<'qr' | 'upi'>('upi');
  const [reference, setReference] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const s = settings.data;
  const upiLink = s ? `upi://pay?pa=${encodeURIComponent(s.upi_id)}&pn=${encodeURIComponent(s.payee_name)}&am=${(amountPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`JSK Rummy ${coins} coins`)}` : '#';

  async function send() {
    setBusy(true); setMessage('');
    try {
      await submit({ data: { coins, method, reference: reference.trim(), ...(packId ? { packId } : {}) } });
      setReference(''); setMessage('Payment submitted. Coins are added as soon as the payment is confirmed.');
      await query.invalidateQueries({ queryKey: ['payment-settings'] });
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not submit payment.'); } finally { setBusy(false); }
  }

  return (
    <section className="mt-6 rounded-lg border border-gold/40 bg-card p-5" aria-label="Pay for coins">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-display text-lg text-gold">Pay {rupees(amountPaise)} · {coins.toLocaleString()} coins</h3>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Choose how you want to pay</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {([['upi', 'UPI app', Smartphone], ['qr', 'Scan QR', QrCode]] as const).map(([m, label, Icon]) => (
          <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={cn('flex items-center justify-center gap-2 rounded-md border p-3 font-semibold', method === m ? 'border-gold bg-secondary' : 'border-border')}>
            <Icon className="h-5 w-5 text-gold" />{label}
          </button>
        ))}
      </div>
      {!s ? <p className="mt-4 text-sm text-muted-foreground">Loading payment details…</p> : method === 'upi' ? (
        <div className="mt-5 space-y-3">
          <p className="text-sm">Pay to UPI ID</p>
          <div className="flex flex-wrap items-center gap-2"><code className="rounded bg-secondary px-3 py-2 font-mono">{s.upi_id}</code>
            <Button variant="outline" size="sm" onClick={() => void navigator.clipboard?.writeText(s.upi_id).then(() => setMessage('UPI ID copied.'))}><Copy />Copy</Button></div>
          <Button asChild className="w-full sm:w-auto"><a href={upiLink}><Smartphone />Open UPI app (GPay, PhonePe, Paytm)</a></Button>
        </div>
      ) : (
        <div className="mt-5 flex flex-col items-center gap-2">
          {s.qr_url ? <img src={s.qr_url} alt="Payment QR code" className="h-56 w-56 rounded bg-playing-card object-contain p-2" /> : <p className="text-sm text-muted-foreground">QR code not available yet. Please use UPI ID {s.upi_id}.</p>}
          <p className="text-sm text-muted-foreground">Scan with any UPI app and pay exactly {rupees(amountPaise)}</p>
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-end gap-3">
        <div><Label htmlFor="utr">UPI reference (UTR) after paying</Label><Input id="utr" inputMode="numeric" maxLength={12} placeholder="12-digit number" value={reference} onChange={(e) => setReference(e.target.value.replace(/\D/g, ''))} className="mt-2 w-56 font-mono" /></div>
        <Button disabled={busy || reference.length !== 12} onClick={send}><Send />Submit payment</Button>
      </div>
      {message && <p role="status" className="mt-4 text-sm">{message}</p>}
      {!!s?.orders.length && <div className="mt-6 divide-y divide-border border-t border-border text-sm">{s.orders.map((o) => <div key={o.id} className="flex justify-between py-2"><span>{o.coins.toLocaleString()} coins · {rupees(o.amount_paise)}</span><span className={o.status === 'paid' ? 'text-success' : o.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>{STATUS[o.status] ?? o.status}</span></div>)}</div>}
    </section>
  );
}
