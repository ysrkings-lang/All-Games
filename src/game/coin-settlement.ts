import { DROP_COINS, houseFee } from './coin-policy';
/**
 * Free-coin win / lose at the end of a Rummy match (the same rules as the database function settle_rummy_coins, migration 0034).
 * Coins move ONLY between real people:
 *  - every losing person pays the table level, but never more than the balance (a balance cannot go below 0);
 *  - the platform fee (HOUSE_FEE_PERCENT of the total stakes, see houseFee) goes to the house account; the winning person(s) share the rest (a tie splits it equally);
 *    any coin lost to rounding also goes to the house, so the changes plus the house take always add up to exactly 0;
 *  - a computer neither pays nor wins: if the winner is a computer, or nobody lost who is a person, NOTHING moves;
 *  - a person who DROPPED (gave up the deal by choice) pays a flat DROP_COINS (20) at every level, never more than the level;
 *  - a person who left mid-match pays the full level like any other loser.
 */
export type SettleSeat = { human: boolean; balance: number; dropped?: boolean };
export function settleCoins(level: number, seats: SettleSeat[], winnerSeats: number[]): { deltas: number[]; pot: number; fee: number } {
  const winners = new Set(winnerSeats.filter((s) => s >= 0 && s < seats.length));
  const deltas = seats.map(() => 0);
  if (winners.size === 0 || winners.size >= seats.length || seats.length < 2) return { deltas, pot: 0, fee: 0 };
  const humanWinners = seats.map((seat, i) => (winners.has(i) && seat.human ? i : -1)).filter((i) => i >= 0);
  if (humanWinners.length === 0) return { deltas, pot: 0, fee: 0 };     // a computer won: nobody is charged
  let pot = 0; let humanLosers = 0;
  seats.forEach((seat, i) => {
    if (winners.has(i) || !seat.human) return;                          // winners and computers do not pay
    humanLosers++;
    const due = seat.dropped ? Math.min(DROP_COINS, level) : level;
    const paid = Math.min(due, Math.max(0, seat.balance));
    deltas[i] = -paid; pot += paid;
  });
  const fee = houseFee(pot, humanLosers, humanWinners.length);
  const share = Math.floor((pot - fee) / humanWinners.length);          // what each winner gains beyond their own stake
  humanWinners.forEach((i) => { deltas[i] = share; });
  return { deltas, pot, fee: pot - share * humanWinners.length };       // the house gets the fee plus any rounding dust
}
/** The line shown on the result screen. */
export function coinResultText(delta: number): string {
  return delta > 0 ? `+${delta.toLocaleString('en-IN')} coins` : delta < 0 ? `−${Math.abs(delta).toLocaleString('en-IN')} coins` : '0 coins';
}
/** The +N / -N result is shown only when stakes are on, and only if coins really moved. */
export function visibleCoinResult(result: { delta: number; balance: number } | null | undefined, stakesOn: boolean): { delta: number; balance: number } | null {
  return stakesOn && result && result.delta !== 0 ? result : null;
}
