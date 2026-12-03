import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { DAILY_REWARD } from '../src/game/coin-policy';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Needs migration 0029 (and 0028). Real database. Two temporary players; everything is deleted afterwards.
//  - two daily claims at the same moment pay exactly once, a third claim is refused (24 hour rule)
//  - round stats: played/won/lost count once per round, a second call changes nothing
const loose = supabaseAdmin as any;
const REWARDS = [DAILY_REWARD]; // one shared reward (the schedule argument is ignored since migration 0032)
test('Teen Patti 0029: a daily reward pays once; round stats count once per round', async () => {
  const probe = await loose.rpc('tp_record_round_stats', { p_round: '00000000-0000-0000-0000-000000000000' });
  test.skip(probe.error?.code === 'PGRST202' || probe.error?.code === '42883', 'needs migration 0029');
  const stamp = Date.now(); const ids: string[] = []; let roundId = '';
  try {
    for (const tag of ['a', 'b']) {
      const r = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${stamp}_${tag}@example.com`, password: randomBytes(18).toString('base64url'), email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${tag}_${stamp}` } });
      if (r.error || !r.data.user) throw new Error('could not create a temp player'); ids.push(r.data.user.id);
      await loose.from('profiles').upsert({ id: r.data.user.id, display_name: `e2e_${tag}_${stamp}` }, { onConflict: 'id', ignoreDuplicates: true });
      await loose.from('tp_players').upsert({ id: r.data.user.id, username: `e2e${tag}${stamp}`.slice(0, 20), display_name: `e2e_${tag}_${stamp}`, chips: 1000 });
    }
    const [a, b] = ids as [string, string];
    for (const pid of ids) await loose.from('wallets').update({ coins: 1000 }).eq('user_id', pid); // the ONE wallet (migration 0032)
    const chips = async (id: string) => Number((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins);

    const claims = await Promise.all([1, 2].map(() => loose.rpc('tp_claim_daily_reward', { uid: a, rewards: REWARDS })));
    expect(claims.filter((c) => !c.error)).toHaveLength(1);
    expect(claims.find((c) => c.error)!.error.message).toContain('already claimed');
    expect(await chips(a)).toBe(1000 + REWARDS[0]!);
    const third = await loose.rpc('tp_claim_daily_reward', { uid: a, rewards: REWARDS });
    expect(third.error?.message).toContain('already claimed'); expect(await chips(a)).toBe(1000 + REWARDS[0]!);
    const tx = (await loose.from('coin_ledger').select('amount,reference').eq('user_id', a).like('reference', 'daily:%')).data;
    expect(tx).toHaveLength(1); expect(tx[0].amount).toBe(DAILY_REWARD); expect(tx[0].reference).toMatch(new RegExp(`^daily:${a}:\\d{4}-\\d{2}-\\d{2}$`));
    expect((await loose.from('tp_players').select('daily_streak').eq('id', a).single()).data.daily_streak).toBe(1);

    const table = (await loose.from('tp_tables').select('id,mode_id,boot_amount').limit(1).single()).data;
    const round = await loose.from('tp_rounds').insert({ table_id: table.id, mode_id: table.mode_id, round_number: 999999, boot_amount: table.boot_amount, current_stake: table.boot_amount, seed_hash: 'e2e', winner_user_id: a, status: 'finished' }).select('id').single();
    expect(round.error).toBeNull(); roundId = round.data.id;
    await loose.from('tp_hands').insert([{ round_id: roundId, table_id: table.id, seat_index: 0, user_id: a, cards: [] }, { round_id: roundId, table_id: table.id, seat_index: 1, user_id: b, cards: [] }]);
    const results = await Promise.all([1, 2].map(() => loose.rpc('tp_record_round_stats', { p_round: roundId })));
    expect(results.filter((r) => r.data?.recorded)).toHaveLength(1);
    const st = async (id: string) => (await loose.from('tp_players').select('games_played,games_won,games_lost').eq('id', id).single()).data;
    expect(await st(a)).toEqual({ games_played: 1, games_won: 1, games_lost: 0 });
    expect(await st(b)).toEqual({ games_played: 1, games_won: 0, games_lost: 1 });
    await loose.rpc('tp_record_round_stats', { p_round: roundId });
    expect(await st(a)).toEqual({ games_played: 1, games_won: 1, games_lost: 0 });
  } finally {
    if (roundId) { await loose.from('tp_hands').delete().eq('round_id', roundId); await loose.from('tp_rounds').delete().eq('id', roundId); }
    for (const id of ids) { await loose.from('tp_wallet_transactions').delete().eq('user_id', id); await loose.from('coin_ledger').delete().eq('user_id', id); await loose.from('tp_players').delete().eq('id', id); await supabaseAdmin.auth.admin.deleteUser(id); }
  }
});
