import { z } from "zod";
import { getOutsideBetNumbers, type RouletteBetType } from "./roulette-engine";
export const bonusAmountSchema = z.number().int().min(10).max(500).default(100);
export const betInputSchema = z.object({
  betType: z.enum(["straight", "split", "street", "corner", "six_line", "red", "black", "odd", "even", "low", "high", "dozen_1", "dozen_2", "dozen_3", "column_1", "column_2", "column_3"]),
  betLabel: z.string().trim().min(1).max(60), numbers: z.array(z.number().int().min(0).max(36)).max(18), stake: z.number().int().positive().max(5000),
}).refine((bet) => isValidBetGeometry(bet.betType, bet.numbers), "Invalid Roulette bet geometry");
export function isValidBetGeometry(type: RouletteBetType, numbers: number[]): boolean {
  if (!["straight", "split", "street", "corner", "six_line"].includes(type)) return getOutsideBetNumbers(type).length > 0;
  const v = [...numbers].sort((a, b) => a - b);
  const a = v[0], b = v[1];
  if (a === undefined || new Set(v).size !== v.length || v.some(n => !Number.isInteger(n) || n < 0 || n > 36)) return false;
  const equal = (expected: number[]) => v.length === expected.length && v.every((n, i) => n === expected[i]);
  if (type === "straight") return v.length === 1;
  if (type === "split") return v.length === 2 && b !== undefined && ((a === 0 && [1, 2, 3].includes(b)) || (a > 0 && (b === a + 3 || (b === a + 1 && Math.floor((a - 1) / 3) === Math.floor((b - 1) / 3)))));
  if (type === "street") return equal([0, 1, 2]) || equal([0, 2, 3]) || (a > 0 && (a - 1) % 3 === 0 && equal([a, a + 1, a + 2]));
  if (type === "corner") return equal([0, 1, 2, 3]) || (a > 0 && (a - 1) % 3 < 2 && equal([a, a + 1, a + 3, a + 4]));
  return a > 0 && (a - 1) % 3 === 0 && equal([a, a + 1, a + 2, a + 3, a + 4, a + 5]);
}
export function uniformNumberFromUint32(value: number): number | null {
  if (!Number.isInteger(value) || value < 0 || value >= 4294967296) throw new Error("Invalid random sample");
  return value < 4294967289 ? value % 37 : null;
}
