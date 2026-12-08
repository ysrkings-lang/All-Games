import { describe, expect, it } from 'vitest';
import { coinResultText, settleCoins, visibleCoinResult } from './coin-settlement';
import { RUMMY_COIN_STAKES, coinStakesApply } from './social-policy';
import { DROP_COINS } from './coin-policy';

const human = (balance = 1000) => ({ human: true, balance });
const bot = { human: false, balance: 0 };
const dropper = (balance = 1000) => ({ human: true, balance, dropped: true });

describe('settleCoins (computers are backed by the house reserve, migration 0044)', () => {
  it('25-coin table, 2 people: the loser loses 25, the other person gains 20 and the house gets 5 (10% of the 50 staked)', () => {
    const r = settleCoins(25, [human(), human()], [1]);
    expect(r.deltas).toEqual([-25, 20]); expect(r.pot).toBe(25); expect(r.fee).toBe(5);
  });
  it('2 seats at 100: the loser pays the level, the winner gains 80, the house gets 20', () => {
    expect(settleCoins(100, [human(), human()], [0]).deltas).toEqual([80, -100]);
  });
  it('4 people: the losers pay 1,500, the winner gains 1,300, the house gets 200 (10% of the 2,000 staked)', () => {
    expect(settleCoins(500, [human(), human(), human(), human()], [2]).deltas).toEqual([-500, -500, 1300, -500]);
  });
  it('a person who beats 2 computers wins their stakes from the reserve: 200 less the 10% fee of the 300 staked = 170', () => {
    expect(settleCoins(100, [human(), bot, bot], [0])).toMatchObject({ deltas: [170, 0, 0], pot: 200, fee: -170 });
  });
  it('2 people and 3 computers: only the two people count, so the winner gains 80 of the other person\'s 100', () => {
    expect(settleCoins(100, [human(), human(), bot, bot, bot], [0]).deltas).toEqual([350, -100, 0, 0, 0]);
  });
  it('a computer wins: every person pays the level and it goes to the house reserve', () => {
    const r = settleCoins(100, [human(), human(), bot, bot], [2]);
    expect(r.deltas).toEqual([-100, -100, 0, 0]); expect(r.pot).toBe(200); expect(r.fee).toBe(200);
  });
  it('a person who left mid-match pays like any other loser (when a person wins)', () => {
    expect(settleCoins(1000, [human(), human(), bot], [0]).deltas).toEqual([1700, -1000, 0]);
  });
  it('a person who leaves a table of computers pays the level to the house like any other loser', () => {
    expect(settleCoins(1000, [human(), bot], [1]).deltas).toEqual([-1000, 0]);
  });
  it('a balance never goes below 0: the loser pays only what he has (30), the winner gains 24 and the house gets 6', () => {
    expect(settleCoins(500, [human(), human(30), bot], [0]).deltas).toEqual([451, -30, 0]);
  });
  it('a tie between two people splits what the losers paid', () => {
    expect(settleCoins(100, [human(), human(), human(), human()], [0, 1]).deltas).toEqual([80, 80, -100, -100]);
  });
  it('a tie between a person and a computer: the gain is split in two, the computer share goes back to the house', () => {
    expect(settleCoins(100, [human(), human(), bot], [0, 2])).toMatchObject({ deltas: [35, -100, 0], fee: 65 });
  });
  it('no winner or everybody winning moves nothing', () => {
    expect(settleCoins(100, [human(), human()], []).deltas).toEqual([0, 0]);
    expect(settleCoins(100, [human(), human()], [0, 1]).deltas).toEqual([0, 0]);
  });
  it('coins are never created or destroyed: the changes plus the house take always add up to exactly 0', () => {
    for (const w of [[0], [1], [2], [0, 1], [1, 3]]) {
      const r = settleCoins(25, [human(100), human(100), bot, human(10)], w);
      expect(r.deltas.reduce((a, b) => a + b, 0) + r.fee).toBe(0); // rounding dust goes to the house, nothing disappears
      expect(Math.max(...r.deltas.map((d) => -d))).toBeLessThanOrEqual(25);
    }
  });
  it('is a pure function: running it twice on the same match gives the same answer', () => {
    const seats = [human(), human(), bot];
    expect(settleCoins(100, seats, [0])).toEqual(settleCoins(100, seats, [0]));
  });
});
describe('a drop costs a flat 20 coins at every table level', () => {
  it('25-coin table, 2 people: the person who drops loses 20, the other person gains 16 and the house gets 4', () => {
    const r = settleCoins(25, [human(100), dropper(100)], [0]);
    expect(r.deltas).toEqual([16, -20]); expect(r.pot).toBe(20); expect(r.fee).toBe(4);
  });
  it('the same 20 at a 50,000 table', () => expect(settleCoins(50_000, [human(60_000), dropper(60_000)], [0]).deltas).toEqual([16, -20]));
  it('never more than the table level or the balance', () => {
    expect(settleCoins(25, [human(), dropper(8)], [0]).deltas).toEqual([7, -8]);
  });
  it('a person who left (not a drop) still pays the full level', () => {
    expect(settleCoins(25, [human(), human(100)], [0]).deltas).toEqual([20, -25]);
  });
  it('4 people: the person who dropped pays 20, the others pay the level, the winner gains 191 and the house gets 29', () => {
    expect(settleCoins(100, [human(), dropper(), human(), human()], [0]).deltas).toEqual([191, -20, -100, -100]);
  });
  it('a drop against a computer winner costs the flat 20, paid to the house', () => expect(settleCoins(25, [dropper(100), bot], [1]).deltas).toEqual([-20, 0]));
  it('the amount is 20', () => expect(DROP_COINS).toBe(20));
});
describe('coinResultText', () => {
  it('shows the sign', () => { expect(coinResultText(300)).toBe('+300 coins'); expect(coinResultText(-100)).toBe('−100 coins'); expect(coinResultText(0)).toBe('0 coins'); });
});

