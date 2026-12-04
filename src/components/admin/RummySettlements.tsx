import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { adminHouseTopUp, adminRummySettlements } from '@/features/admin/rummy-settlements.functions';
import { Card, Notice, Stat, num, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Admin > Wallet: the house reserve that backs the computer opponents, its totals and every Rummy settlement (migration 0044). Refreshes every 5 seconds. */
export function RummySettlements() {
  const view = useServerFn(adminRummySettlements); const topUp = useServerFn(adminHouseTopUp); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'rummy-settlements'], queryFn: () => view(), refetchInterval: 5_000 });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  const d = q.data;
  async function add(amount: number, note: string, form?: HTMLFormElement) {
    setBusy(true); setMsg(null);
    try {
      const r = await topUp({ data: { amount, note } }); form?.reset();
      setMsg({ ok: true, t: `Reserve is now ${num(r.balance)} coins.${r.settledHeld > 0 ? ` ${r.settledHeld} waiting match(es) were settled.` : ''}` });
      await qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (err) { setMsg({ ok: false, t: err instanceof Error ? err.message : 'Could not add coins.' }); } finally { setBusy(false); }
  }
  function onTopUp(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); void add(Number(f.get('amount')), String(f.get('note') ?? ''), form); }
  return (
    <Card title="Rummy settlements (house reserve)" testId="rummy-settlements">
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {d && !d.ready && <Notice kind="error">Settlements against computer opponents need migration 0044 (not applied yet).</Notice>}
      {d?.ready && (
        <>
          {d.held.length > 0 && <Notice kind="error"><span data-testid="held-warning">{d.held.length} match(es) are waiting because the reserve is too small (short by {num(d.held.reduce((n, h) => n + h.needed, 0))} coins). Players are not charged or paid until you add coins below.</span></Notice>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Admin reserve" value={`${num(d.reserve)} coins`} testId="reserve-balance" />
            <Stat label="Total player winnings" value={`${num(d.totals.wins)} (${num(d.totals.winCount)})`} hint="coins paid out to winners" testId="total-wins" />
            <Stat label="Total player losses" value={`${num(d.totals.losses)} (${num(d.totals.lossCount)})`} hint="coins paid in by losers" testId="total-losses" />
            <Stat label="Reserve net from matches" value={`${d.totals.houseNet >= 0 ? '+' : '−'}${num(Math.abs(d.totals.houseNet))}`} hint={`of which platform fees ${num(d.totals.fees)}`} testId="house-net" />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Credited to the reserve from player losses: {num(d.totals.losses)} · deducted for player winnings: {num(d.totals.wins)} (a winner can be paid by other players and by the computers' stakes).</p>
          {!d.canTopUp && <p className="mt-3 text-xs text-muted-foreground" data-testid="owner-only">Only the owner can add coins to the reserve.</p>}
          {d.canTopUp && <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="quick-topup"><span className="text-xs text-muted-foreground">One click:</span>{[1000, 5000, 10000, 50000].map((n) => <Button key={n} type="button" variant="outline" size="sm" disabled={busy} onClick={() => void add(n, 'quick top-up from the admin panel')}>+{num(n)} coins</Button>)}</div>}
          {d.canTopUp && <form onSubmit={onTopUp} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Add coins to the reserve</span><Input name="amount" type="number" min={1} max={10000000} required aria-label="Reserve top-up" className="h-9 w-36" /></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Note (required)</span><Input name="note" required minLength={5} maxLength={120} aria-label="Top-up note" className="h-9 w-64" /></label>
            <Button disabled={busy}>Add to reserve</Button>
          </form>}
          {msg && <div className="mt-2"><Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice></div>}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full" data-testid="settlement-table">
              <thead><tr><th className={th}>When</th><th className={th}>Player</th><th className={th}>Player ID</th><th className={th}>Game ID</th><th className={th}>Transaction ID</th><th className={th}>Result</th><th className={th}>Coins</th></tr></thead>
              <tbody>{d.rows.map((r) => (
                <tr key={r.txId} className="border-t border-border">
                  <td className={td}>{when(r.at)}</td><td className={td}>{r.name}</td><td className={td}>{r.customerId ?? r.userId.slice(0, 8)}</td>
                  <td className={`${td} font-mono text-xs`}>{r.gameId.slice(0, 8)}</td><td className={`${td} font-mono text-xs`}>{r.txId.slice(0, 8)}</td>
                  <td className={td}><span className={r.result === 'WIN' ? 'text-success' : 'text-destructive'}>{r.result}</span></td>
                  <td className={td}>{r.amount >= 0 ? '+' : '−'}{num(Math.abs(r.amount))}</td>
                </tr>))}
                {d.rows.length === 0 && <tr><td className={td} colSpan={7}>No settlements yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
