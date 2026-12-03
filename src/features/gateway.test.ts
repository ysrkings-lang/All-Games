import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { amountToPaise, parseCreateLinkReply, parseLinkStatus, parsePaidEvent, payPageUrl } from './gateway';
import { gatewayConfig, verifySignature } from './gateway.server';
import { handleWebhook, type PaymentRow, type WebhookStore } from './gateway-webhook.server';

const ID = '3f2b8c1e-9a4d-4e7b-8c55-1a2b3c4d5e6f';
const SECRET = 'test-webhook-secret';
const sign = (raw: string) => createHmac('sha256', SECRET).update(raw).digest('hex');
const paid = (over: Record<string, unknown> = {}) => JSON.stringify({ event: 'collection.paid', data: { reference_id: ID, order_id: 'order_abc12345', amount: 200, status: 'PAID', ...over } });

function fakeStore(row: Partial<PaymentRow> | null) {
  const log: string[] = [];
  const payment: PaymentRow | null = row ? { id: ID, user_id: 'u', status: 'pending', method: 'gateway', amount_paise: 20000, payment_reference: 'order_abc12345', ...row } : null;
  let marked = 0;
  const store: WebhookStore = {
    async findPayment() { return payment; },
    async markPaid() { marked++; return payment?.status === 'pending' ? 'paid' : 'not_pending'; },
    async record(e) { log.push(e.outcome); },
  };
  return { store, log, marked: () => marked };
}
const run = (raw: string, sig: string | null, f: ReturnType<typeof fakeStore>, secret: string | null = SECRET) => handleWebhook({ raw, signature: sig }, { secret, store: f.store });

describe('amountToPaise', () => {
  it('reads plain rupee amounts', () => {
    expect(amountToPaise(200)).toBe(20000);
    expect(amountToPaise('200.50')).toBe(20050);
    expect(amountToPaise('1e3')).toBeNull();
    expect(amountToPaise('-5')).toBeNull();
    expect(amountToPaise('1.234')).toBeNull();
  });
});

describe('parsePaidEvent', () => {
  it('accepts a complete paid event', () => {
    const r = parsePaidEvent(JSON.parse(paid()));
    expect(r.ok && r.event).toMatchObject({ referenceId: ID, orderId: 'order_abc12345', amountPaise: 20000 });
  });
  it('ignores other events and rejects unreadable paid events', () => {
    expect(parsePaidEvent({ event: 'collection.created' })).toMatchObject({ ok: false, kind: 'ignored' });
    expect(parsePaidEvent({ event: 'collection.paid', data: { reference_id: 'abc', amount: 200 } })).toMatchObject({ ok: false, kind: 'malformed' });
    expect(parsePaidEvent(JSON.parse(paid({ status: 'FAILED' })))).toMatchObject({ ok: false, kind: 'malformed' });
    expect(parsePaidEvent(JSON.parse(paid({ amount: 'abc' })))).toMatchObject({ ok: false, kind: 'malformed' });
  });
});

describe('payPageUrl / parseCreateLinkReply', () => {
  it('builds the pay page itself and rejects odd ids', () => {
    expect(payPageUrl('https://x.example/', 'order_abc12345')).toBe('https://x.example/pay/?o=order_abc12345');
    expect(payPageUrl('https://x.example', 'order_../evil')).toBeNull();
  });
  it('checks the reply against what we asked for', () => {
    const base = 'https://x.example';
    const ok = { reference_id: ID, amount: 200, status: 'CREATED', order_id: 'order_abc12345', pay_url: `${base}/pay/?o=order_abc12345` };
    expect(parseCreateLinkReply(ok, { rupees: 200, reference: ID, baseUrl: base })).toEqual({ orderId: 'order_abc12345', payUrl: `${base}/pay/?o=order_abc12345` });
    expect(() => parseCreateLinkReply({ ...ok, amount: 100 }, { rupees: 200, reference: ID, baseUrl: base })).toThrow();
    expect(() => parseCreateLinkReply({ ...ok, pay_url: 'https://evil.example/pay/?o=order_abc12345' }, { rupees: 200, reference: ID, baseUrl: base })).toThrow();
  });
});

