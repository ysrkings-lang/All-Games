// Pure helpers for the automatic payment service (CBS "collection" API). No secrets, no network, no Node-only code.
//
// What we know from the service itself:
//   POST {base}/api/collect/payment-links  {"amount":"200","reference":"<our id>"}  (headers X-Api-Key / X-Api-Secret)
//   reply: {"reference_id","customer_name","amount":200,"status":"CREATED","pay_url":".../pay/?o=order_xxx","order_id":"order_xxx",...}
//   On payment the service POSTs a JSON "collection.paid" event to our webhook, signed with HMAC-SHA256 of the raw body in X-CBS-Signature.
// The exact fields of the paid event are not documented, so parsePaidEvent is strict: anything it cannot read safely is NOT credited.

export const GATEWAY_PAID_EVENT = 'collection.paid';
export const DEFAULT_GATEWAY_BASE_URL = 'https://centralcore.jlkcbank.in';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_ID = /^order_[A-Za-z0-9]{6,40}$/;
/** Statuses that mean "money received" if the event carries a status field at all. */
const PAID_STATUSES = ['PAID', 'POSTED', 'CAPTURED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'];

export interface PaidEvent { referenceId: string; orderId: string | null; amountPaise: number; paymentId: string | null }
export type PaidEventResult =
  | { ok: true; event: PaidEvent }
  | { ok: false; kind: 'ignored' | 'malformed'; reason: string };

/** Rupees as a number or text ("200", "200.5", 200) to whole paise; null if it is not a plain amount with at most 2 decimals. */
export function amountToPaise(value: unknown): number | null {
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : typeof value === 'string' ? value.trim() : '';
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  const [rupees = '0', fraction = ''] = text.split('.');
  return Number(rupees) * 100 + Number(`${fraction}00`.slice(0, 2));
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Reads a "collection.paid" message. The payment fields may sit at the top or inside data / payload / collection. */
export function parsePaidEvent(body: unknown): PaidEventResult {
  if (!isObject(body)) return { ok: false, kind: 'malformed', reason: 'body is not a JSON object' };
  const name = str(body['event']) ?? str(body['type']);
  if (name !== GATEWAY_PAID_EVENT) return { ok: false, kind: 'ignored', reason: `event "${name ?? 'none'}" is not ${GATEWAY_PAID_EVENT}` };
  const sources = [body, body['data'], body['payload'], body['collection']].filter(isObject);
  const source = sources.find((s) => str(s['reference_id']) ?? str(s['reference']));
  if (!source) return { ok: false, kind: 'malformed', reason: 'no reference_id in the event' };
  const referenceId = str(source['reference_id']) ?? str(source['reference']) ?? '';
  if (!UUID.test(referenceId)) return { ok: false, kind: 'malformed', reason: 'reference_id is not one of our payment ids' };
  const status = str(source['status']);
  if (status && !PAID_STATUSES.includes(status.toUpperCase())) return { ok: false, kind: 'malformed', reason: `status "${status}" is not a paid status` };
  const amountPaise = amountToPaise(source['amount']);
  if (amountPaise === null || amountPaise <= 0) return { ok: false, kind: 'malformed', reason: 'amount is missing or not a valid rupee amount' };
  const orderId = str(source['order_id']) ?? str(source['orderId']);
  return { ok: true, event: { referenceId, orderId, amountPaise, paymentId: str(source['payment_id']) ?? str(source['razorpay_payment_id']) } };
}

/** Where a player pays for an order: {base}/pay/?o=order_xxx. Null if the order id does not look right. */
export function payPageUrl(baseUrl: string, orderId: string): string | null {
  if (!ORDER_ID.test(orderId)) return null;
  return `${baseUrl.replace(/\/+$/, '')}/pay/?o=${orderId}`;
}

export interface LinkReply { orderId: string; payUrl: string }
/** Checks the reply of the payment-link call against what we asked for. Throws on anything unexpected. */
export function parseCreateLinkReply(json: unknown, expected: { rupees: number; reference: string; baseUrl: string }): LinkReply {
  if (!isObject(json)) throw new Error('payment service reply is not an object');
  if (json['reference_id'] !== expected.reference) throw new Error('payment service reply has a different reference');
  if (Number(json['amount']) !== expected.rupees) throw new Error('payment service reply has a different amount');
  if (str(json['status'])?.toUpperCase() !== 'CREATED') throw new Error('payment link was not created');
  const orderId = str(json['order_id']) ?? '';
  const payUrl = payPageUrl(expected.baseUrl, orderId);
  if (!payUrl) throw new Error('payment service reply has an unexpected order id');
  // If the service also sends its own link it must be on the same site; we always use the link we built ourselves.
  const theirs = str(json['pay_url']);
  if (theirs && new URL(theirs).origin !== new URL(expected.baseUrl).origin) throw new Error('payment link points to a different site');
  return { orderId, payUrl };
}

/** What CBS says about one payment link: POSTED = money received, CREATED = still waiting, anything else = not paid (expired, cancelled ...). */
export type LinkState = 'paid' | 'waiting' | 'other' | 'mismatch';
/**
 * Reads the answer of GET /api/collect/payment-links/{our payment id}. It says "paid" only when the reference is ours, the status is POSTED
 * and the amount is exactly what we asked for; a paid link with another amount is "mismatch" (never credited).
 */
export function parseLinkStatus(json: unknown, expected: { reference: string; paise: number }): LinkState {
  if (!isObject(json) || json['reference_id'] !== expected.reference) return 'mismatch';
  const status = str(json['status'])?.toUpperCase();
  if (status === 'CREATED') return 'waiting';
  if (status !== 'POSTED') return 'other';
  return amountToPaise(json['amount']) === expected.paise ? 'paid' : 'mismatch';
}
