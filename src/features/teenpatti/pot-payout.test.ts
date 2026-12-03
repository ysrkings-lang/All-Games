import { describe, expect, it } from 'vitest';
import { settleRound } from './game.functions';

// Owner's decision: the winner of a Teen Patti round gets the WHOLE pot, including the chips the computer players put in
// (unlike Rummy, where computers neither pay nor win). settleRound is the one place that pays it.
type Call = { table: string; row: any };
function fakeAdmin() {
  const calls = { rpc: [] as { fn: string; args: any }[], insert: [] as Call[], update: [] as Call[] };
  const from = (table: string) => {
    const q: any = new Proxy(function () { /* chain */ }, {
      get: (_t, prop) => {
        if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
        if (prop === 'single') return () => Promise.resolve({ data: { display_name: 'Asha' }, error: null });
        if (prop === 'insert') return (row: any) => { calls.insert.push({ table, row }); return q; };
        if (prop === 'update') return (row: any) => { calls.update.push({ table, row }); return q; };
        return () => q;
      },
    });
    return q;
  };
  return { from, rpc: async (fn: string, args: any) => { calls.rpc.push({ fn, args }); return { data: { ok: true, paid: true }, error: null }; }, calls };
}
const table = { id: 't1', name: 'Gold' };
const seat = (i: number, o: Record<string, unknown>) => ({ id: `s${i}`, seat_index: i, status: 'playing', total_bet: 0, ...o });

describe('Teen Patti pot', () => {
  // a person staked 100, two computers staked 300 each: the pot is 700
  const round = { id: 'r1', mode_id: 'classic', boot_amount: 10, pot: 700 };
  const seats = [seat(0, { user_id: 'u1', is_bot: false, total_bet: 100 }), seat(1, { user_id: null, is_bot: true, bot_name: 'Rohan', bot_chips: 5000, total_bet: 300 }), seat(2, { user_id: null, is_bot: true, bot_name: 'Meera', bot_chips: 5000, total_bet: 300 })];

  it('a person who wins is paid the WHOLE pot: their own stake and the computers\' chips', async () => {
    const a = fakeAdmin();
    await settleRound({ supabaseAdmin: a, table, round, seats: seats as any, winnerSeatIndex: 0, winnerHandLabel: 'Trail', revealCards: true, reason: 'Showdown' });
    const pay = a.calls.rpc.filter((c) => c.fn === 'tp_pay_pot');
    expect(pay).toHaveLength(1); expect(pay[0]!.args).toMatchObject({ p_user: 'u1', p_round: 'r1', p_amount: 700 });
    // the record of the round says the same: +600 profit (700 pot - their own 100), pot 700
    const win = a.calls.insert.find((c) => c.table === 'tp_history' && c.row.user_id === 'u1')!.row;
    expect(win).toMatchObject({ result: 'win', chips_delta: 600, pot_amount: 700 });
    expect(a.calls.insert.find((c) => c.table === 'tp_events' && c.row.event_type === 'winner')!.row.amount).toBe(700);
  });
  it('the pot is paid once per round (the payout call carries the round id the database makes unique)', async () => {
    const a = fakeAdmin();
    await settleRound({ supabaseAdmin: a, table, round, seats: seats as any, winnerSeatIndex: 0, winnerHandLabel: 'Pair', revealCards: false, reason: 'x' });
    expect(a.calls.rpc.filter((c) => c.fn === 'tp_pay_pot').every((c) => c.args.p_round === 'r1')).toBe(true);
  });
  it('a person who loses is paid nothing, and loses their own stake in the record', async () => {
    const a = fakeAdmin();
    await settleRound({ supabaseAdmin: a, table, round, seats: seats as any, winnerSeatIndex: 1, winnerHandLabel: 'Sequence', revealCards: true, reason: 'Showdown' });
    expect(a.calls.rpc.filter((c) => c.fn === 'tp_pay_pot')).toHaveLength(0);
    expect(a.calls.insert.find((c) => c.table === 'tp_history' && c.row.user_id === 'u1')!.row).toMatchObject({ result: 'loss', chips_delta: -100 });
    // the computer that won takes the whole pot into its own chips
    expect(a.calls.update.find((c) => c.table === 'tp_seats')!.row).toEqual({ bot_chips: 5700 });
  });
  it('a person who wins alone against computers that all packed still gets everything in the pot', async () => {
    const a = fakeAdmin(); const r2 = { ...round, pot: 450 };
    const s2 = [seat(0, { user_id: 'u1', is_bot: false, total_bet: 150 }), seat(1, { user_id: null, is_bot: true, status: 'packed', total_bet: 150 }), seat(2, { user_id: null, is_bot: true, status: 'packed', total_bet: 150 })];
    await settleRound({ supabaseAdmin: a, table, round: r2, seats: s2 as any, winnerSeatIndex: 0, winnerHandLabel: 'Won by Timeout', revealCards: false, reason: 'Opponent timed out' });
    expect(a.calls.rpc.find((c) => c.fn === 'tp_pay_pot')!.args.p_amount).toBe(450);
  });
});
