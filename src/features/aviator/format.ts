export const CURRENCIES = ["USD", "EUR", "GBP", "INR"] as const;
export type Currency = (typeof CURRENCIES)[number];

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);
}

/** Aviator stakes are whole coins of the one JSK wallet (the same coins as every other game): shown as "coins", never as rupees or dollars. */
export function money(amount: number, _currency: string): string {
  return `${new Intl.NumberFormat("en", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount)} coins`;
}

export function plain(amount: number): string {
  return new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    amount,
  );
}

export function mult(m: number): string {
  return `${m.toFixed(2)}x`;
}

export function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string") return e.message;
  return "Something went wrong. Please try again.";
}
