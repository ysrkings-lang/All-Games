// Server-only: the tournament scheduler. There is no cron job: every time a tournament page (or a tournament table) is loaded, `tournamentTick()` runs.
// It is cheap when nothing is due (two small queries) and does the real work only when something is due:
//   1. a tournament whose start time has passed is started (fill with computers or cancel, shuffle, build round 1, seat the people);
//   2. every unfinished table of a running tournament is moved forward: its game is created, a table with no person left is played to the end
//      by the computers, a table with people gets its timed turns (missed turns are played for them, then they are out);
//   3. a finished table's winner is recorded, which advances the bracket and, after the final, pays the prize once (all inside the database).
// Everything is safe to run twice at the same time: the database functions are idempotent and game commits check the version.
import type { SupabaseClient } from '@supabase/supabase-js';
import { advanceTimedTurn } from '@/game/actions';
import { RESULT_SECONDS, createMatch, matchOver, matchWinners, type Match, type Mode } from '@/game/match';
import { botNames, MISSED_TURNS_BEFORE_FORFEIT } from '@/game/tournament';
import { simulateToEnd } from '@/game/tournament-sim';
import type { Json } from '@/integrations/supabase/types';

type Db = SupabaseClient;
const db = async (): Promise<Db> => (await import('@/integrations/supabase/client.server')).supabaseAdmin as unknown as Db;

interface TableRow { tournament_id: string; round: number; slot: number; room_id: string; entries: string[] }
interface TournamentRow { id: string; mode: number; turn_seconds: number }

let running: Promise<void> | null = null;
let lastRun = 0;
/** Runs the scheduler (one run at a time per server process, at most about once a second). Never throws. */
export async function tournamentTick(): Promise<void> {
  if (running) return running;
  if (Date.now() - lastRun < 1000) return;
  running = run().catch(() => undefined).finally(() => { running = null; lastRun = Date.now(); });
  return running;
}

async function run(): Promise<void> {
  const c = await db();
  // 1. Start tournaments whose time has come.
  const due = await c.from('social_tournaments').select('id,capacity').eq('v2', true).eq('status', 'registration').lte('starts_at', new Date().toISOString());
  if (due.error) return; // migration 0020 is not applied yet: nothing to do
  for (const t of due.data ?? []) {
    const registered = await c.from('tournament_entries').select('id', { count: 'exact', head: true }).eq('tournament_id', t.id);
    await c.rpc('tournament_start', { tid: t.id, bot_names: botNames(Math.max(0, (t.capacity as number) - (registered.count ?? 0))) });
  }
  // 2. Move every unfinished table of a running tournament forward.
  const running_ = await c.from('social_tournaments').select('id,mode,turn_seconds').eq('v2', true).eq('status', 'playing');
  const tournaments = (running_.data ?? []) as TournamentRow[];
  if (!tournaments.length) return;
  const tables = await c.from('tournament_matches').select('tournament_id,round,slot,room_id,entries').in('tournament_id', tournaments.map((t) => t.id)).is('winner_entry', null).not('entries', 'is', null).limit(300);
  for (const tm of (tables.data ?? []) as TableRow[]) {
    const t = tournaments.find((x) => x.id === tm.tournament_id);
    if (t) await moveTable(c, tm, t);
  }
}

const isGone = (m: Match, id: string, left?: boolean) => left === true || (m.left ?? []).includes(id);

async function moveTable(c: Db, tm: TableRow, t: TournamentRow): Promise<void> {
  const [game, room] = await Promise.all([c.from('game_state').select('state').eq('room_id', tm.room_id).maybeSingle(), c.from('rooms').select('version,status').eq('id', tm.room_id).single()]);
  if (room.error || !room.data || room.data.status === 'finished' && !game.data) return;
  let version = room.data.version as number;
  let match = (game.data?.state ?? null) as Match | null;
  if (!match) {
    const created = await createTableMatch(c, tm, t);
    if (!created) return;
    const commit = await c.rpc('commit_rummy_state', { rid: tm.room_id, expected: version, payload: JSON.parse(JSON.stringify(created)) as Json, room_status: 'playing' });
    if (commit.error || !commit.data) return;
    match = created; version += 1;
  }
  if (!matchOver(match)) {
    const botsOnly = match.table.players.every((p) => p.bot || isGone(match!, p.id, p.left));
    const next = botsOnly ? simulateToEnd(match) : advanceTimedTurn(match, Date.now());
    if (next !== match) {
      const commit = await c.rpc('commit_rummy_state', { rid: tm.room_id, expected: version, payload: JSON.parse(JSON.stringify(next)) as Json, room_status: matchOver(next) ? 'finished' : 'playing' });
      if (commit.error || !commit.data) return;
      match = next;
    }
  }
  if (matchOver(match)) await recordWinner(c, tm, match);
}

/** The table's game: the people who were seated (by their table alias) and computers for the other places, seat order = bracket order. */
async function createTableMatch(c: Db, tm: TableRow, t: TournamentRow): Promise<Match | null> {
  const found = await c.from('tournament_entries').select('id,user_id,alias,bot_name').in('id', tm.entries);
  if (found.error || !found.data?.length) return null;
  const byId = new Map(found.data.map((e: { id: string; user_id: string | null; alias: string; bot_name: string | null }) => [e.id, e]));
  const entries = tm.entries.map((id) => byId.get(id));
  if (entries.some((e) => !e)) return null;
  const m = createMatch(entries.map((e) => e!.alias), t.mode as Mode, t.turn_seconds as 30 | 60, RESULT_SECONDS);
  m.table.players = m.table.players.map((p, i) => ({ ...p, bot: entries[i]!.user_id === null }));
  return { ...m, autoForfeit: MISSED_TURNS_BEFORE_FORFEIT, missed: {} };
}

/** The winner's bracket place -> the database advances the bracket (and pays the prize after the final). */
async function recordWinner(c: Db, tm: TableRow, match: Match): Promise<void> {
  const ids = matchWinners(match);
  let seat = ids.length ? match.table.players.findIndex((p) => p.id === ids[0]) : -1;
  if (seat < 0) seat = match.table.players.findIndex((p) => !isGone(match, p.id, p.left)); // nobody clearly won (a tie): the first player still in
  if (seat < 0) seat = 0;
  const winner = tm.entries[seat];
  if (winner) await c.rpc('tournament_record_winner', { tid: tm.tournament_id, rnd: tm.round, slot_no: tm.slot, winner });
}

/** Called when any table finishes (a person's last move, a leave): if it is a tournament table, advance the bracket at once. */
export async function tournamentOnMatchFinished(roomId: string): Promise<void> {
  try {
    const c = await db();
    const row = await c.from('tournament_matches').select('tournament_id,round,slot,room_id,entries,winner_entry').eq('room_id', roomId).maybeSingle();
    if (row.error || !row.data || !row.data.entries || row.data.winner_entry) return;
    const game = await c.from('game_state').select('state').eq('room_id', roomId).maybeSingle();
    const match = game.data?.state as Match | undefined;
    if (match && matchOver(match)) await recordWinner(c, row.data as TableRow, match);
  } catch { /* the next scheduler run finishes the job */ }
}
