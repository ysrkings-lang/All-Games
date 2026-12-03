import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MAX_PENDING_DEPOSITS, depositStatusLabel, maskUtr, rupees, upiPayUrl } from './deposit';
import { validUtr } from '@/game/coin-policy';

describe('deposit helpers', () => {
  it('formats rupees from paise', () => {
    expect(rupees(4_000)).toBe('₹40');
    expect(rupees(12_000)).toBe('₹120');
    expect(rupees(12_050)).toBe('₹120.50');
    expect(rupees(10_000_000)).toBe('₹1,00,000');
  });
  it('labels every status in plain words', () => {
    expect(depositStatusLabel('pending')).toBe('Waiting for payment');
    expect(depositStatusLabel('paid')).toBe('Coins added');
    expect(depositStatusLabel('failed')).toBe('Rejected');
    expect(depositStatusLabel('refunded')).toBe('Refunded');
    expect(depositStatusLabel('other')).toBe('other');
  });
  it('shows only the last 4 digits of a reference', () => {
    expect(maskUtr('123456789012')).toBe('••••••••9012');
    expect(maskUtr(null)).toBe('');
  });
  it('accepts only 12-digit references', () => {
    expect(validUtr('123456789012')).toBe(true);
    for (const bad of ['', '12345678901', '1234567890123', '12345678901a', ' 123456789012']) expect(validUtr(bad)).toBe(false);
  });
  it('builds a UPI link with payee and amount', () => {
    const url = upiPayUrl('shop@bank', 'JSK Rummy', 12_000, 'JSK Rummy Royal');
    expect(url.startsWith('upi://pay?')).toBe(true);
    const p = new URLSearchParams(url.split('?')[1]);
    expect(p.get('pa')).toBe('shop@bank');
    expect(p.get('pn')).toBe('JSK Rummy');
    expect(p.get('am')).toBe('120.00');
    expect(p.get('cu')).toBe('INR');
  });
  it('allows at most 3 payments waiting at once', () => expect(MAX_PENDING_DEPOSITS).toBe(3));
});

describe('migration 0015 (not applied yet, only read as text)', () => {
  const sql = readFileSync('drizzle/migrations/0015_deposits_recharge_plans.sql', 'utf8');
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  it('lets requests be created again, and nothing else is dropped', () => {
    expect(code).toContain('DROP TRIGGER IF EXISTS no_new_payments ON public.payment_requests;');
    expect(code.match(/DROP /g)).toHaveLength(1);
  });
  it('credits coins only for a verified, pending request, once', () => {
    expect(code).toContain("IF NEW.status = 'paid' AND OLD.status <> 'paid' THEN");
    expect(code).toContain("OLD.status <> 'pending'");
    expect(code).toContain('NEW.verified_at IS NULL');
    expect(code).toContain('NEW.provider_id IS NULL');
    expect(code).toContain("VALUES (NEW.user_id, NEW.coins, 'Verified coin purchase', 'purchase:' || NEW.id)");
    expect(code).toContain('UPDATE public.wallets SET coins = coins + NEW.coins WHERE user_id = NEW.user_id;');
    // The unique ledger row is written before the wallet, so a repeat fails before any coin is added.
    expect(code.indexOf('INSERT INTO public.coin_ledger')).toBeLessThan(code.indexOf('UPDATE public.wallets'));
  });
  it('keeps paid requests from going back, and the function runs with owner rights but is not callable by players', () => {
    expect(code).toContain("'Paid orders cannot revert to pending'");
    expect(code).toContain('SECURITY DEFINER');
    expect(code).toContain('REVOKE ALL ON FUNCTION public.fulfil_verified_purchase() FROM PUBLIC, anon, authenticated;');
  });
  it('does not re-enable cash-outs: no bank details, no referral cash, no wallet or ledger edits outside the function', () => {
    expect(code).not.toMatch(/payout_details|no_bank_collection|block_cash_referral|referrals/i);
    expect(code.match(/UPDATE public\.wallets/g)).toHaveLength(1);
    expect(code).not.toMatch(/DELETE FROM|TRUNCATE/i);
  });
});
