// Server / worker only. Loads the last 7 / 30 days, runs the five rules and saves NEW flags. It never suspends or bans anybody.
import { ruleChipDumping, ruleFastMoves, ruleLinkedClaims, ruleSharedDevice, ruleWinRate, type ClaimRow, type DeviceRow, type FastMoveRow, type FlagDraft, type GameResultRow, type MatchRow } from './rules';
import { isMissingObject } from '@/features/admin/guard.server';

const PAGE = 1000; const MAX_PAGES = 40;
async function pages(make: (a: number, b: number) => any): Promise<any[]> {
  const rows: any[] = [];
  for (let p = 0; p < MAX_PAGES; p++) {
    const r = await make(p * PAGE, p * PAGE + PAGE - 1);
    if (r.error) { if (isMissingObject(r.error)) return rows; throw new Error(r.error.message); }
    rows.push(...(r.data ?? [])); if ((r.data ?? []).length < PAGE) break;
  }
  return rows;
}
export interface FraudInput { devices: DeviceRow[]; matches: MatchRow[]; results: GameResultRow[]; fast: FastMoveRow[]; claims: ClaimRow[] }
export function runRules(i: FraudInput, now: number): FlagDraft[] {
  return [...ruleSharedDevice(i.devices, now), ...ruleChipDumping(i.matches, now), ...ruleWinRate(i.results, now), ...ruleFastMoves(i.fast, now), ...ruleLinkedClaims(i.devices, i.claims, now)];
}
/** Accounts marked as test users (auth app_metadata.test_user = true). Only the server's admin key can set that marker, so a player cannot use it to dodge the rules.
 *  If the list cannot be read, the scan carries on without exclusions (a flag too many is safer than no scan). */
export async function loadTestUserIds(db: any): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    for (let page = 1; page <= 50; page++) {
      const r = await db.auth.admin.listUsers({ page, perPage: 1000 });
      if (r.error) break;
      const users: { id: string; app_metadata?: { test_user?: unknown } }[] = r.data?.users ?? [];
      for (const u of users) if (u.app_metadata?.test_user === true) out.add(u.id);
      if (users.length < 1000) break;
    }
  } catch { /* fail open, see above */ }
  return out;
}
/** Takes test users out of every rule input, so they neither get flagged nor count towards a flag on a real player (for example "4 accounts on one device"). */
export function excludeTestUsers(i: FraudInput, test: ReadonlySet<string>): FraudInput {
  if (!test.size) return i;
  const keep = (u: string | null | undefined) => !u || !test.has(u);
  return {
    devices: i.devices.filter((d) => keep(d.user_id)),
    matches: i.matches.map((m) => ({ ...m, players: m.players.filter((p) => keep(p.user)) })).filter((m) => m.players.length > 0),
    results: i.results.filter((r) => keep(r.user)),
    fast: i.fast.filter((f) => keep(f.user)),
    claims: i.claims.filter((c) => keep(c.user)),
  };
}
export async function loadFraudInput(db: any, now: number): Promise<FraudInput> {
  const d7 = new Date(now - 7 * 86_400_000).toISOString(); const d30 = new Date(now - 30 * 86_400_000).toISOString(); const d1 = new Date(now - 86_400_000).toISOString();
  const devices = (await pages((a, b) => db.from('login_devices').select('user_id,ip_hash,device_hash,last_seen').gte('last_seen', d7).range(a, b))) as DeviceRow[];
  const st = await pages((a, b) => db.from('game_result_statements').select('room_id,user_id,result,completed_at').gte('completed_at', d30).order('completed_at').range(a, b));
  const rounds = await pages((a, b) => db.from('tp_rounds').select('id,winner_user_id,created_at').eq('status', 'finished').gte('created_at', d30).order('created_at').range(a, b));
  const hands = rounds.length ? await pages((a, b) => db.from('tp_hands').select('round_id,user_id').not('user_id', 'is', null).gte('created_at', d30).range(a, b)) : [];
  const matches: MatchRow[] = []; const results: GameResultRow[] = [];
  const byRoom = new Map<string, { at: string; players: { user: string; won: boolean }[] }>();
  for (const s of st) { const won = s.result === 'Won'; results.push({ user: s.user_id, won }); const m: { at: string; players: { user: string; won: boolean }[] } = byRoom.get(s.room_id) ?? { at: s.completed_at, players: [] }; m.players.push({ user: s.user_id, won }); byRoom.set(s.room_id, m); }
  for (const [id, m] of byRoom) matches.push({ match: id, game: 'rummy', at: m.at, players: m.players });
  const byRound = new Map<string, string[]>(); for (const h of hands) (byRound.get(h.round_id) ?? byRound.set(h.round_id, []).get(h.round_id)!).push(h.user_id);
  for (const r of rounds) {
    const users = byRound.get(r.id) ?? []; if (!users.length) continue;
    for (const u of users) results.push({ user: u, won: u === r.winner_user_id });
    matches.push({ match: r.id, game: 'teenpatti', at: r.created_at, players: users.map((u) => ({ user: u, won: u === r.winner_user_id })) });
  }
  const ev = await pages((a, b) => db.from('app_events').select('user_id,meta,created_at').eq('event', 'fast_move').gte('created_at', d1).range(a, b));
  const fast: FastMoveRow[] = ev.filter((e) => e.user_id).map((e) => ({ user: e.user_id, ms: Number(e.meta?.ms ?? 99999), at: e.created_at }));
  const claims: ClaimRow[] = [];
  for (const like of ['daily:%', 'topup%']) for (const c of await pages((a, b) => db.from('coin_ledger').select('user_id,created_at').like('reference', like).gte('created_at', d7).range(a, b))) claims.push({ user: c.user_id, at: c.created_at });
  return { devices, matches, results, fast, claims };
}
/** One scan. Returns how many NEW flags were saved (the unique dedupe_key makes a repeat scan add nothing). */
export async function runFraudScan(db: any, now = Date.now()): Promise<{ found: number; saved: number }> {
  const testUsers = await loadTestUserIds(db);
  const drafts = runRules(excludeTestUsers(await loadFraudInput(db, now), testUsers), now).filter((d) => !testUsers.has(d.userId ?? '') && !testUsers.has(d.otherUserId ?? ''));
  if (!drafts.length) return { found: 0, saved: 0 };
  const ids = [...new Set(drafts.flatMap((d) => [d.userId, d.otherUserId ?? null]).filter(Boolean))] as string[];
  const ok = new Set<string>(); for (let i = 0; i < ids.length; i += 200) { const p = await db.from('profiles').select('id').in('id', ids.slice(i, i + 200)); for (const r of p.data ?? []) ok.add(r.id); }
  const rows = drafts.map((d) => ({ rule: d.rule, user_id: d.userId && ok.has(d.userId) ? d.userId : null, other_user_id: d.otherUserId && ok.has(d.otherUserId) ? d.otherUserId : null, reason: d.reason.slice(0, 300), evidence: d.evidence, dedupe_key: d.dedupeKey }));
  const r = await db.from('fraud_flags').upsert(rows, { onConflict: 'dedupe_key', ignoreDuplicates: true }).select('id');
  if (r.error) { if (isMissingObject(r.error)) return { found: drafts.length, saved: 0 }; throw new Error(r.error.message); }
  return { found: drafts.length, saved: (r.data ?? []).length };
}
