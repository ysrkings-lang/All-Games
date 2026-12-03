// Disconnect protection: the numbers and the pure rules (no database, no network), so they are unit-tested.
// A browser pings every HEARTBEAT_MS while the player is in a game. "Offline" = no ping for OFFLINE_MS.
import type { Match } from './match';

export const HEARTBEAT_MS = 5_000;
export const OFFLINE_MS = 10_000;
/** Rummy: an offline person on their turn gets this much extra time, ONCE per match, then is dropped (not auto-played). */
export const RUMMY_GRACE_MS = 45_000;
/** Teen Patti: an offline person gets this much extra time, ONCE per round, then is packed (never auto-bet). */
export const TP_GRACE_MS = 30_000;
/** Aviator: a live bet whose owner has been offline this long is cashed out at the current multiplier. */
export const AVIATOR_OFFLINE_MS = OFFLINE_MS;
/** The pre-filled auto cash-out in the Aviator bet panel (the player can clear it). */
export const AVIATOR_DEFAULT_AUTO_CASHOUT = 1.5;

export type HeartbeatGame = 'rummy' | 'teenpatti' | 'aviator';
export type DisconnectKind = 'grace' | 'auto_drop' | 'auto_pack' | 'auto_cashout';

/** Offline = the player HAS pinged before and the last ping is older than OFFLINE_MS.
 *  A player with no ping at all (never seen by the heartbeat, for example a seat set up by a script) is NOT offline: the old behaviour applies. */
export function isOffline(lastHeartbeat: string | number | null | undefined, now: number): boolean {
  if (lastHeartbeat === null || lastHeartbeat === undefined) return false;
  const t = typeof lastHeartbeat === 'number' ? lastHeartbeat : Date.parse(lastHeartbeat);
  if (!Number.isFinite(t)) return false;
  return now - t > OFFLINE_MS;
}

/** Rummy seat ids ("p0", "p1"...) of the people who are offline. `seats` pairs a seat number with that person's last ping (null = never pinged). */
export function offlineSeatIds(seats: { seat: number; last_heartbeat: string | null }[], now: number): Set<string> {
  return new Set(seats.filter((s) => isOffline(s.last_heartbeat, now)).map((s) => `p${s.seat}`));
}

export interface DisconnectEvent { playerId: string; kind: Extract<DisconnectKind, 'grace' | 'auto_drop'> }
/** What a timed advance did about an offline person: used for the disconnect log. */
export function rummyDisconnectEvents(before: Match, after: Match): DisconnectEvent[] {
  const out: DisconnectEvent[] = [];
  const had = new Set(before.grace ?? []);
  for (const id of after.grace ?? []) if (!had.has(id)) out.push({ playerId: id, kind: 'grace' });
  for (const p of after.table.players) {
    const was = before.table.players.find((x) => x.id === p.id);
    // advanceTimedTurn is the only thing that drops somebody by itself, so a person who is newly dropped (not left) was dropped for being offline
    if (p.dropped && !p.left && was && !was.dropped && !(after.left ?? []).includes(p.id)) out.push({ playerId: p.id, kind: 'auto_drop' });
  }
  return out;
}

/** Teen Patti: what to do when a seated person's turn timer has run out. `offline` = no ping for 10 s, `graceUsed` = they already had their +30 s this round. */
export function tpTimeoutDecision(offline: boolean, graceUsed: boolean): 'pack' | 'grace' {
  return offline && !graceUsed ? 'grace' : 'pack';
}
