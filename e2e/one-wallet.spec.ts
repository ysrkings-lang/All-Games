import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { DAILY_REWARD, TOPUP_TO, WELCOME_CREDIT } from '../src/game/coin-policy';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Needs migration 0032 (one wallet). Real database; temporary players are deleted afterwards.
//  - a new account gets exactly the welcome coins, once
//  - game_coin_move: two simultaneous bets of 800 on 1,000 coins -> one is taken; never below 0; the same reference only once
//  - locked paid coins can only leave through release_locked_paid_coins, with an audit row, and not more than is locked
const loose = supabaseAdmin as any;
test('0032: one wallet — welcome once, game_coin_move is safe, locked paid coins are audited', async () => {
  const probe = await loose.rpc('game_coin_move', { uid: '00000000-0000-0000-0000-000000000000', delta: 1, ref: 'probe', game: 'rummy' });
  test.skip(probe.error?.code === 'PGRST202' || probe.error?.code === '42883', 'needs migration 0032');
  const stamp = Date.now(); const ids: string[] = [];
  try {
    for (const tag of ['a', 'admin']) {
      const r = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${stamp}_${tag}@example.com`, password: randomBytes(18).toString('base64url'), email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${tag}_${stamp}` } });
      if (r.error || !r.data.user) throw new Error('could not create a temp player'); ids.push(r.data.user.id);
    }
    const [a, adm] = ids as [string, string];
    const wallet = async () => (await loose.from('wallets').select('coins,locked_paid_coins').eq('user_id', a).single()).data as { coins: number; locked_paid_coins: number };
    await expect.poll(async () => (await wallet()).coins, { timeout: 20_000 }).toBe(WELCOME_CREDIT);
    expect((await loose.from('coin_ledger').select('amount,reason').eq('user_id', a)).data).toEqual([{ amount: WELCOME_CREDIT, reason: 'welcome credit' }]);

    await loose.from('wallets').update({ coins: 1000 }).eq('user_id', a);
    const [m1, m2] = await Promise.all([1, 2].map((n) => loose.rpc('game_coin_move', { uid: a, delta: -800, ref: `e2e:${stamp}:bet:${n}`, game: 'teenpatti' })));
    expect([m1.data.ok, m2.data.ok].filter(Boolean)).toHaveLength(1);
    expect((await wallet()).coins).toBe(200);
    const same1 = await loose.rpc('game_coin_move', { uid: a, delta: -100, ref: `e2e:${stamp}:same`, game: 'aviator' });
    const same2 = await loose.rpc('game_coin_move', { uid: a, delta: -100, ref: `e2e:${stamp}:same`, game: 'aviator' });
    expect(same1.data.duplicate).toBe(false); expect(same2.data.duplicate).toBe(true);
    expect((await wallet()).coins).toBe(100);
    const over = await loose.rpc('game_coin_move', { uid: a, delta: -101, ref: `e2e:${stamp}:over`, game: 'roulette' });
    expect(over.data.ok).toBe(false); expect((await wallet()).coins).toBe(100);
    const win = await loose.rpc('game_coin_move', { uid: a, delta: 50, ref: `e2e:${stamp}:win`, game: 'roulette' });
    expect(win.data.balance).toBe(150);

    // shared refill: the daily reward once per day; the empty-wallet top-up only at 0 and once per day
    const d1 = await Promise.all([1, 2].map(() => loose.rpc('claim_daily_reward', { uid: a })));
    expect(d1.filter((r) => !r.error)).toHaveLength(1); expect(d1.find((r) => r.error)!.error.message).toContain('already claimed');
    expect((await wallet()).coins).toBe(150 + DAILY_REWARD);
    const notLow = await loose.rpc('claim_empty_topup', { uid: a });
    expect(notLow.error?.message).toContain('only for a balance below 100');   // 170 coins: no top-up
    await loose.from('wallets').update({ coins: 60 }).eq('user_id', a);
    const t1 = await Promise.all([1, 2].map(() => loose.rpc('claim_empty_topup', { uid: a })));
    expect(t1.filter((r) => !r.error)).toHaveLength(1);                        // twice at once: pays once
    expect((await wallet()).coins).toBe(TOPUP_TO);                             // 60 -> 100
    await loose.from('wallets').update({ coins: 10 }).eq('user_id', a);
    expect((await loose.rpc('claim_empty_topup', { uid: a })).error?.message).toContain('already used');   // a second time the same day
    await loose.from('wallets').update({ coins: 150 }).eq('user_id', a); // back to the numbers used below

    await loose.from('wallets').update({ locked_paid_coins: 300 }).eq('user_id', a);
    const tooMuch = await loose.rpc('release_locked_paid_coins', { actor: adm, uid: a, amount: 301, mode: 'release', note: 'test too much' });
    expect(tooMuch.error?.message).toContain('Only 300');
    const rel = await loose.rpc('release_locked_paid_coins', { actor: adm, uid: a, amount: 200, mode: 'release', note: 'test release' });
    expect(rel.error).toBeNull(); expect(rel.data).toEqual({ locked_left: 100, balance: 350 });
    const ref = await loose.rpc('release_locked_paid_coins', { actor: adm, uid: a, amount: 100, mode: 'refund', note: 'test refunded by hand' });
    expect(ref.data).toEqual({ locked_left: 0, balance: 350 });
    expect(await wallet()).toEqual({ coins: 350, locked_paid_coins: 0 });
    const audit = (await loose.from('admin_audit').select('action,details').eq('admin_id', adm)).data as { action: string; details: { user_id: string } }[];
    expect(audit.map((r) => r.action).sort()).toEqual(['locked_paid_coins_refund', 'locked_paid_coins_release']);
    expect(audit.every((r) => r.details.user_id === a)).toBe(true);
  } finally {
    await loose.from('admin_audit').delete().eq('admin_id', ids[1] ?? '');
    for (const id of ids) { await loose.from('coin_ledger').delete().eq('user_id', id); await supabaseAdmin.auth.admin.deleteUser(id); }
  }
});
