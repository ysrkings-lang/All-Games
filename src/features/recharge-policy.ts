// The recharge (deposit) rule, in one place. The Deposit page and the server both use it.
// A player pays whole rupees and gets COINS_PER_RUPEE coins for each rupee. The server works the coins out itself,
// so the browser can never choose how many coins a payment is worth.

/** Coins a player gets for each rupee paid. */
export const COINS_PER_RUPEE = 2;
/** Quick-pick amounts shown as buttons, in rupees. Their first and last values are also the smallest and largest amount allowed. */
export const RECHARGE_AMOUNTS = [5, 10, 20, 50, 100, 200, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000] as const;
export type RechargeAmount = (typeof RECHARGE_AMOUNTS)[number];
/** Smallest amount a player may pay (rupees). */
export const MIN_RECHARGE = RECHARGE_AMOUNTS[0];
/** Largest amount a player may pay in one payment (rupees). */
export const MAX_RECHARGE = RECHARGE_AMOUNTS[RECHARGE_AMOUNTS.length - 1] as number;

/** Coins for a rupee amount: 5 -> 10. */
export function coinsForRupees(rupees: number): number {
  return rupees * COINS_PER_RUPEE;
}
/** True for a whole-rupee amount from MIN_RECHARGE to MAX_RECHARGE. */
export function isValidRechargeRupees(rupees: number): boolean {
  return Number.isInteger(rupees) && rupees >= MIN_RECHARGE && rupees <= MAX_RECHARGE;
}
/** What a payment of this many rupees is worth: paise to collect and coins to give. */
export function rechargeQuote(rupees: number): { rupees: number; paise: number; coins: number } {
  if (!isValidRechargeRupees(rupees)) throw new Error(rechargeLimitsText());
  return { rupees, paise: rupees * 100, coins: coinsForRupees(rupees) };
}
/** "Enter a whole amount from ₹5 to ₹50,000." */
export function rechargeLimitsText(): string {
  return `Enter a whole amount from ₹${MIN_RECHARGE.toLocaleString('en-IN')} to ₹${MAX_RECHARGE.toLocaleString('en-IN')}.`;
}
/** Reads what a player typed ("1,500", " 500 ") as rupees; null when it is not a plain whole number. */
export function parseRupees(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, '');
  return /^\d{1,7}$/.test(cleaned) ? Number(cleaned) : null;
}
