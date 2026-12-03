// Pure helpers for the Deposit page and the admin payments page.

/** A player may have at most this many payments waiting for approval at once (stops spam). */
export const MAX_PENDING_DEPOSITS = 3;

/** 4000 paise -> "₹40". */
export function rupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
export function depositStatusLabel(status: string): string {
  switch (status) {
    case 'pending': return 'Waiting for payment';
    case 'paid': return 'Coins added';
    case 'failed': return 'Rejected';
    case 'refunded': return 'Refunded';
    default: return status;
  }
}
/** Shows only the last 4 digits of a payment reference. */
export function maskUtr(reference: string | null | undefined): string {
  return reference ? `••••••••${reference.slice(-4)}` : '';
}
/** A UPI deep link: on a phone it opens the payment app with the payee and amount filled in. */
export function upiPayUrl(upiId: string, payeeName: string, amountPaise: number, note: string): string {
  const params = new URLSearchParams({ pa: upiId, pn: payeeName, am: (amountPaise / 100).toFixed(2), cu: 'INR', tn: note });
  return `upi://pay?${params.toString()}`;
}
