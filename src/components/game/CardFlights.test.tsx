import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createMatch } from '@/game/match';
import { useCardFlights } from './CardFlights';

describe('useCardFlights', () => {
  it('does not loop forever while animations are off (a phone held upright: the table is turned with CSS)', () => {
    // Before the fix this threw "Maximum update depth exceeded": the effect runs after every render and set a NEW {} each time.
    const table = createMatch(['A', 'B'], 1, 30).table;
    const { result, rerender } = renderHook((p: { dealKey: string }) => useCardFlights({ table, mySeat: 0, dealKey: p.dealKey, enabled: false }), { initialProps: { dealKey: 'room-1' } });
    expect(result.current.pending).toEqual({});
    rerender({ dealKey: 'room-1' });
    rerender({ dealKey: 'room-2' }); // a new deal while animations are off
    expect(result.current.pending).toEqual({});
    expect(result.current.layer).toBeNull();
  });
  it('is stable with animations on too', () => {
    const table = createMatch(['A', 'B'], 1, 30).table;
    const { result } = renderHook(() => useCardFlights({ table, mySeat: 0, dealKey: 'room-1', enabled: true }));
    expect(result.current.pending).toEqual({});
  });
});
