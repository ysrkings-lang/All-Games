// Pure analytics maths (no database): the dashboard server functions fetch rows and hand them to these functions, so the numbers are unit-tested.
// Virtual coins and rupee payments are computed by SEPARATE functions with separate types and are never added together.
export type Game = 'rummy' | 'teenpatti' | 'aviator' | 'roulette';
export const GAMES: Game[] = ['rummy', 'teenpatti', 'aviator', 'roulette'];
export interface EventLite { user_id: string | null; event: string; game: string | null; meta: Record<string, any> | null; created_at: string }
export interface Range { from: Date; to: Date }
const DAY = 86_400_000;
export const dayKey = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
export function daysIn(r: Range): string[] {
  const out: string[] = []; const end = dayKey(new Date(r.to.getTime() - 1));
  for (let t = Date.UTC(r.from.getUTCFullYear(), r.from.getUTCMonth(), r.from.getUTCDate()); ; t += DAY) { const k = dayKey(new Date(t)); out.push(k); if (k >= end || out.length > 400) break; }
  return out;
}
export type Preset = 'today' | '7d' | '30d' | 'custom';
export const MAX_RANGE_DAYS = 180;
/** today = since 00:00 UTC; 7d / 30d = the last 7 / 30 days including today; custom = whole days from..to (to included), at most 180 days. */
export function resolveRange(preset: Preset, now = new Date(), custom?: { from: string; to: string }): Range {
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (preset === 'today') return { from: new Date(todayStart), to: new Date(todayStart + DAY) };
  if (preset === '7d') return { from: new Date(todayStart - 6 * DAY), to: new Date(todayStart + DAY) };
  if (preset === '30d') return { from: new Date(todayStart - 29 * DAY), to: new Date(todayStart + DAY) };
  const f = Date.parse(`${custom?.from}T00:00:00Z`); const t = Date.parse(`${custom?.to}T00:00:00Z`);
  if (!Number.isFinite(f) || !Number.isFinite(t) || t < f) throw new Error('Choose a valid date range.');
  if ((t - f) / DAY + 1 > MAX_RANGE_DAYS) throw new Error(`Choose at most ${MAX_RANGE_DAYS} days.`);
  return { from: new Date(f), to: new Date(t + DAY) };
}
const ACTIVE = new Set(['session_start', 'login', 'game_start']);
const inRange = (iso: string, r: Range) => { const t = Date.parse(iso); return t >= r.from.getTime() && t < r.to.getTime(); };

