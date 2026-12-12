import { seatPositions } from './seat-layout';
// Visual deal order derived from the real server deal: round-robin, 13 per seated player, from the dealer's left.
export interface DealStep { seat: number; n: number }
export function dealPlan(handSizes: number[], firstSeat = 0): DealStep[] {
  const seats = handSizes.length, steps: DealStep[] = [], given = handSizes.map(() => 0);
  for (let r = 0; r < 13; r++) for (let k = 0; k < seats; k++) {
    const seat = (firstSeat + k) % seats;
    if ((handSizes[seat] ?? 0) === 0) continue; // eliminated / empty seat receives nothing
    given[seat]!++; steps.push({ seat, n: given[seat]! });
  }
  return steps;
}
/** Seats in the order they play (shown right to left): the toss order first, then any seat that is not in it (out of the deal). Older matches have no order: seat order. */
export function displayOrder(order: number[] | undefined, seats: number): number[] {
  const base = order?.length ? order.filter((s) => s >= 0 && s < seats) : [];
  const rest = Array.from({ length: seats }, (_, i) => i).filter((i) => !base.includes(i));
  return [...base, ...rest];
}
/** Where a seat is, relative to the deck in the middle (50, 45), in cqw/cqh offsets. The viewer is at the bottom; the others follow anticlockwise (right to left) from the right, in `order` (default: seat order). */
export function seatOffset(seat: number, mySeat: number, seats: number, order?: number[]): { x: number; y: number } {
  const d = displayOrder(order, seats);
  const rel = (d.indexOf(seat) - d.indexOf(mySeat) + seats) % seats;
  if (rel === 0) return { x: 0, y: 34 };
  const spot = seatPositions(seats - 1)[seats - 1 - rel] ?? { x: 50, y: 20 }; // the player after me (rel 1) sits on the RIGHT: turns go right to left
  return { x: spot.x - 50, y: spot.y - 45 };
}
