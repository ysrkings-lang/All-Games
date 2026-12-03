import { describe, expect, it } from 'vitest';
import { buildGameHistory, classify, resultsOf, summarize, type LedgerRow } from './classify';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (reference: string | null, amount: number, min = 60, reason = 'x'): LedgerRow => ({ amount, reason, reference, created_at: ago(min) });

describe('which game a coin movement belongs to', () => {
  it('knows the four games from their references', () => {
    expect(classify(`rummy-win:${id(1)}:${id(9)}`)).toEqual({ game: 'rummy', key: id(1) });
    expect(classify(`rummy-loss:${id(1)}:${id(9)}`)).toEqual({ game: 'rummy', key: id(1) });
    expect(classify(`av-bet:${id(2)}`)).toEqual({ game: 'aviator', key: id(2) });
    expect(classify(`av-win:${id(2)}`)).toEqual({ game: 'aviator', key: id(2) });
    expect(classify(`av-refund:${id(2)}`)).toEqual({ game: 'aviator', key: id(2) });
    expect(classify(`rl-bet:${id(3)}`)).toEqual({ game: 'roulette', key: id(3) });
    expect(classify(`rl-win:${id(3)}`)).toEqual({ game: 'roulette', key: id(3) });
    expect(classify(`tp:bet:${id(4)}:1:7:0`)).toEqual({ game: 'teenpatti', key: id(4) });
    expect(classify(`tp:win:${id(4)}:${id(9)}`)).toEqual({ game: 'teenpatti', key: id(4) });
  });
  it('ignores everything that is not a game result: welcome credit, daily reward, top-ups, purchases, admin changes', () => {
    for (const ref of [`signup:${id(1)}`, 'daily:2026-12-02:u', 'topup:2026-12-02:u', `purchase:${id(1)}`, 'admin:adjust:1', 'weird', '', null, undefined]) expect(classify(ref as string | null)).toBeNull();
  });
});

describe('one result per match, bet, spin or round', () => {
  it('Rummy: one line per match, a win or a loss', () => {
    const r = resultsOf([row(`rummy-win:${id(1)}:${id(9)}`, 20), row(`rummy-loss:${id(2)}:${id(9)}`, -25)], NOW);
    expect(r.map((x) => [x.game, x.net, x.outcome]).sort()).toEqual([['rummy', -25, 'lost'], ['rummy', 20, 'won']]);
  });
  it('Aviator: the bet and its win are ONE result with the net (bet 10, cashed out 25 = won 15); an uncashed bet is lost; a refund is even', () => {
    const r = resultsOf([row(`av-bet:${id(1)}`, -10), row(`av-win:${id(1)}`, 25), row(`av-bet:${id(2)}`, -10), row(`av-bet:${id(3)}`, -10), row(`av-refund:${id(3)}`, 10)], NOW);
    const by = (k: string) => r.find((x) => x.key === k)!;
    expect([by(id(1)).net, by(id(1)).outcome]).toEqual([15, 'won']);
    expect([by(id(2)).net, by(id(2)).outcome]).toEqual([-10, 'lost']);
    expect([by(id(3)).net, by(id(3)).outcome]).toEqual([0, 'even']);
    expect(r).toHaveLength(3);
  });
  it('Roulette: the stake and the payout of one spin are one result', () => {
    const r = resultsOf([row(`rl-bet:${id(5)}`, -30), row(`rl-win:${id(5)}`, 0 + 70)], NOW);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ game: 'roulette', net: 40, outcome: 'won' });
  });
  it('Teen Patti: boot, raises and the pot of one round are one result', () => {
    const r = resultsOf([row(`tp:bet:${id(6)}:0:1:0`, -10), row(`tp:bet:${id(6)}:0:3:1`, -40), row(`tp:win:${id(6)}:${id(9)}`, 120), row(`tp:bet:${id(7)}:0:1:0`, -10), row(`tp:bet:${id(7)}:0:2:1`, -20)], NOW);
    expect(r.find((x) => x.key === id(6))).toMatchObject({ net: 70, outcome: 'won' });
    expect(r.find((x) => x.key === id(7))).toMatchObject({ net: -30, outcome: 'lost' });
  });
  it('the same id in two games never mixes', () => {
    const r = resultsOf([row(`av-bet:${id(1)}`, -10), row(`rl-bet:${id(1)}`, -5)], NOW);
    expect(r).toHaveLength(2);
  });
  it('newest first, and a non-game line is skipped', () => {
    const r = resultsOf([row(`rummy-win:${id(1)}:u`, 5, 300), row(`rummy-loss:${id(2)}:u`, -5, 10), row('signup:u', 100, 1)], NOW);
    expect(r.map((x) => x.key)).toEqual([id(2), id(1)]);
  });
});

