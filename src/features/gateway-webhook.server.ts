import { TOO_MANY, rateAllowed } from '@/server/rate-limit';
// Server-only: receives the payment service's "collection.paid" message and, only when everything checks out, marks the payment paid.
// Marking it paid is what adds the coins (the database function from migration 0015 does that, once per payment).
import type { SupabaseClient } from '@supabase/supabase-js';
import { parsePaidEvent } from './gateway';
import { fetchLinkState, gatewayConfig, verifySignature, type GatewayConfig } from './gateway.server';

export const MAX_WEBHOOK_BYTES = 64 * 1024;

export interface PaymentRow { id: string; user_id: string; status: string; method: string | null; amount_paise: number; payment_reference: string | null }
export interface WebhookStore {
  findPayment(id: string): Promise<PaymentRow | null>;
  /** Moves a PENDING payment to paid (with the verification reference). Returns 'not_pending' when it was not pending any more. */
  markPaid(id: string, providerId: string): Promise<'paid' | 'not_pending'>;
  /** Writes one line to the event log. Must never throw. */
  record(event: { signatureOk: boolean; outcome: string; body: string; paymentId: string | null }): Promise<void>;
}
export interface WebhookResult { status: number; body: { ok: boolean; outcome: string } }

const reply = (status: number, ok: boolean, outcome: string): WebhookResult => ({ status, body: { ok, outcome } });

/**
 * Decides what to do with one webhook call. Nothing is credited unless ALL of these hold:
 * the signature is valid, it is a "collection.paid" message we can read, it names one of OUR pending gateway payments,
 * the order id (when sent) is the one we created, and the amount paid equals the amount we asked for.
 */
export async function handleWebhook(input: { raw: string; signature: string | null }, deps: { secret: string | null; store: WebhookStore }): Promise<WebhookResult> {
  const { store } = deps;
  const log = (signatureOk: boolean, outcome: string, paymentId: string | null = null) => store.record({ signatureOk, outcome, body: input.raw, paymentId });
  if (!deps.secret) { await log(false, 'not_configured'); return reply(503, false, 'not_configured'); }
  if (Buffer.byteLength(input.raw, 'utf8') > MAX_WEBHOOK_BYTES) { await log(false, 'too_large'); return reply(413, false, 'too_large'); }
  if (!verifySignature(input.raw, input.signature, deps.secret)) { await log(false, 'bad_signature'); return reply(401, false, 'bad_signature'); }

  let json: unknown;
  try { json = JSON.parse(input.raw); } catch { await log(true, 'invalid_json'); return reply(400, false, 'invalid_json'); }
  const parsed = parsePaidEvent(json);
  if (!parsed.ok) {
    // Other event types are fine to ignore (200 stops retries). A paid message we cannot read is an error: 422, logged for inspection.
    const outcome = `${parsed.kind}: ${parsed.reason}`;
    await log(true, outcome);
    return parsed.kind === 'ignored' ? reply(200, true, 'ignored') : reply(422, false, 'malformed');
  }
  const { event } = parsed;

  const payment = await store.findPayment(event.referenceId);
  if (!payment || payment.method !== 'gateway') { await log(true, 'unmatched: no such gateway payment', event.referenceId); return reply(202, false, 'unmatched'); }
  if (payment.status === 'paid') { await log(true, 'already_paid', payment.id); return reply(200, true, 'already_paid'); }
  if (payment.status !== 'pending') { await log(true, `not_pending: payment is ${payment.status}`, payment.id); return reply(200, false, 'not_pending'); }
  if (event.orderId && payment.payment_reference !== event.orderId) { await log(true, 'order_mismatch', payment.id); return reply(200, false, 'order_mismatch'); }
  if (event.amountPaise !== payment.amount_paise) { await log(true, `amount_mismatch: paid ${event.amountPaise} paise, expected ${payment.amount_paise}`, payment.id); return reply(200, false, 'amount_mismatch'); }

  try {
    const result = await store.markPaid(payment.id, event.orderId ?? payment.id);
    await log(true, result === 'paid' ? 'paid' : 'not_pending: changed meanwhile', payment.id);
    return result === 'paid' ? reply(200, true, 'paid') : reply(200, true, 'already_paid');
  } catch {
    // Could not credit (for example the database is not ready). 500 makes the service retry; the event is logged.
    await log(true, 'credit_failed', payment.id);
    return reply(500, false, 'credit_failed');
  }
}

/** The real store, backed by the database (service role). */
export async function databaseStore(): Promise<WebhookStore> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const loose = supabaseAdmin as unknown as SupabaseClient; // gateway_events is newer than the generated types
  return {
    async findPayment(id) {
      const r = await supabaseAdmin.from('payment_requests').select('id,user_id,status,method,amount_paise,payment_reference').eq('id', id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return r.data ?? null;
    },
    async markPaid(id, providerId) {
      const r = await supabaseAdmin.from('payment_requests')
        .update({ status: 'paid', verified_at: new Date().toISOString(), provider_id: `cbs:${providerId}` })
        .eq('id', id).eq('status', 'pending').select('id');
      if (r.error) throw new Error(r.error.message);
      return r.data?.length ? 'paid' : 'not_pending';
    },
    async record(event) {
      try {
        await loose.from('gateway_events').insert({ signature_ok: event.signatureOk, outcome: event.outcome.slice(0, 300), payment_id: event.paymentId, body: event.body.slice(0, 8000) });
      } catch { /* the log must never break the webhook */ }
    },
  };
}

/** Entry point used by the /api/cbs-webhook route. */
export async function handleCbsWebhookRequest(request: Request): Promise<Response> {
  // 60 calls a minute per address (Nginx passes the real address in X-Real-IP). This runs before the body is read.
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!rateAllowed('webhook', ip, 60, 60_000)) return Response.json({ error: TOO_MANY }, { status: 429 });
  const config = gatewayConfig();
  const length = Number(request.headers.get('content-length') ?? 0);
  const raw = length > MAX_WEBHOOK_BYTES ? 'x'.repeat(MAX_WEBHOOK_BYTES + 1) : await request.text();
  const result = await handleWebhook({ raw, signature: request.headers.get('x-cbs-signature') }, { secret: config?.webhookSecret ?? null, store: await databaseStore() });
  return Response.json(result.body, { status: result.status });
}

/**
 * For payments that are still waiting: asks CBS if each one is paid and, only when CBS says POSTED for exactly our amount,
 * marks it paid (which adds the coins once). Works even if no webhook ever arrives. Errors for one payment never stop the others.
 */
export async function settleWaitingPayments(config: GatewayConfig, userId: string): Promise<number> {
  const store = await databaseStore();
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const waiting = await supabaseAdmin.from('payment_requests').select('id,amount_paise,payment_reference')
    .eq('user_id', userId).eq('method', 'gateway').eq('status', 'pending').order('created_at', { ascending: false }).limit(5);
  let credited = 0;
  for (const p of waiting.data ?? []) {
    try {
      const state = await fetchLinkState(config, { reference: p.id, paise: p.amount_paise });
      if (state === 'paid' && (await store.markPaid(p.id, p.payment_reference ?? p.id)) === 'paid') {
        credited++;
        await store.record({ signatureOk: true, outcome: 'paid via status check', body: '', paymentId: p.id });
      } else if (state === 'mismatch') {
        await store.record({ signatureOk: true, outcome: 'status check: mismatch (not credited)', body: '', paymentId: p.id });
      }
    } catch { /* CBS not reachable right now: try again at the next check */ }
  }
  return credited;
}