describe('gatewayConfig / verifySignature', () => {
  it('needs all three secrets and https', () => {
    expect(gatewayConfig({})).toBeNull();
    expect(gatewayConfig({ CBS_API_KEY: 'a', CBS_API_SECRET: 'b' })).toBeNull();
    expect(gatewayConfig({ CBS_API_KEY: 'a', CBS_API_SECRET: 'b', CBS_WEBHOOK_SECRET: 'c' })).not.toBeNull();
    expect(gatewayConfig({ CBS_API_KEY: 'a', CBS_API_SECRET: 'b', CBS_WEBHOOK_SECRET: 'c', CBS_BASE_URL: 'http://x.example' })).toBeNull();
  });
  it('accepts hex, base64 and sha256= forms, nothing else', () => {
    const raw = '{"a":1}';
    const mac = createHmac('sha256', SECRET).update(raw).digest();
    expect(verifySignature(raw, mac.toString('hex'), SECRET)).toBe(true);
    expect(verifySignature(raw, `sha256=${mac.toString('hex')}`, SECRET)).toBe(true);
    expect(verifySignature(raw, mac.toString('base64'), SECRET)).toBe(true);
    expect(verifySignature(raw + ' ', mac.toString('hex'), SECRET)).toBe(false);
    expect(verifySignature(raw, null, SECRET)).toBe(false);
    expect(verifySignature(raw, mac.toString('hex'), '')).toBe(false);
  });
});

describe('handleWebhook', () => {
  it('credits exactly once when everything matches', async () => {
    const f = fakeStore({});
    const raw = paid();
    expect((await run(raw, sign(raw), f)).body.outcome).toBe('paid');
    expect(f.marked()).toBe(1);
  });
  it('credits nothing without a valid signature or secret', async () => {
    const raw = paid();
    for (const [sig, secret] of [[null, SECRET], ['deadbeef', SECRET], [sign(raw), null]] as const) {
      const f = fakeStore({});
      const r = await run(raw, sig, f, secret);
      expect([401, 503]).toContain(r.status);
      expect(f.marked()).toBe(0);
    }
  });
  it('credits nothing on wrong amount, wrong order, unknown, non-gateway, or non-pending payments', async () => {
    const cases: [string, Partial<PaymentRow> | null][] = [
      [paid({ amount: 100 }), {}], [paid({ order_id: 'order_other999' }), {}], [paid(), null],
      [paid(), { method: 'upi' }], [paid(), { status: 'failed' }], [paid(), { status: 'paid' }],
    ];
    for (const [raw, row] of cases) {
      const f = fakeStore(row);
      await run(raw, sign(raw), f);
      expect(f.marked()).toBe(0);
    }
  });
  it('logs unreadable paid events with 422 and ignores other events with 200', async () => {
    const f = fakeStore({});
    const bad = JSON.stringify({ event: 'collection.paid', data: {} });
    expect((await run(bad, sign(bad), f)).status).toBe(422);
    const other = JSON.stringify({ event: 'collection.created' });
    expect((await run(other, sign(other), f)).status).toBe(200);
    expect(f.log.length).toBe(2);
  });
  it('rejects oversized bodies', async () => {
    const raw = 'x'.repeat(70 * 1024);
    expect((await run(raw, sign(raw), fakeStore({}))).status).toBe(413);
  });
});

describe('migration 0016', () => {
  const sql = readFileSync('drizzle/migrations/0016_gateway_payments.sql', 'utf8');
  it('allows gateway payments and keeps the log admin-only', () => {
    expect(sql).toMatch(/CHECK \(method IN \('qr', 'upi', 'gateway'\)\)/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/has_role\(auth\.uid\(\), 'admin'\)/);
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL) ON public\.gateway_events TO (authenticated|anon)/);
  });
});

describe('parseLinkStatus (asking CBS if a payment is paid)', () => {
  const want = { reference: ID, paise: 100 };
  const reply = (over: Record<string, unknown> = {}) => ({ reference_id: ID, amount: 1, status: 'POSTED', ...over });
  it('is paid only for POSTED, our reference and our exact amount', () => {
    expect(parseLinkStatus(reply(), want)).toBe('paid');
    expect(parseLinkStatus(reply({ status: 'posted' }), want)).toBe('paid');
    expect(parseLinkStatus(reply({ amount: 2 }), want)).toBe('mismatch');
    expect(parseLinkStatus(reply({ reference_id: '00000000-0000-4000-8000-000000000000' }), want)).toBe('mismatch');
  });
  it('is not paid while waiting, expired or unknown', () => {
    expect(parseLinkStatus(reply({ status: 'CREATED' }), want)).toBe('waiting');
    expect(parseLinkStatus(reply({ status: 'EXPIRED' }), want)).toBe('other');
    expect(parseLinkStatus(reply({ status: undefined }), want)).toBe('other');
    expect(parseLinkStatus('nope', want)).toBe('mismatch');
    expect(parseLinkStatus(null, want)).toBe('mismatch');
  });
});