describe('a game that is still being played is not counted as lost', () => {
  it('a fresh unpaid bet (Aviator, Roulette, Teen Patti) is "in play"; the same bet an hour later is a loss', () => {
    const fresh = resultsOf([row(`av-bet:${id(1)}`, -10, 1), row(`rl-bet:${id(2)}`, -10, 2), row(`tp:bet:${id(3)}:0:1:0`, -10, 3)], NOW);
    expect(fresh.every((x) => x.outcome === 'in_play')).toBe(true);
    const old = resultsOf([row(`av-bet:${id(1)}`, -10, 60)], NOW); expect(old[0]!.outcome).toBe('lost');
  });
  it('Rummy is written only when the match is over, so a fresh Rummy loss is a real loss', () => {
    expect(resultsOf([row(`rummy-loss:${id(1)}:u`, -25, 1)], NOW)[0]!.outcome).toBe('lost');
  });
  it('a fresh WIN is a win at once', () => { expect(resultsOf([row(`av-bet:${id(1)}`, -10, 1), row(`av-win:${id(1)}`, 15, 1)], NOW)[0]!.outcome).toBe('won'); });
  it('in-play rounds are shown but not counted in the totals', () => {
    const h = summarize(resultsOf([row(`av-bet:${id(1)}`, -10, 1)], NOW));
    expect(h.summaries.aviator).toMatchObject({ inPlay: 1, played: 0, lost: 0, lostCoins: 0, net: 0 });
  });
});

describe('totals per game', () => {
  const rows = [
    row(`rummy-win:${id(1)}:u`, 20), row(`rummy-loss:${id(2)}:u`, -25), row(`rummy-loss:${id(3)}:u`, -20),
    row(`av-bet:${id(4)}`, -10), row(`av-win:${id(4)}`, 30), row(`av-bet:${id(5)}`, -10),
    row(`rl-bet:${id(6)}`, -50), row(`rl-win:${id(6)}`, 50),
    row(`tp:bet:${id(7)}:0:1:0`, -10), row(`tp:win:${id(7)}:u`, 60), row('daily:2026-12-01:u', 20), row('signup:u', 100),
  ];
  const h = buildGameHistory(rows, NOW);
  it('Rummy: played 3, won 1, lost 2, gained 20, lost 45, net -25', () => expect(h.summaries.rummy).toMatchObject({ played: 3, won: 1, lost: 2, gained: 20, lostCoins: 45, net: -25 }));
  it('Aviator: played 2, won 1, lost 1, gained 20, lost 10, net +10', () => expect(h.summaries.aviator).toMatchObject({ played: 2, won: 1, lost: 1, gained: 20, lostCoins: 10, net: 10 }));
  it('Roulette: a spin that paid back its stake is even', () => expect(h.summaries.roulette).toMatchObject({ played: 1, even: 1, won: 0, lost: 0, net: 0 }));
  it('Teen Patti: gained 50', () => expect(h.summaries.teenpatti).toMatchObject({ played: 1, won: 1, gained: 50, net: 50 }));
  it('the overall total adds the games and never counts the welcome credit or daily reward', () => expect(h.total).toEqual({ gained: 90, lostCoins: 55, net: 35, played: 7 }));
  it('every game is always present, even with no results', () => { const e = buildGameHistory([], NOW); expect(Object.keys(e.summaries)).toEqual(['rummy', 'teenpatti', 'aviator', 'roulette']); expect(e.total.played).toBe(0); expect(e.recent).toEqual([]); });
  it('the recent list is cut to the number asked for, newest first', () => {
    const many = Array.from({ length: 60 }, (_, i) => row(`rummy-win:${id(100 + i)}:u`, 5, 10 + i));
    const r = buildGameHistory(many, NOW, 40).recent; expect(r).toHaveLength(40); expect(r[0]!.key).toBe(id(100));
  });
});
