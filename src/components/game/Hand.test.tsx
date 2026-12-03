import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Hand } from './Hand';

// jsdom has no PointerEvent; a mouse event with the same fields is enough for the Hand.
if (!('PointerEvent' in window)) (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class PointerEvent extends MouseEvent {};

const groups = [[{ id: 'a', rank: 1, suit: 'S' as const }, { id: 'b', rank: 2, suit: 'S' as const }, { id: 'c', rank: 3, suit: 'S' as const }]];
const draw = (locked?: boolean) => {
  const onTap = vi.fn(); const onMove = vi.fn();
  const view = render(<Hand groups={groups} wildRank={9} selected={[]} portrait={false} dealt freshId={null} onTap={onTap} onMove={onMove} {...(locked === undefined ? {} : { locked })} />);
  return { ...view, onTap, onMove };
};
const tap = (el: Element) => { fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 5, clientY: 5 }); fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 5 }); };

describe('Hand after I submitted my cards (locked)', () => {
  it('is dimmed and marked locked, and a tap does nothing', () => {
    const { container, onTap, onMove } = draw(true);
    const hand = container.querySelector('[data-testid="hand"]')!;
    expect(hand.getAttribute('data-locked')).toBe('true');
    expect(hand.className).toMatch(/opacity-70/);
    expect(hand.className).toMatch(/pointer-events-none/);
    tap(container.querySelector('[data-card="a"]')!);
    expect(onTap).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
  });
  it('an unlocked hand still reacts to a tap and is not dimmed', () => {
    const { container, onTap } = draw(false);
    const hand = container.querySelector('[data-testid="hand"]')!;
    expect(hand.getAttribute('data-locked')).toBe('false');
    expect(hand.className).not.toMatch(/opacity-70/);
    tap(container.querySelector('[data-card="a"]')!);
    expect(onTap).toHaveBeenCalledWith('a');
  });
});

describe('the bar under each group (green = valid, red = invalid with its points) and the arrows', () => {
  const mixed = [
    [{ id: 'a', rank: 4, suit: 'S' as const }, { id: 'b', rank: 5, suit: 'S' as const }, { id: 'c', rank: 6, suit: 'S' as const }],
    [{ id: 'd', rank: 10, suit: 'H' as const }, { id: 'e', rank: 12, suit: 'C' as const }],
    [{ id: 'f', rank: 3, suit: 'D' as const }, { id: 'g', rank: 3, suit: 'C' as const }, { id: 'h', rank: 3, suit: 'H' as const }],
  ];
  const draw2 = (onMoveGroup?: (g: number, d: -1 | 1) => void) => render(<Hand groups={mixed} wildRank={9} selected={[]} portrait={false} dealt freshId={null} onTap={vi.fn()} onMove={vi.fn()} {...(onMoveGroup ? { onMoveGroup } : {})} />);
  it('names valid groups and shows "Invalid (points)" for the others', () => {
    const { container } = draw2();
    const bars = [...container.querySelectorAll('[data-testid="group-label"]')];
    expect(bars.map((b) => b.getAttribute('data-kind'))).toEqual(['pure', 'invalid', 'set']);
    expect(bars.map((b) => b.querySelector('[data-testid="group-name"]')!.textContent)).toEqual(['Pure Sequence', 'Invalid (20)', 'Set']);
    expect(bars[0]!.className).toMatch(/bg-success/); expect(bars[1]!.className).toMatch(/bg-destructive/);
  });
  it('the arrows move that group; the first has no left arrow and the last no right arrow', () => {
    const onMoveGroup = vi.fn();
    const { container } = draw2(onMoveGroup);
    const left = [...container.querySelectorAll<HTMLButtonElement>('[data-testid="group-left"]')], right = [...container.querySelectorAll<HTMLButtonElement>('[data-testid="group-right"]')];
    expect(left[0]!.disabled).toBe(true); expect(right[2]!.disabled).toBe(true); expect(left[1]!.disabled).toBe(false); expect(right[0]!.disabled).toBe(false);
    fireEvent.click(right[0]!); expect(onMoveGroup).toHaveBeenLastCalledWith(0, 1);
    fireEvent.click(left[2]!); expect(onMoveGroup).toHaveBeenLastCalledWith(2, -1);
  });
  it('without the handler there are no arrows, and a locked hand cannot move groups', () => {
    expect(draw2().container.querySelectorAll('[data-testid="group-left"]').length).toBe(0);
    const onMoveGroup = vi.fn();
    const { container } = render(<Hand groups={mixed} wildRank={9} selected={[]} portrait={false} dealt freshId={null} locked onTap={vi.fn()} onMove={vi.fn()} onMoveGroup={onMoveGroup} />);
    expect([...container.querySelectorAll<HTMLButtonElement>('[data-testid="group-right"]')].every((b) => b.disabled)).toBe(true);
  });
});
