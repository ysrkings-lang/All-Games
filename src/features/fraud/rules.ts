// Pure fraud rules. They only FLAG: a flag is a row for an admin to look at, nothing here suspends or bans anybody.
// Each rule takes plain rows (so it is unit-tested with fake cases) and returns drafts with a reason and evidence.
export interface FlagDraft { rule: 1 | 2 | 3 | 4 | 5; userId: string | null; otherUserId?: string | null; reason: string; evidence: Record<string, unknown>; dedupeKey: string }
export const LIMITS = { sharedAccounts: 3, pairMatches: 10, winRate: 0.9, winRateMinGames: 50, fastMs: 300, fastMoves: 10, claimsTotal: 6, windowDays: 7 } as const;
const DAY = 86_400_000;
/** The Monday (UTC) of the week of `now` as 2026-11-30: flags are de-duplicated per week, so a 30-minute scan never repeats a flag. */
export function weekKey(now: number): string { const d = new Date(now); const back = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10); }
const short = (id: string) => id.slice(0, 8);
const within = (iso: string, now: number, days: number) => now - Date.parse(iso) <= days * DAY && Date.parse(iso) <= now + DAY;

// ---- rule 1: more than 3 accounts on one device or one IP in 7 days ----
export interface DeviceRow { user_id: string; ip_hash: string; device_hash: string; last_seen: string }
export function ruleSharedDevice(rows: DeviceRow[], now: number): FlagDraft[] {
  const out: FlagDraft[] = []; const wk = weekKey(now);
  for (const kind of ['device', 'ip'] as const) {
    const groups = new Map<string, Set<string>>();
    for (const r of rows) { if (!within(r.last_seen, now, LIMITS.windowDays)) continue; const k = kind === 'device' ? r.device_hash : r.ip_hash; if (!groups.has(k)) groups.set(k, new Set()); groups.get(k)!.add(r.user_id); }
    for (const [hash, users] of groups) {
      if (users.size <= LIMITS.sharedAccounts) continue;
      for (const u of users) out.push({ rule: 1, userId: u, reason: `${users.size} accounts used the same ${kind} in 7 days`, evidence: { kind, accounts: users.size, hash: short(hash), others: [...users].filter((x) => x !== u).slice(0, 8).map(short) }, dedupeKey: `r1:${kind}:${hash}:${u}:${wk}` });
    }
  }
  return out;
}

// ---- rule 2: chip dumping (the same two players meet more than 10 times in 7 days and one ALWAYS loses to the other) ----
export interface MatchRow { match: string; game: 'rummy' | 'teenpatti'; at: string; players: { user: string; won: boolean }[] }
export function ruleChipDumping(matches: MatchRow[], now: number): FlagDraft[] {
  const pair = new Map<string, { a: string; b: string; together: number; aBeatsB: number; bBeatsA: number; games: Set<string> }>();
  for (const m of matches) {
    if (!within(m.at, now, LIMITS.windowDays)) continue;
    const ps = m.players; if (ps.length < 2) continue;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const [x, y] = ps[i]!.user < ps[j]!.user ? [ps[i]!, ps[j]!] : [ps[j]!, ps[i]!]; if (x.user === y.user) continue;
      const k = `${x.user}|${y.user}`; const p = pair.get(k) ?? { a: x.user, b: y.user, together: 0, aBeatsB: 0, bBeatsA: 0, games: new Set() };
      p.together++; p.games.add(m.game); if (x.won && !y.won) p.aBeatsB++; if (y.won && !x.won) p.bBeatsA++; pair.set(k, p);
    }
  }
  const wk = weekKey(now); const out: FlagDraft[] = [];
  for (const p of pair.values()) {
    if (p.together <= LIMITS.pairMatches) continue;
    const winner = p.aBeatsB === p.together ? p.a : p.bBeatsA === p.together ? p.b : null; if (!winner) continue; // one must win EVERY meeting
    const loser = winner === p.a ? p.b : p.a;
    out.push({ rule: 2, userId: winner, otherUserId: loser, reason: `Met ${p.together} times in 7 days and ${short(loser)} lost every time (chip dumping?)`, evidence: { meetings: p.together, games: [...p.games], loser: short(loser) }, dedupeKey: `r2:${p.a}:${p.b}:${wk}` });
  }
  return out;
}