export interface Overview {
  days: string[]; dauSeries: number[]; newSeries: number[];
  dau: number; avgDau: number; mau: number; newRegistrations: number; returning: number;
  games: Record<Game, { starts: number; completed: number; abandoned: number; players: number }>;
  avgSessionSeconds: number; sessions: number; completionRate: number | null; abandonedGames: number; errors: number; peakConcurrent: number;
  peakSeries: number[];
}
/** `events` must cover the range AND the 30 days before its end (for MAU). `registrations` are profile created_at values; `peaks` are the daily peaks. */
export function computeOverview(events: EventLite[], registrations: { id: string; created_at: string }[], peaks: { day: string; peak: number }[], r: Range): Overview {
  const days = daysIn(r); const idx = new Map(days.map((d, i) => [d, i]));
  const perDay: Set<string>[] = days.map(() => new Set()); const inR = new Set<string>(); const mauSet = new Set<string>();
  const mauFrom = r.to.getTime() - 30 * DAY;
  const games = Object.fromEntries(GAMES.map((g) => [g, { starts: 0, completed: 0, abandoned: 0, players: 0 }])) as Overview['games'];
  const gamePlayers = Object.fromEntries(GAMES.map((g) => [g, new Set<string>()])) as Record<Game, Set<string>>;
  let sessSeconds = 0; let sessions = 0; let errors = 0;
  for (const e of events) {
    const t = Date.parse(e.created_at);
    if (e.user_id && ACTIVE.has(e.event) && t >= mauFrom && t < r.to.getTime()) mauSet.add(e.user_id);
    if (!inRange(e.created_at, r)) continue;
    if (e.user_id && ACTIVE.has(e.event)) { const i = idx.get(dayKey(e.created_at)); if (i !== undefined) perDay[i]!.add(e.user_id); inR.add(e.user_id); }
    const g = e.game as Game | null;
    if (g && games[g]) {
      if (e.event === 'game_start') { games[g].starts++; if (e.user_id) gamePlayers[g].add(e.user_id); }
      if (e.event === 'game_end') { if (e.meta?.['outcome'] === 'abandoned') games[g].abandoned++; else games[g].completed++; }
    }
    if (e.event === 'session_end') { sessions++; sessSeconds += Number(e.meta?.['seconds'] ?? 0); }
    if (e.event === 'error') errors++;
  }
  for (const g of GAMES) games[g].players = gamePlayers[g].size;
  const regIn = registrations.filter((p) => inRange(p.created_at, r));
  const newSeries = days.map(() => 0); for (const p of regIn) { const i = idx.get(dayKey(p.created_at)); if (i !== undefined) newSeries[i]!++; }
  const regBefore = new Set(registrations.filter((p) => Date.parse(p.created_at) < r.from.getTime()).map((p) => p.id));
  const returning = [...inR].filter((u) => regBefore.has(u)).length;
  const completed = GAMES.reduce((s, g) => s + games[g].completed, 0); const abandoned = GAMES.reduce((s, g) => s + games[g].abandoned, 0);
  const peakByDay = new Map(peaks.map((p) => [p.day, p.peak])); const peakSeries = days.map((d) => peakByDay.get(d) ?? 0);
  const dauSeries = perDay.map((s) => s.size);
  return {
    days, dauSeries, newSeries, dau: dauSeries[dauSeries.length - 1] ?? 0, avgDau: round1(dauSeries.reduce((a, b) => a + b, 0) / Math.max(1, dauSeries.length)),
    mau: mauSet.size, newRegistrations: regIn.length, returning, games,
    avgSessionSeconds: sessions ? Math.round(sessSeconds / sessions) : 0, sessions, completionRate: completed + abandoned ? round1((completed / (completed + abandoned)) * 100) : null,
    abandonedGames: abandoned, errors, peakConcurrent: Math.max(0, ...peakSeries), peakSeries,
  };
}
const round1 = (n: number) => Math.round(n * 10) / 10;

// ---------------- virtual coins (never rupees) ----------------
export interface LedgerLite { amount: number; reason: string | null; reference: string | null; created_at: string }
export interface TpTxLite { type: string; amount: number; created_at: string }
export type Bucket = 'welcome' | 'reward' | 'topup' | 'purchase' | 'admin' | 'game' | 'other';
/** What kind of coin movement a ledger row is, from its reference. */
export function classifyLedger(l: Pick<LedgerLite, 'reason' | 'reference'>): { bucket: Bucket; game?: Game; kind?: 'win' | 'loss' | 'stake' | 'payout' | 'refund' } {
  const ref = l.reference ?? ''; const why = (l.reason ?? '').toLowerCase();
  if (ref.startsWith('signup:') || why.includes('welcome')) return { bucket: 'welcome' };
  if (ref.startsWith('daily:')) return { bucket: 'reward' };
  if (ref.startsWith('topup')) return { bucket: 'topup' };
  if (ref.startsWith('purchase:')) return { bucket: 'purchase' };
  if (ref.startsWith('admin:')) return { bucket: 'admin' };
  if (ref.startsWith('rummy-win:')) return { bucket: 'game', game: 'rummy', kind: 'win' };
  if (ref.startsWith('rummy-loss:')) return { bucket: 'game', game: 'rummy', kind: 'loss' };
  if (ref.startsWith('av-bet:')) return { bucket: 'game', game: 'aviator', kind: 'stake' };
  if (ref.startsWith('av-win:')) return { bucket: 'game', game: 'aviator', kind: 'payout' };
  if (ref.startsWith('av-refund:')) return { bucket: 'game', game: 'aviator', kind: 'refund' };
  if (ref.startsWith('rl-bet:')) return { bucket: 'game', game: 'roulette', kind: 'stake' };
  if (ref.startsWith('rl-win:')) return { bucket: 'game', game: 'roulette', kind: 'payout' };
  return { bucket: 'other' };
}
export interface CoinSummary {
  issued: { welcome: number; reward: number; topup: number; purchase: number; admin: number; total: number };
  games: Record<Game, { won: number; lost: number; net: number }>; days: string[]; issuedSeries: number[];
}
/** Coins issued (positive welcome / reward / top-up / purchase / admin rows) and coins won / lost per game. Only coin numbers. */
export function computeCoins(ledger: LedgerLite[], tp: TpTxLite[], r: Range): CoinSummary {
  const days = daysIn(r); const idx = new Map(days.map((d, i) => [d, i]));
  const issued = { welcome: 0, reward: 0, topup: 0, purchase: 0, admin: 0, total: 0 };
  const games = Object.fromEntries(GAMES.map((g) => [g, { won: 0, lost: 0, net: 0 }])) as CoinSummary['games'];
  const issuedSeries = days.map(() => 0);
  for (const l of ledger) {
    if (!inRange(l.created_at, r)) continue;
    const c = classifyLedger(l);
    if (c.bucket === 'welcome' || c.bucket === 'reward' || c.bucket === 'topup' || c.bucket === 'purchase' || c.bucket === 'admin') {
      if (l.amount > 0) { issued[c.bucket] += l.amount; issued.total += l.amount; const i = idx.get(dayKey(l.created_at)); if (i !== undefined) issuedSeries[i]! += l.amount; }
    } else if (c.bucket === 'game' && c.game) {
      const g = games[c.game];
      if (c.kind === 'win' || c.kind === 'payout') g.won += Math.abs(l.amount);
      else if (c.kind === 'loss' || c.kind === 'stake') g.lost += Math.abs(l.amount);
      else if (c.kind === 'refund') g.lost -= Math.abs(l.amount); // a refunded stake is not a loss
    }
  }
  for (const t of tp) {
    if (!inRange(t.created_at, r)) continue;
    if (t.type === 'table_win') games.teenpatti.won += Math.abs(t.amount); else if (t.type === 'table_bet') games.teenpatti.lost += Math.abs(t.amount);
  }
  for (const g of GAMES) games[g].net = games[g].won - games[g].lost;
  return { issued, games, days, issuedSeries };
}

