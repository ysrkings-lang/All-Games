// The withdrawal rule, in one place (pure, no network). The Withdraw page, the server and the tests all use it.
// A player cashes out whole rupees at the same rate as deposits (2 coins = ₹1). The coins leave the balance when the request
// is sent; an admin pays the money by hand (bank transfer) and marks the request paid, or rejects it and the coins go back.
import { COINS_PER_RUPEE } from './recharge-policy';

/** Smallest and largest withdrawal in rupees (one request). */
export const MIN_WITHDRAW_RUPEES = 100;
export const MAX_WITHDRAW_RUPEES = 50_000;
/** A player can have only this many requests waiting at one time. */
export const MAX_PENDING_WITHDRAWALS = 1;

/** Coins taken for a rupee amount: 100 -> 200. */
export const coinsForWithdrawal = (rupees: number): number => rupees * COINS_PER_RUPEE;
export const isValidWithdrawRupees = (rupees: number): boolean => Number.isInteger(rupees) && rupees >= MIN_WITHDRAW_RUPEES && rupees <= MAX_WITHDRAW_RUPEES;
export const withdrawLimitsText = (): string => `Enter a whole amount from ₹${MIN_WITHDRAW_RUPEES.toLocaleString('en-IN')} to ₹${MAX_WITHDRAW_RUPEES.toLocaleString('en-IN')}.`;

/** Bank details checks (shape only: the admin still checks the account when paying). */
export const validAccountNumber = (v: string): boolean => /^\d{9,18}$/.test(v);
export const validIfsc = (v: string): boolean => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v);
export const validHolderName = (v: string): boolean => v.trim().length >= 2 && v.trim().length <= 80 && /^[\p{L}][\p{L} .'-]*$/u.test(v.trim());
export const normaliseIfsc = (v: string): string => v.trim().toUpperCase();

/** "123456789012" -> "••••9012": the full number is only shown to the admin who pays it. */
export const maskAccount = (v: string): string => (v.length > 4 ? `••••${v.slice(-4)}` : '••••');

export function withdrawalStatusLabel(status: string): string {
  switch (status) {
    case 'pending': return 'Waiting for payout';
    case 'paid': return 'Paid';
    case 'rejected': return 'Rejected (coins returned)';
    default: return status;
  }
}

/**
 * The free welcome coins can be played but not withdrawn, until the player has bought coins once.
 * `signupCoins` = what the welcome credit gave (100); `hasPurchase` = at least one verified coin purchase.
 */
export const lockedWelcomeCoins = (signupCoins: number, hasPurchase: boolean): number => (hasPurchase ? 0 : Math.max(0, signupCoins));
export const withdrawableCoins = (balance: number, locked: number): number => Math.max(0, balance - Math.max(0, locked));
