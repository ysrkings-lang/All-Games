export const EUROPEAN_WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export const RED_NUMBERS = new Set<number>([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export const BLACK_NUMBERS = new Set<number>([
  2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35,
]);

export type RouletteColor = "green" | "red" | "black";

export type RouletteBetType =
  | "straight"
  | "split"
  | "street"
  | "corner"
  | "six_line"
  | "red"
  | "black"
  | "odd"
  | "even"
  | "low"
  | "high"
  | "dozen_1"
  | "dozen_2"
  | "dozen_3"
  | "column_1"
  | "column_2"
  | "column_3";

export interface RouletteBetInput {
  betType: RouletteBetType;
  betLabel: string;
  numbers: number[];
  stake: number;
}

export const PAYOUT_MULTIPLIERS: Record<RouletteBetType, number> = {
  straight: 35,
  split: 17,
  street: 11,
  corner: 8,
  six_line: 5,
  dozen_1: 2,
  dozen_2: 2,
  dozen_3: 2,
  column_1: 2,
  column_2: 2,
  column_3: 2,
  red: 1,
  black: 1,
  odd: 1,
  even: 1,
  low: 1,
  high: 1,
};

export function getNumberColor(num: number): RouletteColor {
  if (num === 0) return "green";
  return RED_NUMBERS.has(num) ? "red" : "black";
}

export function getOutsideBetNumbers(betType: RouletteBetType): number[] {
  switch (betType) {
    case "red":
      return Array.from(RED_NUMBERS).sort((a, b) => a - b);
    case "black":
      return Array.from(BLACK_NUMBERS).sort((a, b) => a - b);
    case "odd":
      return Array.from({ length: 36 }, (_, i) => i + 1).filter((n) => n % 2 === 1);
    case "even":
      return Array.from({ length: 36 }, (_, i) => i + 1).filter((n) => n % 2 === 0);
    case "low":
      return Array.from({ length: 18 }, (_, i) => i + 1);
    case "high":
      return Array.from({ length: 18 }, (_, i) => i + 19);
    case "dozen_1":
      return Array.from({ length: 12 }, (_, i) => i + 1);
    case "dozen_2":
      return Array.from({ length: 12 }, (_, i) => i + 13);
    case "dozen_3":
      return Array.from({ length: 12 }, (_, i) => i + 25);
    case "column_1":
      return Array.from({ length: 12 }, (_, i) => i * 3 + 1);
    case "column_2":
      return Array.from({ length: 12 }, (_, i) => i * 3 + 2);
    case "column_3":
      return Array.from({ length: 12 }, (_, i) => i * 3 + 3);
    default:
      return [];
  }
}

export function evaluateBet(
  bet: RouletteBetInput,
  winningNumber: number,
): { won: boolean; payout: number; profit: number; multiplier: number } {
  if (winningNumber < 0 || winningNumber > 36 || !Number.isInteger(winningNumber)) {
    throw new Error("Invalid winning number");
  }
  if (bet.stake <= 0 || !Number.isInteger(bet.stake)) {
    throw new Error("Invalid stake");
  }
  const multiplier = PAYOUT_MULTIPLIERS[bet.betType];
  let won = false;

  if (
    bet.betType === "straight" ||
    bet.betType === "split" ||
    bet.betType === "street" ||
    bet.betType === "corner" ||
    bet.betType === "six_line"
  ) {
    won = bet.numbers.includes(winningNumber);
  } else {
    // Zero is NEVER red, black, odd, even, low, high, dozen, or column
    if (winningNumber !== 0) {
      const covered = getOutsideBetNumbers(bet.betType);
      won = covered.includes(winningNumber);
    }
  }

  const profit = won ? bet.stake * multiplier : 0;
  const payout = won ? bet.stake + profit : 0;
  return { won, payout, profit, multiplier };
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function deriveWinningNumberFromSeeds(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  version = 2,
): Promise<number> {
  let counter = 0;
  while (true) {
    const suffix = counter === 0 ? "" : `:${counter}`;
    const digest = await sha256Hex(`${serverSeed}:${clientSeed}:${nonce}${suffix}`);
    const value = parseInt(digest.slice(0, 8), 16);
    if (version === 1 || value < 4294967289) return value % 37;
    counter += 1;
  }
}