describe('RUMMY_COIN_STAKES switch', () => {
  it('the default follows the switch', () => { expect(coinStakesApply()).toBe(RUMMY_COIN_STAKES); });
  it('off: coins are not settled and nothing is shown', () => {
    expect(coinStakesApply(false)).toBe(false);
    expect(visibleCoinResult({ delta: 100, balance: 200 }, false)).toBeNull();
  });
  it('on: coins are settled and the +N / -N result is shown (not when nothing moved)', () => {
    expect(coinStakesApply(true)).toBe(true);
    expect(visibleCoinResult({ delta: -100, balance: 0 }, true)).toEqual({ delta: -100, balance: 0 });
    expect(visibleCoinResult({ delta: 0, balance: 50 }, true)).toBeNull();
    expect(visibleCoinResult(null, true)).toBeNull();
  });
});

import { amountsByPlayer } from './coin-settlement';
describe('result screen: Won Amount for every person (from the settlement record)', () => {
  const players = [{ id: 'p0', bot: false }, { id: 'p1', bot: false }, { id: 'p2', bot: true }, { id: 'p3', bot: false }];
  const seats = [{ seat: 0, user_id: 'uA' }, { seat: 1, user_id: 'uB' }, { seat: 3, user_id: 'uC' }];
  it('maps each person to the amount the database settled for them, by table player id', () => {
    expect(amountsByPlayer(players, seats, { uA: -20, uB: 36, uC: -20 })).toEqual({ p0: -20, p1: 36, p3: -20 });
  });
  it('leaves computers out and shows 0 for a person with no entry', () => {
    const a = amountsByPlayer(players, [...seats, { seat: 2, user_id: 'uBot' }], { uB: 36 });
    expect(a).toEqual({ p0: 0, p1: 36, p3: 0 });
    expect('p2' in a).toBe(false);
  });
  it('never works anything out: the numbers are exactly the settled ones', () => {
    expect(amountsByPlayer(players, seats, { uA: -7, uB: 13, uC: -6 })).toEqual({ p0: -7, p1: 13, p3: -6 });
  });
});
