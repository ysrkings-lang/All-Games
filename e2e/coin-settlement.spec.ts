import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { settleCoins } from '../src/game/coin-settlement';

// Needs migration 0027. Two temporary players sit at the smallest friends table the database accepts and the server function settles it.
// It adapts to what is applied:
//   0039 applied  -> the table is 20 coins (the new levels 5, 10, 20, 50, 100); before it, 25 (the old smallest level)
//   0038 applied  -> the platform fee: the loser pays the level, the winner gains the level minus the fee, the house account gets the fee (checked against settleCoins)
//   0038 missing  -> no fee: the winner gets exactly what the loser paid
// A second call changes nothing. Temporary players, the room and the test fee row are deleted afterwards.
const loose = supabaseAdmin as any;
test('coin settlement: loser pays the level, winner gains the rest after the platform fee, repeat changes nothing', async () => {
  const probe = await loose.rpc('settle_rummy_coins', { rid: '00000000-0000-0000-0000-000000000000', winner_seats: [0], seat_count: 2 });
  test.skip(probe.error?.code === 'PGRST202' || probe.error?.code === '42883', 'needs migration 0027');
  const feeOn = !(await loose.from('house_wallet').select('coins').eq('id', 1).maybeSingle()).error;
  const houseBefore = feeOn ? Number((await loose.from('house_wallet').select('coins').eq('id', 1).single()).data.coins) : 0;
  const stamp = Date.now(); const ids: string[] = []; let roomId = '';
  try {
    for (const tag of ['a', 'b']) {
      const r = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${stamp}_${tag}@example.com`, password: randomBytes(18).toString('base64url'), email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${tag}_${stamp}` } });
      if (r.error || !r.data.user) throw new Error('could not create a temp player'); ids.push(r.data.user.id);
    }
    await expect.poll(async () => (await loose.from('wallets').select('coins').eq('user_id', ids[1]).maybeSingle()).data?.coins, { timeout: 20_000 }).toBe(100);
    // the smallest level the database accepts: 20 once 0039 is applied, otherwise the old 25
    let level = 20;
    let a = await loose.rpc('join_social_table', { uid: ids[0], room_code: '', room_kind: 'friends', deal_mode: 1, seats: 2, coins: level, speed: 30 });
    if (a.error && /valid table/i.test(a.error.message)) { level = 25; a = await loose.rpc('join_social_table', { uid: ids[0], room_code: '', room_kind: 'friends', deal_mode: 1, seats: 2, coins: level, speed: 30 }); }
    expect(a.error).toBeNull(); roomId = a.data;
    const code = (await loose.from('rooms').select('code').eq('id', roomId).single()).data.code;
    const b = await loose.rpc('join_social_table', { uid: ids[1], room_code: code, room_kind: 'friends', deal_mode: 1, seats: 2, coins: level, speed: 30 });
    expect(b.error).toBeNull();
    const seat = (await loose.from('room_players').select('seat').eq('room_id', roomId).eq('user_id', ids[0]).single()).data.seat;
    const coins = async (i: number) => (await loose.from('wallets').select('coins').eq('user_id', ids[i]).single()).data.coins;

    // what the rules say (the JS model mirrors the SQL); without 0038 the winner simply gets what the loser paid
    const model = settleCoins(level, [{ human: true, balance: 100 }, { human: true, balance: 100 }], [seat === 0 ? 0 : 1]);
    const winnerGain = feeOn ? model.deltas[seat === 0 ? 0 : 1]! : level;
    const house = feeOn ? model.fee : 0;
    expect(winnerGain + house).toBe(level); // every coin the loser pays goes to the winner or the house

    const first = await loose.rpc('settle_rummy_coins', { rid: roomId, winner_seats: [seat], seat_count: 2 });
    expect(first.error).toBeNull(); expect(first.data).toEqual({ [ids[0]!]: winnerGain, [ids[1]!]: -level });
    expect([await coins(0), await coins(1)]).toEqual([100 + winnerGain, 100 - level]);
    if (feeOn) {
      const row = await loose.from('house_ledger').select('amount').eq('reference', `rummy-fee:${roomId}`);
      expect(row.data).toEqual([{ amount: house }]);
      expect(Number((await loose.from('house_wallet').select('coins').eq('id', 1).single()).data.coins)).toBe(houseBefore + house);
    }
    const again = await loose.rpc('settle_rummy_coins', { rid: roomId, winner_seats: [seat], seat_count: 2 });
    expect(again.data).toEqual(first.data); expect([await coins(0), await coins(1)]).toEqual([100 + winnerGain, 100 - level]);
    if (feeOn) {
      expect((await loose.from('house_ledger').select('id').eq('reference', `rummy-fee:${roomId}`)).data).toHaveLength(1);
      expect(Number((await loose.from('house_wallet').select('coins').eq('id', 1).single()).data.coins)).toBe(houseBefore + house);
    }
  } finally {
    if (feeOn) {
      if (roomId) await loose.from('house_ledger').delete().eq('reference', `rummy-fee:${roomId}`);
      await loose.from('house_wallet').update({ coins: houseBefore }).eq('id', 1); // the test's fee does not stay in the real house balance
    }
    if (roomId) { await loose.from('room_players').delete().eq('room_id', roomId); await loose.from('rooms').delete().eq('id', roomId); }
    for (const id of ids) { await loose.from('coin_ledger').delete().eq('user_id', id); await supabaseAdmin.auth.admin.deleteUser(id); }
  }
});
