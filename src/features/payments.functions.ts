import {enforceRateLimit} from '@/server/rate-limit';
import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { requireDepositsEnabled } from '@/game/social-policy';
import { MAX_PENDING_DEPOSITS } from './deposit';
import { coinsForRupees, isValidRechargeRupees, rechargeLimitsText, rechargeQuote } from './recharge-policy';
import { payPageUrl } from './gateway';

/** Admin-only test amount for the online payment. */
const GATEWAY_TEST_RUPEES = 1;
const QR_MAX = 400_000; // data URL characters (~300 KB image)

export const paymentSettings = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await context.supabase.from('payment_settings').select('upi_id,payee_name,qr_url').eq('id', 1).single();
  if (r.error) throw new Error(r.error.message);
  // Is the automatic payment service set up on this server? (Only a yes/no goes to the browser, never the keys.)
  const { gatewayConfig } = await import('./gateway.server');
  const gateway = gatewayConfig();
  // Waiting online payments: ask CBS itself if they are paid (this is what makes coins arrive even if no webhook is received).
  if (gateway) {
    const { settleWaitingPayments } = await import('./gateway-webhook.server');
    await settleWaitingPayments(gateway, context.userId);
  }
  const orders = await context.supabase.from('payment_requests').select('id,coins,amount_paise,status,method,payment_reference,created_at').eq('user_id', context.userId).order('created_at', { ascending: false }).limit(10);
  if (orders.error) throw new Error(orders.error.message);
  return {
    ...r.data,
    gatewayEnabled: gateway !== null,
    // A payment that was started but not finished can be continued on the payment service's page.
    orders: (orders.data ?? []).map((o) => ({ ...o, continueUrl: gateway && o.method === 'gateway' && o.status === 'pending' ? payPageUrl(gateway.baseUrl, o.payment_reference ?? '') : null })),
  };
});

/** Manual UPI/UTR deposits are switched off: players pay online and the payment service confirms it. */
export const submitPayment = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => v).handler(async () => {
  throw new Error('Manual payments are switched off. Please pay online.');
});

/**
 * Starts a payment on the payment service's page. The player sends only the rupees; the amount to collect and the coins
 * (2 per rupee) are worked out here. Coins are added later, only when the service's signed "paid" message arrives.
 */
export const startGatewayPayment = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ rupees: z.number().int().refine((n) => n === GATEWAY_TEST_RUPEES || isValidRechargeRupees(n), rechargeLimitsText()) }).parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('payment',context.userId,3,60_000);
    requireDepositsEnabled();
    // The ₹1 test payment is for admins only; everyone else follows the normal minimum.
    if (data.rupees === GATEWAY_TEST_RUPEES) await requireAdmin(context);
    const { gatewayConfig, createPaymentLink } = await import('./gateway.server');
    const config = gatewayConfig();
    if (!config) throw new Error('Online payment is not set up yet.');
    const quote = data.rupees === GATEWAY_TEST_RUPEES ? { rupees: 1, paise: 100, coins: coinsForRupees(1) } : rechargeQuote(data.rupees);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const waiting = await supabaseAdmin.from('payment_requests').select('id', { count: 'exact', head: true }).eq('user_id', context.userId).eq('status', 'pending');
    if (waiting.error) throw new Error('Could not start the payment.');
    if ((waiting.count ?? 0) >= MAX_PENDING_DEPOSITS) throw new Error(`You already have ${MAX_PENDING_DEPOSITS} payments waiting. Finish or wait for them first.`);
    // Our own record first (its id is the reference the service sends back), then the payment link.
    const id = crypto.randomUUID();
    const created = await supabaseAdmin.from('payment_requests').insert({ id, user_id: context.userId, pack_id: null, amount_paise: quote.paise, coins: quote.coins, method: 'gateway', payment_reference: `gw:${id}`, status: 'pending' });
    if (created.error) throw new Error('Could not start the payment.');
    let link;
    try {
      link = await createPaymentLink(config, { rupees: quote.rupees, reference: id });
    } catch {
      await supabaseAdmin.from('payment_requests').update({ status: 'failed' }).eq('id', id).eq('status', 'pending');
      throw new Error('Could not start the payment. Please try again in a moment.');
    }
    const saved = await supabaseAdmin.from('payment_requests').update({ payment_reference: link.orderId }).eq('id', id).eq('status', 'pending');
    if (saved.error) throw new Error('Could not start the payment.');
    return { payUrl: link.payUrl };
  });

async function requireAdmin(context: { supabase: any; userId: string }) {
  const role = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (role.error || !role.data) throw new Error('Admin access required.');
}

export const adminPayments = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireAdmin(context);
  const [settings, orders, profiles] = await Promise.all([
    context.supabase.from('payment_settings').select('*').eq('id', 1).single(),
    context.supabase.from('payment_requests').select('*').not('payment_reference', 'is', null).order('created_at', { ascending: false }).limit(100),
    context.supabase.from('profiles').select('id,display_name').limit(1000),
  ]);
  for (const r of [settings, orders, profiles]) if (r.error) throw new Error(r.error.message);
  const names = new Map((profiles.data ?? []).map((p) => [p.id, p.display_name]));
  return { settings: settings.data, orders: (orders.data ?? []).map((o) => ({ ...o, player: names.get(o.user_id) ?? 'Player' })) };
});

export const adminPaymentAction = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.discriminatedUnion('action', [
    z.object({ action: z.literal('settings'), upi_id: z.string().trim().regex(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/, 'Enter a valid UPI ID.'), payee_name: z.string().trim().min(2).max(60), qr_url: z.string().max(QR_MAX).regex(/^data:image\/(png|jpeg|webp);base64,/).nullable() }),
    z.object({ action: z.enum(['approve', 'reject']), id: z.string().uuid() }),
  ]).parse(v))
  .handler(async ({ context, data }) => {
    requireDepositsEnabled();
    await requireAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    if (data.action === 'settings') {
      const { action, ...s } = data;
      const r = await context.supabase.from('payment_settings').update({ ...s, updated_at: new Date().toISOString() }).eq('id', 1);
      if (r.error) throw new Error(r.error.message);
    } else {
      const o = await supabaseAdmin.from('payment_requests').select('payment_reference,status,method').eq('id', data.id).single();
      if (o.error || !o.data || o.data.status !== 'pending') throw new Error('Only pending payments can be reviewed.');
      // Online payments are confirmed only by the payment service (signed webhook). An admin may cancel one that never finished, never approve it.
      if (data.action === 'approve' && o.data.method === 'gateway') throw new Error('Online payments are confirmed automatically. You can only cancel one that never finished.');
      const r = data.action === 'approve'
        ? await supabaseAdmin.from('payment_requests').update({ status: 'paid', verified_at: new Date().toISOString(), provider_id: `upi:${o.data.payment_reference}` }).eq('id', data.id).eq('status', 'pending')
        : await supabaseAdmin.from('payment_requests').update({ status: 'failed' }).eq('id', data.id).eq('status', 'pending');
      if (r.error) throw new Error(r.error.message);
    }
    const audit = await supabaseAdmin.from('admin_audit').insert({ admin_id: context.userId, action: `payment_${data.action}`, details: data.action === 'settings' ? { upi_id: data.upi_id, qr: !!data.qr_url } : { id: data.id } });
    if (audit.error) throw new Error(audit.error.message);
    return true;
  });
