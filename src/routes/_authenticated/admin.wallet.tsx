import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { adminHouseWallet, adminWalletAdjust, adminWalletDetail, adminWalletSearch } from '@/features/admin/wallet.functions';
import { adminReleaseLockedCoins, adminWalletSnapshot } from '@/features/games-admin.functions';
import { Card, Notice, num, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RummySettlements } from '@/components/admin/RummySettlements';
import { RummyDashboardCard } from '@/components/admin/RummyDashboardCard';

export const Route = createFileRoute('/_authenticated/admin/wallet')({ component: WalletAdmin });

function WalletAdmin() {
  const search = useServerFn(adminWalletSearch); const detail = useServerFn(adminWalletDetail); const adjust = useServerFn(adminWalletAdjust);
  const release = useServerFn(adminReleaseLockedCoins); const snapFn = useServerFn(adminWalletSnapshot); const qc = useQueryClient();
  const [term, setTerm] = useState(''); const [picked, setPicked] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false); const [snapOpen, setSnapOpen] = useState(false);
  const found = useQuery({ queryKey: ['admin', 'wallet-search', term], queryFn: () => search({ data: { q: term } }), enabled: term.length >= 2 });
  const w = useQuery({ queryKey: ['admin', 'wallet', picked], queryFn: () => detail({ data: { id: picked! } }), enabled: !!picked });
  const houseFn = useServerFn(adminHouseWallet);
  const house = useQuery({ queryKey: ['admin', 'house-wallet'], queryFn: () => houseFn(), staleTime: 15_000 });
  const snap = useQuery({ queryKey: ['admin', 'wallet-snapshot'], queryFn: () => snapFn(), enabled: snapOpen });
  async function run(work: () => Promise<string>) { setBusy(true); setMsg(null); try { setMsg({ ok: true, t: await work() }); await qc.invalidateQueries({ queryKey: ['admin'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Could not save.' }); } finally { setBusy(false); } }
  function onAdjust(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    void run(async () => { const r = await adjust({ data: { userId: picked!, amount: Number(f.get('amount')), reason: String(f.get('reason') ?? '') } }); form.reset(); return `Done. The new balance is ${num(r.balance)} coins. Recorded in the audit log.`; });
  }
  return (
    <div className="space-y-5" data-testid="admin-wallet">
      <h1 className="text-xl font-bold">Wallet</h1>
      <Card title="House account" testId="house-wallet">
        {house.data && !house.data.ready && <Notice kind="error">The house account needs migration 0038 (not applied yet). Until then Rummy matches pay no platform fee.</Notice>}
        {house.data?.ready && (
          <>
            <p className="text-2xl font-bold" data-testid="house-balance">{num(house.data.coins)} coins</p>
            <p className="text-sm text-muted-foreground">Platform fee: {house.data.percent}% of the stakes of every Rummy match. Last 24 hours: {num(house.data.last24h)} coins.</p>
            {house.data.recent.length > 0 && <ul className="mt-2 space-y-0.5 text-sm">{house.data.recent.slice(0, 8).map((r: { amount: number; game: string; created_at: string }, i: number) => <li key={`${r.created_at}-${i}`}>+{num(r.amount)} coins · {r.game} · {when(r.created_at)}</li>)}</ul>}
          </>
        )}
        {house.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      </Card>
      <RummySettlements />
      <RummyDashboardCard />
      <Card title="Find a player">
        <Input aria-label="Find a player" placeholder="Name, customer ID or player id (at least 2 characters)" value={term} onChange={(e) => setTerm(e.target.value.trim())} className="h-9 max-w-md" />
        <ul className="mt-2 space-y-1 text-sm">{(found.data ?? []).map((p: any) => <li key={p.id}><button type="button" data-testid="wallet-pick" onClick={() => { setPicked(p.id); setMsg(null); }} className="text-primary hover:underline">{p.name}</button> <span className="text-muted-foreground">{p.customerId ?? ''} · {num(p.coins)} coins</span></li>)}{found.data && !found.data.length && <li className="text-muted-foreground">No player found.</li>}</ul>
      </Card>
      {msg && <Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice>}
      {w.data && (
        <>
          <Card title={`${w.data.name}`} testId="wallet-detail"><p className="text-2xl font-bold" data-testid="wallet-balance">{num(w.data.coins)} coins</p><p className="text-sm text-muted-foreground">Locked paid coins: {num(w.data.locked)}</p>
            <form onSubmit={onAdjust} className="mt-3 flex flex-wrap items-end gap-2">
              <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Coins (+ add, − take)</span><Input name="amount" type="number" required aria-label="Coins to add or take" className="h-9 w-32" /></label>
              <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Reason (required)</span><Input name="reason" required minLength={5} maxLength={200} aria-label="Reason" className="h-9 w-72" /></label>
              <Button disabled={busy}>Apply</Button>
            </form><p className="mt-2 text-xs text-muted-foreground">The balance never goes below 0, and one click is one change.</p></Card>
          {w.data.locked > 0 && (
            <Card title="Locked paid coins"><form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const mode = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'refund' ? 'refund' : 'release'; void run(async () => { await release({ data: { userId: picked!, amount: Number(f.get('amount')), mode, note: String(f.get('note') ?? '') } }); return mode === 'release' ? 'Released into the balance and recorded in the audit log.' : 'Marked as refunded and recorded in the audit log.'; }); }}>
              <Input name="amount" type="number" min={1} max={w.data.locked} required aria-label="Locked coins" placeholder="coins" className="h-9 w-28" /><Input name="note" required minLength={5} aria-label="Locked reason" placeholder="Reason" className="h-9 w-64" />
              <Button name="mode" value="release" disabled={busy}>Release</Button><Button name="mode" value="refund" variant="outline" disabled={busy}>Mark refunded</Button></form></Card>)}
          {w.data.snapshot && <Card title="Balances before the one wallet"><p className="text-sm">Rummy {num(w.data.snapshot.old_coins)} · Teen Patti {w.data.snapshot.old_teenpatti == null ? '–' : num(w.data.snapshot.old_teenpatti)} · Aviator {w.data.snapshot.old_aviator == null ? '–' : num(w.data.snapshot.old_aviator)} · Roulette {w.data.snapshot.old_roulette == null ? '–' : num(w.data.snapshot.old_roulette)}</p></Card>}
          <Card title="Ledger (last 100)"><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Change</th><th className={th}>Reason</th><th className={th}>Reference</th></tr></thead><tbody>
            {w.data.ledger.map((l: any) => <tr key={l.id} className="border-t"><td className={td}>{when(l.created_at)}</td><td className={`${td} ${l.amount < 0 ? 'text-destructive' : 'text-emerald-400'}`}>{l.amount > 0 ? '+' : ''}{num(l.amount)}</td><td className={td}>{l.reason}</td><td className={`${td} break-all text-xs text-muted-foreground`}>{l.reference}</td></tr>)}
          </tbody></table></div></Card>
        </>
      )}
      <Card title="Reset snapshot (everyone, read only)"><Button variant="outline" size="sm" onClick={() => setSnapOpen((o) => !o)}>{snapOpen ? 'Hide' : 'Show'} the snapshot</Button>
        {snapOpen && (snap.isError ? <div className="mt-2"><Notice kind="error">Not available yet (migration 0032 may not be applied).</Notice></div> : <div className="mt-3 overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Rummy</th><th className={th}>Teen Patti</th><th className={th}>Aviator</th><th className={th}>Roulette</th><th className={th}>Locked paid</th></tr></thead><tbody>
          {(snap.data?.rows ?? []).map((r: any) => <tr key={r.user_id} className="border-t"><td className={td}>{r.name}</td><td className={td}>{num(r.old_coins)}</td><td className={td}>{r.old_teenpatti == null ? '–' : num(r.old_teenpatti)}</td><td className={td}>{r.old_aviator == null ? '–' : num(r.old_aviator)}</td><td className={td}>{r.old_roulette == null ? '–' : num(r.old_roulette)}</td><td className={td}>{num(r.locked_paid_coins)}</td></tr>)}</tbody></table></div>)}</Card>
    </div>
  );
}
