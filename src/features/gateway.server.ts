// Server-only: configuration, the payment-link call and the webhook signature check. Never import this from a page.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DEFAULT_GATEWAY_BASE_URL, parseCreateLinkReply, parseLinkStatus, type LinkReply, type LinkState } from './gateway';

export interface GatewayConfig { baseUrl: string; apiKey: string; apiSecret: string; webhookSecret: string }

/** Settings come from the environment (CBS_API_KEY, CBS_API_SECRET, CBS_WEBHOOK_SECRET, optional CBS_BASE_URL). Null when not set up. */
export function gatewayConfig(env: Record<string, string | undefined> = process.env): GatewayConfig | null {
  const apiKey = env['CBS_API_KEY']?.trim();
  const apiSecret = env['CBS_API_SECRET']?.trim();
  const webhookSecret = env['CBS_WEBHOOK_SECRET']?.trim();
  const baseUrl = (env['CBS_BASE_URL']?.trim() || DEFAULT_GATEWAY_BASE_URL).replace(/\/+$/, '');
  if (!apiKey || !apiSecret || !webhookSecret || !baseUrl.startsWith('https://')) return null;
  return { baseUrl, apiKey, apiSecret, webhookSecret };
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** HMAC-SHA256 of the raw body with the webhook secret. Accepts hex or base64, with or without a "sha256=" prefix. */
export function verifySignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  const given = header.trim().replace(/^sha256=/i, '');
  const mac = createHmac('sha256', secret).update(rawBody, 'utf8').digest();
  return safeEqual(given.toLowerCase(), mac.toString('hex')) || safeEqual(given, mac.toString('base64'));
}

/** Creates a payment link for exactly this many rupees. The reference is our own payment id, sent back in the paid message. */
export async function createPaymentLink(config: GatewayConfig, args: { rupees: number; reference: string }): Promise<LinkReply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${config.baseUrl}/api/collect/payment-links`, {
      method: 'POST',
      headers: { 'X-Api-Key': config.apiKey, 'X-Api-Secret': config.apiSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: String(args.rupees), reference: args.reference }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`payment service answered ${res.status}`);
    return parseCreateLinkReply(await res.json(), { rupees: args.rupees, reference: args.reference, baseUrl: config.baseUrl });
  } finally {
    clearTimeout(timer);
  }
}

/** Asks CBS itself whether this payment (our payment id) has been paid. Never trusts the browser or a webhook. */
export async function fetchLinkState(config: GatewayConfig, args: { reference: string; paise: number }): Promise<LinkState> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${config.baseUrl}/api/collect/payment-links/${encodeURIComponent(args.reference)}`, {
      headers: { 'X-Api-Key': config.apiKey, 'X-Api-Secret': config.apiSecret },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`payment service answered ${res.status}`);
    return parseLinkStatus(await res.json(), args);
  } finally {
    clearTimeout(timer);
  }
}
