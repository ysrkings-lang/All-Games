// Toss for the first turn of a deal. Pure and server-side: it is called only when a deal is made (createMatch / nextDeal), takes nothing from a player,
// and its result is stored in the table (`table.order`, `table.toss`), so a client can only display it.
import { createDeck, shuffle, type Card } from './engine';

/** The toss cards are shown for 3 seconds, then the players slide to their new seats (MOVE_MS, with "<name> plays first"), then the deal starts. The turn timer starts after all of it. */
export const TOSS_MS = 3000;
export const MOVE_MS = 1800;
/** A new match opens with "The game will start in N seconds" before the toss. */
export const START_COUNTDOWN_MS = 5000;
export const TOSS_TOTAL_MS = START_COUNTDOWN_MS + TOSS_MS + MOVE_MS;
/** Time the deal animation (shuffle, wild joker, dealing) needs: nobody, computers included, moves before the player has seen the joker and the cards. */
export const DEAL_ANIM_MS = 4500;

/** Ace is high; suits do not matter. */
export const tossValue = (c: Card): number => (c.rank === 1 ? 14 : c.rank);

export interface Toss {
  /** The card each seat ended with (null for a seat that is not in this deal). Players who tied at the top show their last redraw card. */
  cards: (Card | null)[];
  /** Seats in the order they play: highest card first. */
  order: number[];
  first: number;
  /** How many draws it took (1 = no tie at the top). */
  draws: number;
}

/**
 * Every seat draws one card from a fresh shuffled deck (jokers left out). The seat order is the cards from higher to lower, so the highest card plays first
 * and the turns follow this order. Players with equal cards draw again from a fresh deck, only they, until every place is decided.
 * `shuf` is only for tests.
 */
export function tossForTurn(seats: number[], shuf: <T>(a: T[]) => T[] = shuffle): Toss {
  const cards: (Card | null)[] = Array.from({ length: Math.max(0, ...seats) + 1 }, () => null);
  let draws = 0;
  const drawFor = (group: number[]): Map<number, number> => {
    draws++;
    const deck = shuf(createDeck().filter((c) => c.rank >= 1));
    const values = new Map<number, number>();
    // The id is prefixed: a toss card must never be mistaken for the same card of the real deal.
    group.forEach((s, i) => { cards[s] = { ...deck[i]!, id: `toss-${deck[i]!.id}` }; values.set(s, tossValue(deck[i]!)); });
    return values;
  };
  // Highest first; every run of equal cards draws again among themselves (repeat until no tie is left).
  const rank = (group: number[], values: Map<number, number>): number[] => {
    const sorted = group.slice().sort((a, b) => values.get(b)! - values.get(a)! || a - b);
    const out: number[] = [];
    for (let i = 0; i < sorted.length;) {
      let j = i; while (j < sorted.length && values.get(sorted[j]!) === values.get(sorted[i]!)) j++;
      const run = sorted.slice(i, j);
      out.push(...(run.length === 1 ? run : rank(run, drawFor(run))));
      i = j;
    }
    return out;
  };
  const order = rank(seats, drawFor(seats));
  return { cards, order, first: order[0]!, draws };
}
