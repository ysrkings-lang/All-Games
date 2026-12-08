import { DROP_COINS, houseFee } from './coin-policy';
/**
 * Free-coin win / lose at the end of a Rummy match (the same rules as the database function settle_rummy_coins, migration 0044).
 * Every seat stakes the table level. A computer seat is backed by the HOUSE RESERVE:
 *  - every losing person pays the table level, but never more than the balance (a balance cannot go below 0); a person who DROPPED pays a flat DROP_COINS (20) at most;
 *  - every losing computer stakes the level from the reserve, but only when a person is paid by it;
 *  - the platform fee (HOUSE_FEE_PERCENT of the total stakes, see houseFee) goes to the house; the winners share the rest (a tie splits it equally); a winning computer's share goes back to the house;
 *  - fee is the reserve's net change for the match: what the people paid minus what the winning people received. It is NEGATIVE when a person beat the computers, and the people's deltas plus it always add up to exactly 0;
 *  - if only computers win, the people's payments go to the house; a table of computers only moves nothing.
 * The database refuses to pay more than the reserve holds (the match is parked until the admin adds coins); this pure function does not know the reserve.
 */
export type SettleSeat = { human: boolean; balance: number; dropped?: boolean };
export function settleCoins(level: number, seats: SettleSeat[], winnerSeats: number[]): { deltas: number[]; pot: number; fee: number } {
  const winners = new Set(winnerSeats.filter((s) => s >= 0 && s < seats.length));
  const deltas = seats.map(() => 0);
  if (winners.size === 0 || winners.size >= seats.length || seats.length < 2) return { deltas, pot: 0, fee: 0 };
  if (!seats.some((s) => s.human)) return { deltas, pot: 0, fee: 0 };
  const humanWinners = seats.map((seat, i) => (winners.has(i) && seat.human ? i : -1)).filter((i) => i >= 0);
  const compLosers = seats.filter((seat, i) => !winners.has(i) && !seat.human).length;
  const lossesTotal = seats.length - winners.size;
  let humanPaid = 0;
  seats.forEach((seat, i) => {
    if (winners.has(i) || !seat.human) return;
    const due = seat.dropped ? Math.min(DROP_COINS, level) : level;
    const paid = Math.min(due, Math.max(0, seat.balance));
    deltas[i] = paid > 0 ? -paid : 0; humanPaid += paid;
  });
  if (humanWinners.length === 0) return { deltas, pot: humanPaid, fee: humanPaid };   // only computers won: the house keeps what the people paid
  const pot = humanPaid + compLosers * level;
  const fee = houseFee(pot, lossesTotal, winners.size);
  const share = Math.floor((pot - fee) / winners.size);                                // what each winner gains beyond their own stake
  humanWinners.forEach((i) => { deltas[i] = share; });
  return { deltas, pot, fee: humanPaid - share * humanWinners.length };
}
/** The line shown on the result screen. */
export function coinResultText(delta: number): string {
  return delta > 0 ? `+${delta.toLocaleString('en-IN')} coins` : delta < 0 ? `−${Math.abs(delta).toLocaleString('en-IN')} coins` : '0 coins';
}
/** The +N / -N result is shown only when stakes are on, and only if coins really moved. */
/** The result screen's "Won Amount" for every PERSON: what the database settled for the person in that seat (keyed by the table's player id). Computers are left out. Nothing is worked out. */
export function amountsByPlayer(players: { id: string; bot: boolean }[], seats: { seat: number; user_id: string }[], deltas: Record<string, number>): Record<string, number> {
  return Object.fromEntries(seats.flatMap((r) => { const p = players[r.seat]; return p && !p.bot ? [[p.id, Number(deltas[r.user_id] ?? 0)] as [string, number]] : []; }));
}
export type CoinResult = { delta: number; balance: number; /** What the server's settlement record says for every PERSON at the table (by player id). Computers are not in it. */ amounts?: Record<string, number> };
export function visibleCoinResult(result: CoinResult | null | undefined, stakesOn: boolean): CoinResult | null {
  return stakesOn && result && result.delta !== 0 ? result : null;
}
