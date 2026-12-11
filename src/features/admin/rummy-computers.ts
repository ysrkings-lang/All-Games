/** Admin > Wallet: one row per computer player, added up from the separate AI ledger (rummy_ai_settlements). Display only: the amounts are exactly the settled ones. */
export interface AiLedgerRow { ai_name: string; result: string; amount: number }
export interface ComputerRow { name: string; matches: number; wins: number; losses: number; won: number; lost: number; net: number }

export function aggregateComputers(rows: AiLedgerRow[]): ComputerRow[] {
  const by = new Map<string, ComputerRow>();
  for (const r of rows) {
    const c = by.get(r.ai_name) ?? { name: r.ai_name, matches: 0, wins: 0, losses: 0, won: 0, lost: 0, net: 0 };
    c.matches++;
    if (r.result === 'WIN') c.wins++; else c.losses++;
    const amount = Number(r.amount) || 0;
    if (amount > 0) c.won += amount; else c.lost += -amount;
    c.net += amount;
    by.set(r.ai_name, c);
  }
  return [...by.values()].sort((a, b) => b.matches - a.matches || a.name.localeCompare(b.name));
}
