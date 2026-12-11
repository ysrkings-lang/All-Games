import { describe, expect, it } from 'vitest';
import { aggregateComputers } from './rummy-computers';

describe('Admin: per-computer report', () => {
  const rows = [
    { ai_name: 'Ravi', result: 'LOSS', amount: -100 }, { ai_name: 'Ravi', result: 'LOSS', amount: -100 }, { ai_name: 'Ravi', result: 'WIN', amount: 180 },
    { ai_name: 'Sita', result: 'WIN', amount: 90 }, { ai_name: 'Sita', result: 'LOSS', amount: 0 },
  ];
  it('adds up matches, wins, losses, won, lost and net for each computer', () => {
    expect(aggregateComputers(rows)).toEqual([
      { name: 'Ravi', matches: 3, wins: 1, losses: 2, won: 180, lost: 200, net: -20 },
      { name: 'Sita', matches: 2, wins: 1, losses: 1, won: 90, lost: 0, net: 90 },
    ]);
  });
  it('the per-computer totals add up to the AI totals', () => {
    const all = aggregateComputers(rows);
    expect(all.reduce((n, c) => n + c.net, 0)).toBe(rows.reduce((n, r) => n + r.amount, 0));
    expect(all.reduce((n, c) => n + c.matches, 0)).toBe(rows.length);
  });
  it('is empty when there are no computer matches', () => { expect(aggregateComputers([])).toEqual([]); });
});
