/** The player level shown on the avatar at the table: it grows by 1 for every 5 games played, from level 1, up to 99. Only a display: it gives no coins and no advantage. */
export const GAMES_PER_LEVEL = 5;
export const MAX_LEVEL = 99;
export function levelFor(gamesPlayed: number): number {
  const n = Number.isFinite(gamesPlayed) ? Math.max(0, Math.floor(gamesPlayed)) : 0;
  return Math.min(MAX_LEVEL, 1 + Math.floor(n / GAMES_PER_LEVEL));
}
