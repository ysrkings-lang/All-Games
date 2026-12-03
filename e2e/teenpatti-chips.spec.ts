import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Needs migrations 0028 and 0032 (one wallet). Real database, real concurrency: a temporary player with 1,000 free coins in the ONE wallet.
//  - two bets of 800 at the same moment: only one can be taken, the balance never goes below 0
//  - the same reference twice takes the chips once
//  - the pot is paid once, even when asked twice at the same moment (the games_won count is tested in teenpatti-daily.spec.ts)
const loose = supabaseAdmin as any;
test('Teen Patti chips: one of two simultaneous bets, never below 0, a payout runs once', async () => {
  const probe = await loose.rpc('tp_debit_chips', { p_user: '00000000-0000-0000-0000-000000000000', p_amount: 1, p_desc: 'probe', p_round: '00000000-0000-0000-0000-000000000000', p_ref: 'probe' });
  test.skip(probe.error?.code === 'PGRST202' || probe.error?.code === '42883', 'needs migration 0028');
  const stamp = Date.now();
  const u = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${stamp}_chips@example.com`, password: randomBytes(18).toString('base64url'), email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_chips_${stamp}` } });
  if (u.error || !u.data.user) throw new Error('could not create a temp player'); const id = u.data.user.id;
  const round = crypto.randomUUID();
  try {
    await loose.from('profiles').upsert({ id, display_name: `e2e_chips_${stamp}` }, { onConflict: 'id', ignoreDuplicates: true });
    await loose.from('tp_players').upsert({ id, username: `e2echips${stamp}`.slice(0, 20), display_name: `e2e_chips_${stamp}`, chips: 1000 });
    await loose.from('wallets').update({ coins: 1000 }).eq('user_id', id);
    const chips = async () => Number((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins);

    const [a, b] = await Promise.all([1, 2].map((n) => loose.rpc('tp_debit_chips', { p_user: id, p_amount: 800, p_desc: 'bet', p_round: round, p_ref: `bet:${round}:${n}` })));
    expect([a.data.ok, b.data.ok].filter(Boolean)).toHaveLength(1);
    expect(await chips()).toBe(200);

    const again = await loose.rpc('tp_debit_chips', { p_user: id, p_amount: 100, p_desc: 'bet', p_round: round, p_ref: `bet:${round}:same` });
    const twice = await loose.rpc('tp_debit_chips', { p_user: id, p_amount: 100, p_desc: 'bet', p_round: round, p_ref: `bet:${round}:same` });
    expect(again.data.ok && !again.data.duplicate).toBe(true); expect(twice.data.duplicate).toBe(true);
    expect(await chips()).toBe(100);
    const over = await loose.rpc('tp_debit_chips', { p_user: id, p_amount: 101, p_desc: 'bet', p_round: round, p_ref: `bet:${round}:over` });
    expect(over.data.ok).toBe(false); expect(await chips()).toBe(100);

    const pays = await Promise.all([1, 2].map(() => loose.rpc('tp_pay_pot', { p_user: id, p_round: round, p_amount: 500, p_desc: 'won' })));
    expect(pays.filter((p) => p.data.paid)).toHaveLength(1);
    expect(await chips()).toBe(600);
    // the win counters moved to tp_record_round_stats in migration 0029; the payout itself adds only chips and total_winnings
    expect(Number((await loose.from('tp_players').select('total_winnings').eq('id', id).single()).data.total_winnings)).toBe(500);
  } finally {
    await loose.from('tp_wallet_transactions').delete().eq('user_id', id);
    await loose.from('coin_ledger').delete().eq('user_id', id);
    await loose.from('tp_players').delete().eq('id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
