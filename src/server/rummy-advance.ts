// Moves Rummy tables forward when a turn deadline has passed (or a computer is due to move). Same rule as roomData: advanceTimedTurn, then commit
// with the room's version; a version conflict means somebody else moved first, so we skip. Game logic is NOT repeated here.
import { advanceTimedTurn } from '@/game/actions';
import { rummyDisconnectEvents, type DisconnectEvent } from '@/game/liveness';
import { matchOver, type Match } from '@/game/match';

export interface RummyDeps {
  /** Rooms in status 'playing' with their CURRENT version. Must be read BEFORE the game state (a newer state with an older version just conflicts). */
  listPlaying(): Promise<{ id: string; version: number }[]>;
  loadMatch(roomId: string): Promise<Match | null>;
  /** commit_rummy_state: true only when the version still matched. */
  commit(roomId: string, expectedVersion: number, match: Match, status: 'playing' | 'finished'): Promise<boolean>;
  /** After a match ends: tournament bracket, coin settlement. */
  finished(roomId: string, match: Match): Promise<void>;
  /** Seat ids ("p0"...) of the people at this table with no heartbeat for 10 s. Optional: without it nobody counts as offline. */
  offline?(roomId: string): Promise<ReadonlySet<string>>;
  /** Seat ids silent for 30 s or more (the 30-second auto-drop). Asked on every pass for a table where a PERSON is on turn. Optional. */
  offlineLong?(roomId: string): Promise<ReadonlySet<string>>;
  /** Write what the advance did about offline people (grace given, auto-drop) to the disconnect log. */
  record?(roomId: string, events: DisconnectEvent[]): Promise<void>;
  now(): number;
}
/** Returns how many tables were advanced. One broken table never stops the others. */
export async function advanceRummyRooms(d: RummyDeps, log: (line: string) => void = () => undefined): Promise<number> {
  const rooms = await d.listPlaying();
  let advanced = 0;
  for (const room of rooms) {
    try {
      const match = await d.loadMatch(room.id);
      if (!match) continue;
      // 30-second auto-drop: somebody on turn who has been silent for 30 s is dropped now (even before their turn timer ends).
      let offlineLong: ReadonlySet<string> | undefined;
      if (d.offlineLong && match.table.phase !== 'over' && match.table.phase !== 'show' && !match.table.players[match.table.turn]?.bot) {
        const long = await d.offlineLong(room.id).catch(() => new Set<string>());
        if (long.size) offlineLong = long;
      }
      let next = advanceTimedTurn(match, d.now(), offlineLong ? { offlineLong } : {});
      if (next === match) continue; // nothing is due
      // Disconnect protection: when a PERSON's turn ran out, look at who is offline (one query, only then) and decide again.
      if (d.offline && !match.table.players[match.table.turn]?.bot) {
        const offline = await d.offline(room.id).catch(() => new Set<string>());
        if (offline.size) next = advanceTimedTurn(match, d.now(), offlineLong ? { offline, offlineLong } : { offline });
      }
      const over = matchOver(next);
      if (!(await d.commit(room.id, room.version, next, over ? 'finished' : 'playing'))) continue; // somebody else moved first
      advanced++;
      if (d.record) { const ev = rummyDisconnectEvents(match, next); if (ev.length) await d.record(room.id, ev).catch(() => undefined); }
      if (over) await d.finished(room.id, next);
    } catch (e) {
      log(`[worker] rummy room failed: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`);
    }
  }
  return advanced;
}
