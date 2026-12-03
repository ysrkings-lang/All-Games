/** Welcome credit for every NEW account, given once: the ONE wallet for all four games. credit_signup_bonus() (migration 0032; 0014 had 100) uses the same number. */
export const WELCOME_CREDIT = 100;
/** One shared daily reward for all games, once per UTC day (claim_daily_reward, migration 0032). */
export const DAILY_REWARD = 20;
/** A person who DROPS (gives up a deal by choice) pays this flat amount at every table level instead of the full level (migration 0034). */
export const DROP_COINS = 20;
/** Free top-up once per UTC day: a balance below this is topped up TO this (claim_empty_topup, migration 0032). */
export const TOPUP_TO = 100;
/** How many coins the free top-up adds (60 -> 40, 100 or more -> 0). The database function does the same sum. */
export function topupAmount(balance: number, to: number = TOPUP_TO): number {
  return Number.isFinite(balance) && balance >= 0 && balance < to ? to - balance : 0;
}
/** Coins a new account gets: the welcome credit the first time, nothing after that. */
export function welcomeCreditFor(alreadyGranted: boolean) {
  return alreadyGranted ? 0 : WELCOME_CREDIT;
}
/**
 * The ONLY table levels. Every screen, the server check and matchmaking use this list.
 * Keep it identical to the lists in migration 0027 (rooms_match_coins_check and join_social_table; 0014/0019 had the same list without 25); a unit test compares them.
 */
export const TABLE_LEVELS = [5, 10, 20, 25, 50, 100, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000] as const;
export type TableLevel = (typeof TABLE_LEVELS)[number];
export const MATCH_WAIT_SECONDS = 20;
/** Step for coin-pack quotes only (purchases are disabled); it is not used for table levels. */
export const COIN_STEP = 1_000;
export function validMatchCoins(coins: number): coins is TableLevel {
  return (TABLE_LEVELS as readonly number[]).includes(coins);
}
/** Levels a balance can sit at (balance must cover the level). */
export function affordableLevels(balance: number): TableLevel[] {
  return TABLE_LEVELS.filter((level) => balance >= level);
}
/** Shown to visitors who are not signed in (nothing to afford yet). */
export const PREVIEW_TABLE_LEVEL: TableLevel = 10000;
/** Default table: the highest level the player can afford (the lowest level when they cannot afford any). */
export function defaultTableLevel(balance: number | null): TableLevel {
  if (balance === null) return PREVIEW_TABLE_LEVEL;
  return affordableLevels(balance).at(-1) ?? TABLE_LEVELS[0];
}
export function coinQuote(coins: number) {
  if (!Number.isSafeInteger(coins) || coins < COIN_STEP || coins > 1_000_000 || coins % COIN_STEP !== 0) throw new Error('Choose coins in multiples of 1,000.');
  const basePaise = coins * 4 / 10;
  const discountPercent = coins > 25_000 ? 40 : 0;
  const totalPaise = Math.round(basePaise * (100 - discountPercent) / 100);
  return { coins, basePaise, discountPercent, totalPaise, savedPaise: basePaise - totalPaise };
}
export function matchmakingReady(players: number, capacity: number, elapsedMs: number) {
  return players >= capacity || elapsedMs >= MATCH_WAIT_SECONDS * 1_000;
}
/** A player may sit at a table only when their balance covers the table level. */
export function canAffordTable(balance: number, tableCoins: number) {
  return validMatchCoins(tableCoins) && balance >= tableCoins;
}
/** Platform fee on a Rummy match: this percent of the TOTAL stakes (every real person at the table puts in the table level, the winner's stake included).
 *  Example: 2 players at 5 coins = 10 in the pot, the winner gets 9, the house account gets 1. Must equal fee_pct in migration 0038 (a test checks it). */
export const HOUSE_FEE_PERCENT = 10;
/** The house's take from one match. `pot` is what the losing people really paid; `losers` and `winners` count real people only.
 *  fee = HOUSE_FEE_PERCENT of (pot + the winners' own stakes), never more than the pot, rounded down to a whole coin. */
export function houseFee(pot: number, losers: number, winners: number): number {
  if (!(pot > 0) || !(losers > 0) || !(winners > 0)) return 0;
  return Math.min(pot, Math.floor((pot * (losers + winners) * HOUSE_FEE_PERCENT) / (losers * 100)));
}
/** What a table shows before the match: 2 players at this level, the winner nets this many coins, the house takes this many. */
export function twoPlayerExample(level: number) { const fee = houseFee(level, 1, 1); return { winnerNet: level - fee, winnerGets: 2 * level - fee, fee }; }
/** Winner receives the table level from every losing seat (before the platform fee). */
export function winnerPayout(tableCoins: number, losingSeats: number) {
  return tableCoins * Math.max(0, losingSeats);
}
/** UPI transaction references (UTR) are 12 digits. */
export const validUtr = (ref: string) => /^\d{12}$/.test(ref);