// ---- rule 3: win rate above 90% over 50 or more games ----
export interface GameResultRow { user: string; won: boolean }
export function ruleWinRate(results: GameResultRow[], now: number): FlagDraft[] {
  const t = new Map<string, { games: number; wins: number }>();
  for (const r of results) { const x = t.get(r.user) ?? { games: 0, wins: 0 }; x.games++; if (r.won) x.wins++; t.set(r.user, x); }
  const wk = weekKey(now); const out: FlagDraft[] = [];
  for (const [user, x] of t) if (x.games >= LIMITS.winRateMinGames && x.wins / x.games > LIMITS.winRate) {
    const pct = Math.round((x.wins / x.games) * 1000) / 10;
    out.push({ rule: 3, userId: user, reason: `Won ${x.wins} of ${x.games} games (${pct}%)`, evidence: { games: x.games, wins: x.wins, winRatePercent: pct }, dedupeKey: `r3:${user}:${wk}` });
  }
  return out;
}

// ---- rule 4: inhuman action speed (moves under 300 ms, repeatedly) ----
export interface FastMoveRow { user: string; ms: number; at: string }
export function ruleFastMoves(rows: FastMoveRow[], now: number): FlagDraft[] {
  const t = new Map<string, number[]>();
  for (const r of rows) { if (!within(r.at, now, 1) || !(r.ms < LIMITS.fastMs)) continue; (t.get(r.user) ?? t.set(r.user, []).get(r.user)!).push(r.ms); }
  const wk = weekKey(now); const out: FlagDraft[] = [];
  for (const [user, ms] of t) if (ms.length >= LIMITS.fastMoves) out.push({ rule: 4, userId: user, reason: `${ms.length} moves faster than ${LIMITS.fastMs} ms in 24 hours`, evidence: { moves: ms.length, fastestMs: Math.min(...ms), averageMs: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) }, dedupeKey: `r4:${user}:${wk}` });
  return out;
}

// ---- rule 5: many daily-reward / top-up claims across linked accounts ----
export interface ClaimRow { user: string; at: string }
/** Accounts that share a device or an IP are "linked" (one group each). A group with 2+ accounts and 6+ claims in 7 days is flagged. */
export function ruleLinkedClaims(devices: DeviceRow[], claims: ClaimRow[], now: number): FlagDraft[] {
  const parent = new Map<string, string>(); const find = (x: string): string => { let r = x; while ((parent.get(r) ?? r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  const union = (a: string, b: string) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const by = new Map<string, string>();
  for (const d of devices) {
    if (!within(d.last_seen, now, LIMITS.windowDays)) continue; parent.set(d.user_id, parent.get(d.user_id) ?? d.user_id);
    for (const key of [`d:${d.device_hash}`, `i:${d.ip_hash}`]) { const first = by.get(key); if (first) union(first, d.user_id); else by.set(key, d.user_id); }
  }
  const groups = new Map<string, Set<string>>(); for (const u of parent.keys()) { const r = find(u); (groups.get(r) ?? groups.set(r, new Set()).get(r)!).add(u); }
  const mine = claims.filter((c) => within(c.at, now, LIMITS.windowDays)); const wk = weekKey(now); const out: FlagDraft[] = [];
  for (const members of groups.values()) {
    if (members.size < 2) continue;
    const per = new Map<string, number>(); for (const c of mine) if (members.has(c.user)) per.set(c.user, (per.get(c.user) ?? 0) + 1);
    const total = [...per.values()].reduce((a, b) => a + b, 0);
    if (per.size < 2 || total < LIMITS.claimsTotal) continue;
    const ids = [...members].sort();
    out.push({ rule: 5, userId: ids[0]!, otherUserId: ids[1] ?? null, reason: `${total} reward / top-up claims by ${per.size} linked accounts in 7 days`, evidence: { accounts: members.size, claimingAccounts: per.size, claims: total, members: ids.slice(0, 10).map(short) }, dedupeKey: `r5:${ids.map(short).join('+')}:${wk}` });
  }
  return out;
}
export const RULE_NAMES: Record<number, string> = { 1: 'Shared device / IP', 2: 'Chip dumping', 3: 'Very high win rate', 4: 'Inhuman speed', 5: 'Linked reward claims' };
