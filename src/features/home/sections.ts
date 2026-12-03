// Which home-page sections show. A section whose data source is missing or empty hides itself: never an empty box, never made-up numbers.
export type GameId = 'rummy' | 'teenpatti' | 'aviator' | 'roulette';
export interface LiveTable { id: string; game: 'rummy' | 'teenpatti'; title: string; seatsFree: number; capacity: number; href: '/rummy' | `/teenpatti/table/${string}` }
export interface HomeData {
  online: { total: number; byGame: Partial<Record<GameId, number>> } | null;
  popular: { game: GameId; sessions: number }[] | null;
  liveTables: LiveTable[] | null;
  leaderboard: { name: string; score: number }[] | null;
  featured: GameId | null;
}
export interface HomeSections { online: boolean; popular: boolean; liveTables: boolean; leaderboard: boolean; recent: boolean; dailyReward: boolean }

export const EMPTY_HOME: HomeData = { online: null, popular: null, liveTables: null, leaderboard: null, featured: null };
const has = <T,>(a: T[] | null | undefined): a is T[] => Array.isArray(a) && a.length > 0;

export function visibleSections(home: HomeData | null | undefined, recent: GameId[] | null | undefined, signedIn: boolean, dailyRewardOn = false): HomeSections {
  const h = home ?? EMPTY_HOME;
  return {
    online: !!h.online && h.online.total > 0,
    popular: has(h.popular),
    liveTables: has(h.liveTables),
    leaderboard: has(h.leaderboard),
    recent: signedIn && has(recent),
    dailyReward: signedIn && dailyRewardOn,
  };
}
/** The featured game: the admin's pick when there is one, otherwise Rummy. */
export function featuredGame(home: HomeData | null | undefined): GameId { return home?.featured ?? 'rummy'; }
/** The most recent distinct games, newest first, at most three. */
export function lastThreeGames(events: { game: string | null }[]): GameId[] {
  const ok = new Set(['rummy', 'teenpatti', 'aviator', 'roulette']); const out: GameId[] = [];
  for (const e of events) { if (e.game && ok.has(e.game) && !out.includes(e.game as GameId)) out.push(e.game as GameId); if (out.length === 3) break; }
  return out;
}
/** Count games started in the last 7 days per game, most played first. */
export function popularGames(events: { game: string | null }[]): { game: GameId; sessions: number }[] {
  const n: Partial<Record<GameId, number>> = {};
  for (const e of events) if (e.game && ['rummy', 'teenpatti', 'aviator', 'roulette'].includes(e.game)) n[e.game as GameId] = (n[e.game as GameId] ?? 0) + 1;
  return (Object.entries(n) as [GameId, number][]).map(([game, sessions]) => ({ game, sessions })).sort((a, b) => b.sessions - a.sessions);
}
