// Private friends rooms: pure rules the server and the tests share.
import { seatNames } from './names';

/** Room codes: 6 characters, no 0 / O / 1 / I (they are mistaken for each other). Must match migration 0019. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
/** Rooms that already existed before migration 0019 keep their old 6-character codes (letters and digits), so joining accepts those too. */
export const isJoinableCode = (v: string): boolean => /^[A-Z0-9]{6}$/.test(v);
export const isNewStyleCode = (v: string): boolean => new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`).test(v);
/** Idle time after which a waiting (or playing) friends room closes and its code stops working. */
export const ROOM_IDLE_MINUTES = 30;

export interface StartPlan { names: string[]; bots: boolean[] }
/**
 * Who sits at the table when the host starts. The people who joined take seats 0.. in order; with "fill with computer players" the empty
 * seats get computer players (real first names, never the same as a person's name). Without it only the joined people play.
 * Throws the message to show when the room cannot start yet.
 */
export function planStart(humans: string[], capacity: number, fillBots: boolean, rnd: () => number = Math.random, maxBots: number = Number.POSITIVE_INFINITY): StartPlan {
  if (fillBots ? humans.length < 1 : humans.length < 2) throw new Error(fillBots ? 'Join the room first.' : 'Wait for at least one friend, or fill empty seats with computer players.');
  if (humans.length > capacity) throw new Error('The room has more players than seats.');
  if (!fillBots) return { names: [...humans], bots: humans.map(() => false) };
  const extra = seatNames(Math.max(0, Math.min(capacity - humans.length, maxBots)), humans, rnd);
  return { names: [...humans, ...extra], bots: [...humans.map(() => false), ...extra.map(() => true)] };
}

/** "Need 500 coins" for a table level the player cannot afford, otherwise null. */
export const coinShortage = (balance: number, level: number): string | null => (balance < level ? `Need ${level.toLocaleString('en-US')} coins` : null);
