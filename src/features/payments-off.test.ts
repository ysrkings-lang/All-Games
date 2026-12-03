import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEPOSITS_ENABLED, WITHDRAWALS_ENABLED, requireDepositsEnabled } from '@/game/social-policy';
import { coinsRule } from '@/game/wallet-copy';

// While DEPOSITS_ENABLED is false the server must refuse to START a payment: the guard is the first thing the function does, before it
// reads settings, writes a payment record or calls the payment service.
describe('payment start is refused while buying coins is off', () => {
  const src = readFileSync('src/features/payments.functions.ts', 'utf8');
  const body = (name: string) => { const i = src.indexOf(`export const ${name}`); return src.slice(i, src.indexOf('\nexport const', i + 10) === -1 ? undefined : src.indexOf('\nexport const', i + 10)); };
  it('the guard refuses exactly when the switch is off', () => {
    if (DEPOSITS_ENABLED) expect(() => requireDepositsEnabled()).not.toThrow();
    else expect(() => requireDepositsEnabled()).toThrow('Deposits are switched off.');
    expect(typeof WITHDRAWALS_ENABLED).toBe('boolean');
  });
  it('startGatewayPayment checks the switch before anything else happens', () => {
    const fn = body('startGatewayPayment');
    const guard = fn.indexOf('requireDepositsEnabled()');
    expect(guard).toBeGreaterThan(-1);
    for (const later of ['gatewayConfig()', ".from('payment_requests').insert", 'createPaymentLink(']) expect(fn.indexOf(later)).toBeGreaterThan(guard);
  });
  it('paying by hand is always refused (online payment only)', () => { expect(body('submitPayment')).toContain('Manual payments are switched off'); });
});

describe('the wording follows the switches', () => {
  it('both off: coins are play-only, buying is coming soon', () => expect(coinsRule(false, false)).toMatch(/cannot be withdrawn.*coming soon/));
  it('deposits on: deposit on the Deposit page, still no withdrawals', () => { expect(coinsRule(true, false)).toMatch(/Deposit coins/); expect(coinsRule(true, false)).toMatch(/cannot be withdrawn/); });
  it('both on: withdrawals are mentioned', () => expect(coinsRule(true, true)).toMatch(/can be withdrawn/));
  it('the current text promises nothing that is off', () => {
    const t = coinsRule();
    if (!WITHDRAWALS_ENABLED) expect(t).not.toMatch(/can be withdrawn/);
    if (!DEPOSITS_ENABLED) expect(t).not.toMatch(/Deposit coins on/);
  });
});
