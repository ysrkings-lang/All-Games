// Teen Patti turn timers, run by the background worker (no browser needed). Pure rules, no database: unit-tested.
export interface DueRound { id: string; table_id: string; current_turn_seat: number | null; turn_deadline_at: string | null }
export interface SeatLite { table_id: string; seat_index: number; user_id: string | null; is_bot: boolean; status: string }

/** The people whose turn has run out: one entry per table. Only a seated PERSON counts (a computer's turn is the table's own bot move) who is still in the round.
 *  The person's own seat is who the server acts for: the check packs them (or gives them the one grace) exactly as the browser's timeout check did. */
export function pickTimedOut(rounds: readonly DueRound[], seats: readonly SeatLite[], now: number): { tableId: string; roundId: string; userId: string }[] {
  const out: { tableId: string; roundId: string; userId: string }[] = []; const seen = new Set<string>();
  for (const r of rounds) {
    if (r.current_turn_seat === null || !r.turn_deadline_at) continue;
    const due = Date.parse(r.turn_deadline_at); if (!Number.isFinite(due) || due > now) continue;
    if (seen.has(r.table_id)) continue;
    const seat = seats.find((s) => s.table_id === r.table_id && s.seat_index === r.current_turn_seat);
    if (!seat || seat.is_bot || !seat.user_id || seat.status !== 'playing') continue;
    seen.add(r.table_id); out.push({ tableId: r.table_id, roundId: r.id, userId: seat.user_id });
  }
  return out;
}
