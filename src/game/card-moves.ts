// Which card moves happened between two table snapshots, worked out from PUBLIC information only: hand SIZES, the open pile, and (for my own
// seat) my own hand. The closed deck is never read: a closed-deck pick is only ever "a card back flew to that seat", so an opponent's
// card face cannot leak through the animation. The animation layer runs only on snapshots the server has already confirmed.
import type { Card } from './engine';
import type { Table } from './table';

export type CardMove =
  /** `from: 'deck'` = closed deck. `cardId` is set only for MY pick from the closed deck (my own new card). `card` is set for an open-deck pick (a public card). */
  | { kind: 'pick'; seat: number; from: 'deck' | 'discard'; cardId?: string; card?: Card }
  | { kind: 'discard'; seat: number; card: Card };

/** At most this many actions between two snapshots are animated (a bot's pick + discard is two); anything bigger just appears. */
export const MAX_ANIMATED_ACTIONS = 2;

export function diffMoves(prev: Table, next: Table, mySeat: number): CardMove[] {
  if (prev === next || prev.players.length !== next.players.length) return [];
  const steps = next.lastActionId - prev.lastActionId;
  if (steps <= 0 || steps > MAX_ANIMATED_ACTIONS) return []; // a new deal, a reload, or too many missed moves: no replay
  const seat = prev.turn;
  const before = prev.players[seat], after = next.players[seat];
  if (!before || !after) return [];
  const dHand = after.hand.length - before.hand.length;
  const dPile = next.discard.length - prev.discard.length;
  const oldTop = prev.discard.at(-1), newTop = next.discard.at(-1);
  const topChanged = oldTop?.id !== newTop?.id;

  const pickDeck = (): CardMove => {
    if (seat !== mySeat) return { kind: 'pick', seat, from: 'deck' }; // an opponent's closed-deck card: never identified
    const had = new Set(before.hand.map((c) => c.id));
    const mine = after.hand.find((c) => !had.has(c.id));
    return mine ? { kind: 'pick', seat, from: 'deck', cardId: mine.id } : { kind: 'pick', seat, from: 'deck' };
  };
  const pickOpen = (): CardMove[] => (oldTop ? [{ kind: 'pick', seat, from: 'discard', card: oldTop, cardId: oldTop.id }] : []);
  const dropped = (): CardMove[] => (newTop ? [{ kind: 'discard', seat, card: newTop }] : []);

  if (dHand === 1 && dPile === 0 && !topChanged) return [pickDeck()];
  if (dHand === 1 && dPile === -1) return pickOpen();
  if (dHand === -1 && dPile === 1) return dropped();
  if (dHand === 0 && dPile === 1) return [pickDeck(), ...dropped()]; // computer seat: closed-deck pick + discard in one step
  if (dHand === 0 && dPile === 0 && topChanged) return [...pickOpen(), ...dropped()]; // computer seat: open-deck pick + discard in one step
  return [];
}
