import './env';
import { test, expect } from '@playwright/test';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// A paid message from the payment service credits the SHARED wallet exactly once: ledger reference 'purchase:<payment id>'. Works whether buying is on or off
// (a payment that was already started must still be credited). The signature is made from the webhook secret in .env.local and is never printed.
// Local dev server only. Temporary player and payment records are deleted afterwards.
const loose = supabaseAdmin as any;
test('webhook credit lands in the shared wallet once', async ({ request }) => {
  const secret = process.env['CBS_WEBHOOK_SECRET'];
  test.skip(!secret, 'CBS_WEBHOOK_SECRET is not set');
  test.setTimeout(90_000);
  const stamp = Date.now();
  const u = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${stamp}_hook@example.com`, password: randomBytes(18).toString('base64url'), email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_hook_${stamp}` } });
  if (u.error || !u.data.user) throw new Error('could not create the temp player');
  const uid = u.data.user.id; const payId = randomUUID(); const order = `order_e2e_${stamp}`;
  try {
    await expect.poll(async () => (await loose.from('wallets').select('coins').eq('user_id', uid).maybeSingle()).data?.coins, { timeout: 20_000 }).toBe(100);
    const ins = await loose.from('payment_requests').insert({ id: payId, user_id: uid, pack_id: null, amount_paise: 20000, coins: 400, method: 'gateway', payment_reference: order, status: 'pending' });
    expect(ins.error).toBeNull();
    const body = JSON.stringify({ event: 'collection.paid', data: { reference_id: payId, order_id: order, amount: '200', status: 'PAID', payment_id: `pay_e2e_${stamp}` } });
    const sig = createHmac('sha256', secret!).update(body, 'utf8').digest('hex');
    const send = () => request.post('/api/cbs-webhook', { data: body, headers: { 'content-type': 'application/json', 'x-cbs-signature': sig } });
    const first = await send(); const firstBody = await first.json();
    expect(first.status(), JSON.stringify(firstBody)).toBe(200); expect(firstBody.outcome).toBe('paid');
    const wallet = async () => (await loose.from('wallets').select('coins,locked_paid_coins').eq('user_id', uid).single()).data;
    expect(await wallet()).toEqual({ coins: 500, locked_paid_coins: 0 });   // 100 welcome + 400 bought (2 coins per rupee), all in the one wallet
    const second = await send(); expect((await second.json()).outcome).toBe('already_paid');
    expect(await wallet()).toEqual({ coins: 500, locked_paid_coins: 0 });   // the second message adds nothing
    const rows = (await loose.from('coin_ledger').select('amount,reference').eq('user_id', uid).like('reference', 'purchase:%')).data;
    expect(rows).toEqual([{ amount: 400, reference: `purchase:${payId}` }]);
    // a wrong signature is refused and credits nothing
    const bad = await request.post('/api/cbs-webhook', { data: body, headers: { 'content-type': 'application/json', 'x-cbs-signature': 'deadbeef' } });
    expect(bad.status()).toBe(401);
    expect(await wallet()).toEqual({ coins: 500, locked_paid_coins: 0 });
  } finally {
    await loose.from('gateway_events').delete().eq('payment_id', payId);
    await loose.from('payment_requests').delete().eq('id', payId);
    await loose.from('coin_ledger').delete().eq('user_id', uid);
    await supabaseAdmin.auth.admin.deleteUser(uid);
  }
});
