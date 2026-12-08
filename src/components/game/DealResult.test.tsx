import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach } from 'vitest';
import { DealResult, resultRows } from './DealResult';
import type { Card } from '@/game/engine';
import type { Player } from '@/game/table';

afterEach(cleanup);
const c = (rank: number, suit: Card['suit'], n: number): Card => ({ id: `${suit}${rank}-${n}`, rank, suit });
const run = (rs: number[], s: Card['suit'], n: number) => rs.map((r, i) => c(r, s, n + i));
const P = (id: string, name: string, score: number, extra: Partial<Player> = {}): Player => ({ id, name, bot: false, hand: [], drawn: true, dropped: false, score, ...extra });
const players: Player[] = [
  P('a', 'Asha', 62, { shown: [run([6, 7, 8], 'S', 0), [c(2, 'H', 9), c(9, 'D', 9), c(12, 'C', 9)]] }),
  P('b', 'Bala', 0, { shown: [run([1, 2, 3], 'D', 20), run([5, 6, 7], 'H', 30)] }),
  P('c', 'Chitra', 20, { dropped: true }),
  P('d', 'Deva', 30, { shown: [run([4, 5, 6], 'C', 40)] }),
];
const props = { gameId: '331943-9', players, wildRank: 13, winnerId: 'b', secondsLeft: 5, continues: true, onLeave: () => undefined, onContinue: () => undefined };

describe('DealResult (end-of-deal table)', () => {
  it('sorts the winner first, then the lowest score to the highest', () => {
    expect(resultRows(players, 'b').map((p) => p.name)).toEqual(['Bala', 'Chitra', 'Deva', 'Asha']);
    render(<DealResult {...props} />);
    expect(screen.getAllByTestId('result-name').map((e) => e.textContent)).toEqual(['Bala', 'Chitra', 'Deva', 'Asha']);
  });
  it('shows the game id, a trophy for the winner, Lost for the others and Dropped for a dropped player', () => {
    render(<DealResult {...props} />);
    expect(screen.getByTestId('result-game-id').textContent).toBe('Game ID: 331943-9');
    const rows = screen.getAllByTestId('result-row');
    expect(within(rows[0]!).getByLabelText('Winner')).toBeTruthy();
    expect(within(rows[1]!).getByTestId('result-status').textContent).toBe('Dropped');
    expect(within(rows[2]!).getByTestId('result-status').textContent).toBe('Lost');
    expect(within(rows[3]!).getByTestId('result-status').textContent).toBe('Lost');
  });
  it('shows the game score from the deal result (winner 0)', () => {
    render(<DealResult {...props} />);
    expect(screen.getAllByTestId('result-score').map((e) => e.textContent)).toEqual(['0', '20', '30', '62']);
  });
  it('a green bar under a valid group, a red bar under an invalid group', () => {
    render(<DealResult {...props} />);
    const asha = screen.getAllByTestId('result-row')[3]!;
    const bars = within(asha).getAllByTestId('result-bar');
    expect(bars[0]!.className).toContain('bg-success'); // 6 7 8 of spades: pure sequence
    expect(bars[1]!.className).toContain('bg-destructive'); // 2 9 Q: invalid
  });
  it('won amount comes only from the amounts given (server record); a player without one shows a dash', () => {
    render(<DealResult {...props} amounts={{ b: 53, a: -62 }} />);
    const amounts = screen.getAllByTestId('result-amount');
    expect(amounts.map((e) => e.textContent)).toEqual(['+53', '—', '—', '−62']);
    expect(amounts[0]!.className).toContain('text-success');
    expect(amounts[3]!.className).toContain('text-destructive');
  });
  it('footer: Leave Table, the countdown in the middle, Continue on the right', () => {
    const onLeave = vi.fn(), onContinue = vi.fn();
    render(<DealResult {...props} onLeave={onLeave} onContinue={onContinue} />);
    expect(screen.getByTestId('result-countdown').textContent).toBe('Next game starts in 5 second(s)');
    fireEvent.click(screen.getByTestId('result-leave')); fireEvent.click(screen.getByTestId('result-continue'));
    expect(onLeave).toHaveBeenCalledTimes(1); expect(onContinue).toHaveBeenCalledTimes(1);
  });
  it('the table scrolls inside the modal (no page overflow)', () => {
    render(<DealResult {...props} />);
    const scroller = screen.getAllByTestId('result-row')[0]!.closest('.overflow-auto');
    expect(scroller).not.toBeNull();
    expect(screen.getByTestId('deal-result').firstElementChild!.className).toContain('max-h-[94cqh]');
  });
});