// ---------------- rupees (never coins) ----------------
export interface PaymentLite { status: string; amount_paise: number; created_at: string }
export interface WithdrawLite { status: string; amount_paise: number; created_at: string }
export interface RupeeSummary {
  deposits: { paidRupees: number; paidCount: number; pendingCount: number; failedCount: number; refundedRupees: number };
  withdrawals: { paidRupees: number; paidCount: number; pendingRupees: number; pendingCount: number; rejectedCount: number };
  days: string[]; paidSeries: number[];
}
export function computeRupees(pay: PaymentLite[], wd: WithdrawLite[], r: Range): RupeeSummary {
  const days = daysIn(r); const idx = new Map(days.map((d, i) => [d, i])); const paidSeries = days.map(() => 0);
  const d = { paidRupees: 0, paidCount: 0, pendingCount: 0, failedCount: 0, refundedRupees: 0 }; const w = { paidRupees: 0, paidCount: 0, pendingRupees: 0, pendingCount: 0, rejectedCount: 0 };
  for (const p of pay) {
    if (!inRange(p.created_at, r)) continue; const rs = p.amount_paise / 100;
    if (p.status === 'paid') { d.paidRupees += rs; d.paidCount++; const i = idx.get(dayKey(p.created_at)); if (i !== undefined) paidSeries[i]! += rs; }
    else if (p.status === 'pending') d.pendingCount++; else if (p.status === 'failed') d.failedCount++; else if (p.status === 'refunded') d.refundedRupees += rs;
  }
  for (const x of wd) {
    if (!inRange(x.created_at, r)) continue; const rs = x.amount_paise / 100;
    if (x.status === 'paid') { w.paidRupees += rs; w.paidCount++; } else if (x.status === 'pending') { w.pendingRupees += rs; w.pendingCount++; } else if (x.status === 'rejected') w.rejectedCount++;
  }
  return { deposits: d, withdrawals: w, days, paidSeries };
}

// ---------------- CSV ----------------
/** A CSV with a header row. Cells that start with = + - @ get a leading quote so a spreadsheet cannot run them as a formula. */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => { let s = v === null ? '' : String(v); if (/^[=+\-@]/.test(s) && typeof v === 'string') s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
export const fmtSeconds = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
