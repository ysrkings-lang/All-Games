import type { BoardBet } from "@/features/aviator/use-game";

export interface BoardStats {
  total: number;
  completed: number;
  pending: number;
  won: number;
  totalWin: number;
}

/** Counters for the live bets list. A bet is completed once it is cashed out or lost. */
export function boardStats(bets: BoardBet[]): BoardStats {
  let pending = 0;
  let won = 0;
  let cents = 0;
  for (const b of bets) {
    if (b.status === "active") pending += 1;
    if (b.status === "cashed_out") {
      won += 1;
      cents += Math.round((b.payout ?? 0) * 100);
    }
  }
  return { total: bets.length, completed: bets.length - pending, pending, won, totalWin: cents / 100 };
}

/** Stable avatar hue (0-359) for a player name. */
export function avatarHue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}
