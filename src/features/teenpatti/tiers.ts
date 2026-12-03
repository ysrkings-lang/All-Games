// The six public Teen Patti tables (the one-wallet economy: a new player has 100 coins). Same numbers as migration 0033.
//   entry  = the balance needed to sit
//   boot   = entry / 10 (ten boots of room)
//   chaal limit = 32 x boot, pot limit = 256 x boot
export const TP_TIERS = [
  { name: 'Beginner', entry: 100 },
  { name: 'Regular', entry: 500 },
  { name: 'Silver', entry: 1_000 },
  { name: 'Gold', entry: 2_500 },
  { name: 'Diamond', entry: 5_000 },
  { name: 'VIP', entry: 10_000 },
] as const;
export const TIER_NAMES: string[] = TP_TIERS.map((t) => t.name);
/** The seven old public tables: they keep running while somebody is seated and are hidden from the lobby. */
export const LEGACY_TABLE_NAMES = ['Royal Emerald Lounge', 'Maharaja Gold Classic', 'Crown Joker Salon', 'Muflis Velvet Room', 'Triple Nine Imperial', 'AK47 High Stakes', '6 Patti Grand Table'] as const;

export const BOOT_DIVISOR = 10;
export const CHAAL_X = 32;
export const POT_X = 256;
export function tierNumbers(entry: number) {
  const boot = entry / BOOT_DIVISOR;
  return { entry, boot, chaalLimit: boot * CHAAL_X, potLimit: boot * POT_X };
}
/** The sit rule: the balance must cover the table's entry (balance >= entry). */
export function canSit(balance: number, entry: number): boolean {
  return Number.isFinite(balance) && Number.isFinite(entry) && entry > 0 && balance >= entry;
}
