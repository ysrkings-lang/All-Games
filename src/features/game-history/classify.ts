// "My results in every game": gains and losses per game, worked out from the player's own coin ledger (every game moves coins through it).
// Pure (no database), so it is unit-tested. One result = one Rummy match, one Aviator bet, one Roulette spin or one Teen Patti round, with its NET coins.
export type GameId = 'rummy' | 'teenpatti' | 'aviator' | 'roulette';
export const GAME_IDS: readonly GameId[] = ['rummy', 'teenpatti', 'aviator', 'roulette'];
export const GAME_LABEL: Record<GameId, string> = { rummy: 'Rummy', teenpatti: 'Teen Patti', aviator: 'Aviator', roulette: 'Roulette' };

export interface LedgerRow { amount: number; reason: string; reference: string | null; created_at: string }
export interface GameResult { game: GameId; key: string; net: number; at: string; outcome: 'won' | 'lost' | 'even' | 'in_play' }
export interface GameSummary { game: GameId; played: number; won: number; lost: number; even: number; gained: number; lostCoins: number; net: number; inPlay: number }
export interface GameHistory { summaries: Record<GameId, GameSummary>; recent: GameResult[]; total: { gained: number; lostCoins: number; net: number; played: number } }

const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const RULES: [GameId, RegExp][] = [
  ['rummy', new RegExp(`^rummy-(?:win|loss):${UUID}:`)],        // rummy-win:<room>:<player> / rummy-loss:<room>:<player>
  ['aviator', new RegExp(`^av-(?:bet|win|refund):${UUID}$`)],   // av-bet:<bet> / av-win:<bet> / av-refund:<bet>
  ['roulette', new RegExp(`^rl-[a-z]+:${UUID}`)],               // rl-bet:<round> / rl-win:<round>
  ['teenpatti', new RegExp(`^tp:[a-z_]+:${UUID}`)],             // tp:bet:<round>:... / tp:win:<round>:<player>
];
/** Which game and which match / bet / spin / round a ledger line belongs to. Welcome credit, daily reward, top-ups, purchases and admin changes are not game results: null. */
export function classify(reference: string | null | undefined): { game: GameId; key: string } | null {
  if (!reference) return null;
  for (const [game, re] of RULES) { const m = re.exec(reference); if (m) return { game, key: m[1]! }; }
  return null;
}

/** A result whose last coin movement is this recent and which is still a loss may not be finished (a bet is taken before the win is paid): it is shown as "in play", not counted as lost. */
export const IN_PLAY_MS = 5 * 60_000;
const SETTLES_LATER: ReadonlySet<GameId> = new Set(['teenpatti', 'aviator', 'roulette']); // Rummy coins are written only when the match is over

/** One result per game + match, newest first. */
export function resultsOf(rows: readonly LedgerRow[], now: number = Date.now()): GameResult[] {
  const by = new Map<string, { game: GameId; key: string; net: number; at: number }>();
  for (const r of rows) {
    const c = classify(r.reference); if (!c) continue;
    const id = `${c.game}:${c.key}`; const t = Date.parse(r.created_at);
    const x = by.get(id) ?? { game: c.game, key: c.key, net: 0, at: 0 };
    x.net += r.amount; x.at = Math.max(x.at, Number.isFinite(t) ? t : 0); by.set(id, x);
  }
  return [...by.values()].map((x): GameResult => {
    const fresh = now - x.at < IN_PLAY_MS;
    const outcome = x.net > 0 ? 'won' : x.net < 0 ? (SETTLES_LATER.has(x.game) && fresh ? 'in_play' : 'lost') : 'even';
    return { game: x.game, key: x.key, net: x.net, at: new Date(x.at).toISOString(), outcome };
  }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function summarize(results: readonly GameResult[]): GameHistory {
  const summaries = Object.fromEntries(GAME_IDS.map((g) => [g, { game: g, played: 0, won: 0, lost: 0, even: 0, gained: 0, lostCoins: 0, net: 0, inPlay: 0 } satisfies GameSummary])) as Record<GameId, GameSummary>;
  for (const r of results) {
    const s = summaries[r.game];
    if (r.outcome === 'in_play') { s.inPlay++; continue; }               // not finished: not counted yet
    s.played++;
    if (r.outcome === 'won') { s.won++; s.gained += r.net; } else if (r.outcome === 'lost') { s.lost++; s.lostCoins += -r.net; } else s.even++;
    s.net = s.gained - s.lostCoins;
  }
  const all = Object.values(summaries);
  const gained = all.reduce((n, s) => n + s.gained, 0); const lostCoins = all.reduce((n, s) => n + s.lostCoins, 0);
  return { summaries, recent: [...results], total: { gained, lostCoins, net: gained - lostCoins, played: all.reduce((n, s) => n + s.played, 0) } };
}
export const buildGameHistory = (rows: readonly LedgerRow[], now: number = Date.now(), recentCount = 40): GameHistory => {
  const h = summarize(resultsOf(rows, now)); return { ...h, recent: h.recent.slice(0, recentCount) };
};
