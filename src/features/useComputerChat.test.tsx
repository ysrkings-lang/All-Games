import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deal, type Table } from '@/game/table';
import { useComputerChat } from './useComputerChat';

const fresh = (): Table => deal(['You', 'Ravi', 'Priya']); // computers are every seat but the first
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const run = (t: Table, extra: Partial<Parameters<typeof useComputerChat>[0]> = {}) => renderHook((p: { table: Table }) => useComputerChat({ table: p.table, round: 1, seed: 'room-1', myId: 'p0', reactToMyMoves: true, ...extra }), { initialProps: { table: t } });

describe('computer chat hook', () => {
  it('a computer welcomes the table a few seconds after a new deal, with the AI kind', () => {
    const { result } = run(fresh());
    expect(result.current).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(2600); });
    expect(result.current).toHaveLength(1);
    expect(result.current[0]!.kind).toBe('ai');
    expect(['Ravi', 'Priya']).toContain(result.current[0]!.display_name); // never "You"
  });
  it('stays quiet when the table is opened in the middle of a deal (a reload)', () => {
    const t = { ...fresh(), lastActionId: 9 };
    const { result } = run(t);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(result.current).toHaveLength(0);
  });
  it('says a closing line when the deal ends, and congratulates when I won', () => {
    const t0 = { ...fresh(), lastActionId: 9 };
    const { result, rerender } = run(t0);
    rerender({ table: { ...t0, phase: 'over' as const, winner: 'p0' } });
    act(() => { vi.advanceTimersByTime(1300); });
    expect(result.current).toHaveLength(1);
    expect(result.current[0]!.kind).toBe('ai');
  });
  it('does not talk when every computer is gone', () => {
    const t = fresh(); t.players = t.players.map((p, i) => (i === 0 ? p : { ...p, dropped: true }));
    const { result } = run(t);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current).toHaveLength(0);
  });
  it('every table that sees the same room and deal gets the same words', () => {
    const a = run(fresh()), b = run(fresh());
    act(() => { vi.advanceTimersByTime(2600); });
    expect(a.result.current[0]!.body).toBe(b.result.current[0]!.body);
    expect(a.result.current[0]!.display_name).toBe(b.result.current[0]!.display_name);
  });
});
