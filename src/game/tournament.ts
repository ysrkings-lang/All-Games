// Tournament rules (pure, no network). The database follows the same rules (migration 0020); unit tests compare the two.
import { SEAT_NAMES, seatNames } from './names';
import { MODES, type Mode } from './match';

export function nextBracketPosition(round:number,slot:number){return {round:round+1,slot:Math.floor(slot/2),seat:slot%2};}
export function tournamentRounds(capacity:4|8){const rounds:number[]=[];for(let count=capacity/2;count>=1;count/=2)rounds.push(count);return rounds;}

/** Tournament sizes an admin can choose, seats per table, game modes, and the largest prize (coins). There is NO entry fee anywhere. */
export const TOURNAMENT_SIZES = [8, 16, 32] as const;
export const TOURNAMENT_SEATS = [2, 4, 6] as const;
export const TOURNAMENT_SPEEDS = [30, 60] as const;
export const MAX_PRIZE_COINS = 100_000;
/** A person who misses this many turns in a row is out (they can come back until then; their turns are played for them meanwhile). */
export const MISSED_TURNS_BEFORE_FORFEIT = 3;

/** How the players of one round sit: as few tables as the seat limit allows, sizes as even as possible (bigger tables first). 8 players, 4 seats: [4, 4]. 7 players, 6 seats: [4, 3]. */
export function tableSizes(players: number, seats: number): number[] {
  if (players < 1 || seats < 2) return [];
  const tables = Math.ceil(players / seats);
  const base = Math.floor(players / tables), extra = players % tables;
  return Array.from({ length: tables }, (_, i) => base + (i < extra ? 1 : 0));
}
/** Every round of a bracket: the winner of each table moves on, until one table is left. 8 players on 2 seats: [[2,2,2,2],[2,2],[2]]. */
export function planRounds(players: number, seats: number): number[][] {
  const rounds: number[][] = [];
  let n = players;
  while (n >= 2) {
    const sizes = tableSizes(n, seats);
    rounds.push(sizes);
    n = sizes.length; // one winner per table
    if (sizes.length === 1) break;
  }
  return rounds;
}

/** At the start time: what to do with the people who registered. */
export type StartPlan = { action: 'start'; computers: number } | { action: 'cancel'; reason: string };
export function startPlan(humans: number, capacity: number, fillWithComputers: boolean): StartPlan {
  if (humans < 1) return { action: 'cancel', reason: 'No players registered' };
  if (humans >= capacity) return { action: 'start', computers: 0 };
  return fillWithComputers ? { action: 'start', computers: capacity - humans } : { action: 'cancel', reason: 'Not enough players' };
}

/** Names for computer players: real first names, the same name never twice (a repeat gets a number: "Ravi 2"). */
export function botNames(count: number, taken: string[] = [], rnd: () => number = Math.random): string[] {
  const names = seatNames(Math.min(count, SEAT_NAMES.length), taken, rnd);
  let round = 2;
  while (names.length < count) {
    for (const base of seatNames(SEAT_NAMES.length, [], rnd)) { if (names.length >= count) break; names.push(`${base} ${round}`); }
    round++;
  }
  return names;
}

export interface TournamentSettings { title: string; mode: number; capacity: number; seats_per_table: number; turn_seconds: number; starts_at: string; registration_closes_at: string | null; prize_coins: number; fill_with_computers: boolean }
/**
 * Checks what an admin typed. Returns the problems (empty = fine). Any unknown field is a problem, so nobody can slip in an "entry fee":
 * a tournament has a prize the admin sets (coins, 0 to 100,000) and nothing is ever charged to enter.
 */
export function settingsProblems(input: Record<string, unknown>, now: number = Date.now()): string[] {
  const problems: string[] = [];
  const allowed = new Set(['id', 'title', 'mode', 'capacity', 'seats_per_table', 'turn_seconds', 'starts_at', 'registration_closes_at', 'prize_coins', 'fill_with_computers']);
  for (const k of Object.keys(input)) if (!allowed.has(k)) problems.push(`Unknown setting "${k}".`);
  const title = typeof input['title'] === 'string' ? input['title'].trim() : '';
  if (title.length < 3 || title.length > 60) problems.push('The name must be 3 to 60 characters.');
  if (!(MODES as readonly number[]).includes(input['mode'] as Mode)) problems.push('Choose a game mode.');
  if (!(TOURNAMENT_SIZES as readonly number[]).includes(input['capacity'] as number)) problems.push('Size must be 8, 16 or 32 players.');
  if (!(TOURNAMENT_SEATS as readonly number[]).includes(input['seats_per_table'] as number)) problems.push('Seats per table must be 2, 4 or 6.');
  if (!(TOURNAMENT_SPEEDS as readonly number[]).includes(input['turn_seconds'] as number)) problems.push('Turn speed must be 30 or 60 seconds.');
  const prize = input['prize_coins'];
  if (typeof prize !== 'number' || !Number.isInteger(prize) || prize < 0 || prize > MAX_PRIZE_COINS) problems.push(`The prize must be a whole number of coins from 0 to ${MAX_PRIZE_COINS.toLocaleString('en-US')}.`);
  const start = typeof input['starts_at'] === 'string' ? Date.parse(input['starts_at']) : NaN;
  if (!Number.isFinite(start)) problems.push('Choose the start time.');
  else if (start <= now) problems.push('The start time must be in the future.');
  const close = input['registration_closes_at'];
  if (close !== null && close !== undefined && close !== '') {
    const c = typeof close === 'string' ? Date.parse(close) : NaN;
    if (!Number.isFinite(c)) problems.push('The registration close time is not valid.');
    else if (Number.isFinite(start) && c > start) problems.push('Registration must close at or before the start time.');
  }
  if (typeof input['fill_with_computers'] !== 'boolean') problems.push('Choose whether computers fill empty seats.');
  return problems;
}
