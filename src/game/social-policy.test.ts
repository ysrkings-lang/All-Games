import { describe, expect, it } from 'vitest';
import { DEPOSITS_ENABLED, WITHDRAWALS_ENABLED, requireDepositsEnabled, requireWithdrawalsEnabled } from './social-policy';

// The two switches are the owner's choice: these tests follow them (on: the guards pass; off: they refuse with a clear message).
describe('payment switches and their guards agree', () => {
  it('deposits', () => {
    if (DEPOSITS_ENABLED) expect(() => requireDepositsEnabled()).not.toThrow();
    else expect(() => requireDepositsEnabled()).toThrow('Deposits are switched off.');
  });
  it('withdrawals', () => {
    if (WITHDRAWALS_ENABLED) expect(() => requireWithdrawalsEnabled()).not.toThrow();
    else expect(() => requireWithdrawalsEnabled()).toThrow('Withdrawals are switched off.');
  });
});
