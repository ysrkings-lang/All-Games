import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/features/game-history/game-history.functions', () => ({ myGameHistory: vi.fn() }));
import { GameResultsView, signed } from './GameResults';
import { buildGameHistory, type LedgerRow } from '@/features/game-history/classify';

afterEach(cleanup);
const NOW = Date.parse('2026-12-02T12:00:00Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (reference: string, amount: number, min: number): LedgerRow => ({ amount, reason: 'x', reference, created_at: new Date(NOW - min * 60_000).toISOString() });
const data = () => ({ ...buildGameHistory([
  row(`rummy-win:${id(1)}:u`, 20, 600), row(`rummy-loss:${id(2)}:u`, -25, 500),
  row(`av-bet:${id(3)}`, -10, 400), row(`av-win:${id(3)}`, 30, 400),
  row(`rl-bet:${id(4)}`, -50, 300),
  row(`tp:bet:${id(5)}:0:1:0`, -10, 200), row(`tp:win:${id(5)}:u`, 60, 200),
], NOW), days: 90 });

describe('My results in every game (dashboard)', () => {
  it('shows all four games with their net coins in the right colour sign', () => {
    render(<GameResultsView data={data()} />);
    expect(screen.getByTestId('gr-net-rummy').textContent).toBe('−5');      // won 20, lost 25
    expect(screen.getByTestId('gr-net-aviator').textContent).toBe('+20');
    expect(screen.getByTestId('gr-net-roulette').textContent).toBe('−50');
    expect(screen.getByTestId('gr-net-teenpatti').textContent).toBe('+50');
    for (const g of ['rummy', 'teenpatti', 'aviator', 'roulette']) expect(screen.getByTestId(`gr-card-${g}`)).toBeTruthy();
    expect(screen.getByTestId('gr-total').textContent).toContain('+15 coins'); // −5 +20 −50 +50
  });
  it('lists the latest results of every game, newest first, with Won / Lost and the amount', () => {
    render(<GameResultsView data={data()} />);
    const rows = screen.getAllByTestId('gr-row');
    expect(rows).toHaveLength(5);
    expect(rows[0]!.textContent).toContain('Teen Patti'); expect(rows[0]!.textContent).toContain('Won'); expect(rows[0]!.textContent).toContain('+50');
    expect(rows.some((r) => r.textContent!.includes('Rummy') && r.textContent!.includes('Lost') && r.textContent!.includes('−25'))).toBe(true);
  });
  it('can show one game at a time', () => {
    render(<GameResultsView data={data()} />);
    fireEvent.click(screen.getByTestId('gr-filter-aviator'));
    const rows = screen.getAllByTestId('gr-row'); expect(rows).toHaveLength(1); expect(within(rows[0]!).getByText('Aviator')).toBeTruthy();
    expect(screen.getByTestId('gr-filter-aviator').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('gr-filter-all')); expect(screen.getAllByTestId('gr-row')).toHaveLength(5);
  });
  it('a player with no games sees an empty state, not four empty cards', () => {
    render(<GameResultsView data={{ ...buildGameHistory([], NOW), days: 90 }} />);
    expect(screen.getByText('No games yet')).toBeTruthy(); expect(screen.queryByTestId('gr-card-rummy')).toBeNull();
  });
  it('a game in progress shows as "In play" and is not counted as lost', () => {
    const d = { ...buildGameHistory([row(`av-bet:${id(9)}`, -10, 1)], NOW), days: 90 };
    render(<GameResultsView data={d} />);
    expect(screen.getByText('In play')).toBeTruthy(); expect(screen.getByTestId('gr-net-aviator').textContent).toBe('0'); expect(screen.getByText('1 in play now')).toBeTruthy();
  });
  it('formats amounts with a real minus sign', () => { expect(signed(1500)).toBe('+1,500'); expect(signed(-1500)).toBe('−1,500'); expect(signed(0)).toBe('0'); });
});
