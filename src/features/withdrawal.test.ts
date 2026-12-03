import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_WITHDRAW_RUPEES, MIN_WITHDRAW_RUPEES, coinsForWithdrawal, isValidWithdrawRupees, maskAccount, normaliseIfsc, validAccountNumber, validHolderName, validIfsc, withdrawalStatusLabel, lockedWelcomeCoins, withdrawableCoins } from './withdrawal';
import { COINS_PER_RUPEE } from './recharge-policy';

describe('withdrawal rule', () => {
  it('is 2 coins per rupee, whole rupees, 100 to 50,000', () => {
    expect(COINS_PER_RUPEE).toBe(2);
    expect(MIN_WITHDRAW_RUPEES).toBe(100);
    expect(coinsForWithdrawal(100)).toBe(200);
    expect(coinsForWithdrawal(200)).toBe(400);
    expect(isValidWithdrawRupees(100)).toBe(true);
    expect(isValidWithdrawRupees(200)).toBe(true);
    expect(isValidWithdrawRupees(50000)).toBe(true);
    for (const bad of [0, 1, 99, 50001, 250.5, -100, Number.NaN]) expect(isValidWithdrawRupees(bad)).toBe(false);
  });
  it('checks bank details', () => {
    expect(validAccountNumber('123456789')).toBe(true);
    expect(validAccountNumber('12345678')).toBe(false);
    expect(validAccountNumber('1234567890123456789')).toBe(false);
    expect(validAccountNumber('12345678a')).toBe(false);
    expect(validIfsc('SBIN0001234')).toBe(true);
    expect(validIfsc('SBIN1001234')).toBe(false);
    expect(validIfsc(normaliseIfsc(' sbin0001234 '))).toBe(true);
    expect(validHolderName("Ravi Kumar S.")).toBe(true);
    expect(validHolderName('R')).toBe(false);
    expect(validHolderName('<script>')).toBe(false);
  });
  it('masks the account number and labels statuses', () => {
    expect(maskAccount('123456789012')).toBe('••••9012');
    expect(withdrawalStatusLabel('pending')).toBe('Waiting for payout');
    expect(withdrawalStatusLabel('paid')).toBe('Paid');
    expect(withdrawalStatusLabel('rejected')).toBe('Rejected (coins returned)');
  });
});

describe('migration 0017 matches the rule', () => {
  const sql = readFileSync('drizzle/migrations/0017_withdrawals.sql', 'utf8');
  it('uses the same limits and rate', () => {
    expect(sql).toContain(`coins <= ${coinsForWithdrawal(MAX_WITHDRAW_RUPEES)}`);   // the first limit (400) was lowered by 0042 below
    expect(sql).toContain('amount_paise = coins / 2 * 100');
    expect(sql).toContain('p_coins / 2 * 100');
  });
  it('takes and returns coins once, through unique ledger references', () => {
    expect(sql).toContain("'withdraw:' || v_id");
    expect(sql).toContain("'withdraw-refund:' || p_id");
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toMatch(/UNIQUE INDEX withdrawal_one_pending_per_user/);
  });
  it('lets only the server write: no write grants to players, functions closed to everyone but service_role', () => {
    expect(sql).toMatch(/GRANT SELECT ON public\.withdrawal_requests TO authenticated/);
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL) ON public\.withdrawal_requests TO (authenticated|anon)/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.request_withdrawal[^;]*FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.review_withdrawal[^;]*FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.review_withdrawal[^;]*TO service_role/);
    expect(sql).toContain("has_role(p_admin, 'admin')");
  });
  it('does not touch existing wallets or payments', () => {
    expect(sql).not.toMatch(/UPDATE public\.payment_requests/);
    expect(sql).not.toMatch(/DROP TRIGGER/);
  });
});

describe('migration 0042 lowers the minimum to ₹100 in the database too', () => {
  const sql = readFileSync('drizzle/migrations/0042_withdrawal_minimum_100.sql', 'utf8').replace(/\r/g, '');
  const lo = coinsForWithdrawal(MIN_WITHDRAW_RUPEES), hi = coinsForWithdrawal(MAX_WITHDRAW_RUPEES);
  it('has the same limits as the app in the table rule and the function', () => {
    expect(sql).toContain(`CHECK (coins >= ${lo} AND coins <= ${hi} AND coins % 2 = 0)`);
    expect(sql).toContain(`IF p_coins < ${lo} OR p_coins > ${hi} OR p_coins % 2 <> 0`);
  });
  it('keeps the welcome-coin lock, one waiting request, atomic take and a closed function', () => {
    expect(sql).toContain('v_balance - p_coins < v_locked');
    expect(sql).toContain("status = 'pending'");
    expect(sql).toContain("'withdraw:' || v_id");
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.request_withdrawal[^;]*FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.request_withdrawal[^;]*TO service_role/);
  });
  it('deletes and rewrites no existing data', () => {
    expect(sql).not.toMatch(/DELETE FROM|TRUNCATE|DROP TABLE|DROP TRIGGER/);
    const outsideTheFunction = sql.replace(/CREATE OR REPLACE FUNCTION[\s\S]*?END \$\$;/, '');
    expect(outsideTheFunction).not.toMatch(/^\s*(UPDATE|INSERT INTO) public\./m);
  });
});

describe('the free welcome coins', () => {
  it('are locked until the first coin purchase', () => {
    expect(lockedWelcomeCoins(100, false)).toBe(100);
    expect(lockedWelcomeCoins(100, true)).toBe(0);
    expect(lockedWelcomeCoins(0, false)).toBe(0);
  });
  it('are taken off the withdrawable balance', () => {
    expect(withdrawableCoins(1000, 100)).toBe(900);
    expect(withdrawableCoins(100, 100)).toBe(0);
    expect(withdrawableCoins(50, 100)).toBe(0);
    expect(withdrawableCoins(1000, 0)).toBe(1000);
  });
  it('the migration file uses the same locked rule', () => {
    const sql = readFileSync('drizzle/migrations/0023_welcome_coins_not_withdrawable.sql', 'utf8');
    expect(sql).toContain("reference LIKE 'purchase:%'");
    expect(sql).toContain("reference LIKE 'signup:%'");
    expect(sql).toContain('v_balance - p_coins < v_locked');
  });
});
