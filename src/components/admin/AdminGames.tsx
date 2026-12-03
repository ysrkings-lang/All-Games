import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { adminGamesOverview, adminTpAdjustChips, adminTpSetStatus, adminAvSetStatus, adminRlSetActive, adminReleaseLockedCoins, adminWalletSnapshot } from '@/features/games-admin.functions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const th = 'px-2 py-1.5 text-left text-xs font-medium text-muted-foreground';
const td = 'px-2 py-1.5 text-sm';
const when = (s: string) => new Date(s).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** Admin → Games: Teen Patti, Aviator and Roulette in one place (free chips and credits only). */
export function AdminGames() {
  const qc = useQueryClient();
  const overview = useServerFn(adminGamesOverview), adjust = useServerFn(adminTpAdjustChips), releaseLocked = useServerFn(adminReleaseLockedCoins), snapshotFn = useServerFn(adminWalletSnapshot), tpStatus = useServerFn(adminTpSetStatus), avStatus = useServerFn(adminAvSetStatus), rlActive = useServerFn(adminRlSetActive);
  const q = useQuery({ queryKey: ['admin', 'games'], queryFn: () => overview() });
  const [game, setGame] = useState<'tp' | 'av' | 'rl' | 'lk' | 'sn'>('tp');
  const snap = useQuery({ queryKey: ['admin', 'wallet-snapshot'], queryFn: () => snapshotFn(), enabled: game === 'sn' });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [find, setFind] = useState('');
  async function run(work: () => Promise<unknown>) {
    setBusy(true); setMsg('');
    try { await work(); await qc.invalidateQueries({ queryKey: ['admin', 'games'] }); setMsg('Saved.'); } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  }
  function onAdjust(e: FormEvent<HTMLFormElement>, userId: string) {
    e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget;
    void run(async () => { await adjust({ data: { userId, amount: Number(f.get('amount')), reason: String(f.get('reason') ?? '') } }); form.reset(); });
  }
  if (q.isLoading) return <p className="my-6 text-sm text-muted-foreground">Loading games…</p>;
  if (q.isError || !q.data) return <p role="alert" className="my-6 text-sm text-destructive">Could not load the games ({q.error instanceof Error ? q.error.message : 'error'}).</p>;
  const d = q.data as any; const term = find.trim().toLowerCase();
  const tpRows = d.tp.players.filter((p: any) => !term || `${p.display_name} ${p.username}`.toLowerCase().includes(term));
  const avRows = d.av.players.filter((p: any) => !term || p.display_name.toLowerCase().includes(term));
  const rlRows = d.rl.players.filter((p: any) => !term || p.name.toLowerCase().includes(term));
  return (
    <div data-testid="admin-games" className="mt-4 space-y-4">
      <p className="text-xs text-muted-foreground">One coin wallet for all four games. Balance changes are recorded in the coin ledger; locked paid coins can only be released or refunded here, with an audit row.</p>
      <div className="flex flex-wrap items-center gap-2">
        {([['tp', 'Teen Patti'], ['av', 'Aviator'], ['rl', 'Roulette'], ['lk', 'Locked paid coins'], ['sn', 'Reset snapshot']] as const).map(([k, l]) => <Button key={k} size="sm" variant={game === k ? 'default' : 'secondary'} onClick={() => setGame(k)}>{l}</Button>)}
        <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a player" aria-label="Find a player" className="ml-auto h-9 max-w-xs" />
      </div>
      {msg && <p role="status" className="text-sm text-primary">{msg}</p>}

      {game === 'tp' && <>
        <h2 className="font-bold">Teen Patti players · {tpRows.length}</h2>
        <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Chips</th><th className={th}>Played / won</th><th className={th}>Status</th><th className={th}>Adjust coins (+ add, − remove)</th></tr></thead><tbody>
          {tpRows.map((p: any) => <tr key={p.id} className="border-t border-border align-top">
            <td className={td}>{p.display_name}<span className="block text-xs text-muted-foreground">@{p.username}</span></td>
            <td className={td}>{Number(p.chips).toLocaleString('en-IN')}</td><td className={td}>{p.games_played} / {p.games_won}</td>
            <td className={td}><Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => tpStatus({ data: { userId: p.id, status: p.status === 'active' ? 'suspended' : 'active' } }))}>{p.status === 'active' ? 'Active · suspend' : `${p.status} · activate`}</Button></td>
            <td className={td}><form onSubmit={(e) => onAdjust(e, p.id)} className="flex flex-wrap gap-1"><Input name="amount" type="number" required aria-label={`Chips for ${p.display_name}`} placeholder="±chips" className="h-8 w-24" /><Input name="reason" required minLength={5} aria-label={`Reason for ${p.display_name}`} placeholder="Reason" className="h-8 w-36" /><Button size="sm" disabled={busy}>Apply</Button></form></td>
          </tr>)}
          {!tpRows.length && <tr><td className={td} colSpan={5}>No players yet.</td></tr>}
        </tbody></table></div>
        <h2 className="font-bold">Open tables · {d.tp.tables.length}</h2>
        <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Table</th><th className={th}>Status</th><th className={th}>Boot</th><th className={th}>Seats</th><th className={th}>Type</th></tr></thead><tbody>
          {d.tp.tables.map((t: any) => <tr key={t.id} className="border-t border-border"><td className={td}>{t.name}</td><td className={td}>{t.status}</td><td className={td}>{Number(t.boot_amount).toLocaleString('en-IN')}</td><td className={td}>{t.max_players}</td><td className={td}>{t.is_private ? 'Private' : 'Public'}</td></tr>)}
        </tbody></table></div>
      </>}

      {game === 'av' && <>
        <h2 className="font-bold">Aviator settings</h2>
        <p className="text-sm">Bet limits {String(d.av.config['min_bet'] ?? '?')} – {String(d.av.config['max_bet'] ?? '?')} credits · computer bettors {d.av.config['demo_bots_enabled'] === false || d.av.config['demo_bots_enabled'] === 'false' ? 'off' : 'on (labelled AI)'} · real money: {String(d.av.config['real_money_enabled'])}</p>
        <h2 className="font-bold">Players · {avRows.length}</h2>
        <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Coins</th><th className={th}>Currency</th><th className={th}>Status</th></tr></thead><tbody>
          {avRows.map((p: any) => <tr key={p.id} className="border-t border-border"><td className={td}>{p.display_name}</td><td className={td}>{p.balance.toLocaleString('en-IN')}</td><td className={td}>{p.currency}</td>
            <td className={td}><Button size="sm" variant="outline" disabled={busy || p.status === 'closed'} onClick={() => void run(() => avStatus({ data: { userId: p.id, status: p.status === 'active' ? 'suspended' : 'active' } }))}>{p.status === 'active' ? 'Active · suspend' : `${p.status} · activate`}</Button></td></tr>)}
          {!avRows.length && <tr><td className={td} colSpan={4}>No players yet.</td></tr>}
        </tbody></table></div>
        <h2 className="font-bold">Latest rounds</h2>
        <div className="flex flex-wrap gap-2">{d.av.rounds.map((r: any) => <span key={r.id} title={`Round ${r.id} · ${when(r.created_at)}`} className="rounded-md border border-border px-2 py-1 text-sm">{r.status === 'crashed' ? `${Number(r.crash_point).toFixed(2)}x` : r.status}</span>)}</div>
      </>}

      {game === 'rl' && <>
        <h2 className="font-bold">Roulette table</h2>
        {d.rl.config ? <div className="flex flex-wrap items-center gap-3 text-sm"><span>{d.rl.config.table_name} · bets {d.rl.config.min_bet} – {d.rl.config.max_bet} · betting {d.rl.config.betting_duration_sec}s · spin {d.rl.config.spin_duration_sec}s</span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => rlActive({ data: { active: !d.rl.config.is_active } }))}>{d.rl.config.is_active ? 'Open · pause table' : 'Paused · reopen table'}</Button></div> : <p className="text-sm">No table settings yet.</p>}
        <h2 className="font-bold">Players · {rlRows.length}</h2>
        <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Coins</th><th className={th}>Rounds</th><th className={th}>Staked</th><th className={th}>Returned</th></tr></thead><tbody>
          {rlRows.map((p: any) => <tr key={p.user_id} className="border-t border-border"><td className={td}>{p.name}</td><td className={td}>{Number(p.available_coins).toLocaleString('en-IN')}</td><td className={td}>{p.rounds}</td><td className={td}>{Number(p.total_wagered).toLocaleString('en-IN')}</td><td className={td}>{Number(p.total_won).toLocaleString('en-IN')}</td></tr>)}
          {!rlRows.length && <tr><td className={td} colSpan={5}>No players yet.</td></tr>}
        </tbody></table></div>
        <h2 className="font-bold">Latest results</h2>
        <div className="flex flex-wrap gap-2">{d.rl.rounds.map((r: any) => <span key={r.id} title={`Round ${r.round_number} · ${when(r.created_at)}`} className={`flex h-8 w-8 items-center justify-center rounded-full border border-border text-sm ${r.winning_color === 'red' ? 'bg-red-700' : r.winning_color === 'green' ? 'bg-green-700' : 'bg-zinc-800'}`}>{r.winning_number}</span>)}</div>
      </>}

      {game === 'lk' && <>
        <h2 className="font-bold">Locked paid coins · {d.locked.length} players</h2>
        <p className="text-xs text-muted-foreground">Coins a player bought and had not spent when the games moved to one wallet. They cannot be played. Release them into the balance, or mark them refunded once you have paid the money back by hand.</p>
        <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Locked</th><th className={th}>Balance</th><th className={th}>Release / refund</th></tr></thead><tbody>
          {d.locked.map((p: any) => <tr key={p.user_id} className="border-t border-border align-top"><td className={td}>{p.name}</td><td className={td}>{Number(p.locked).toLocaleString('en-IN')}</td><td className={td}>{Number(p.coins).toLocaleString('en-IN')}</td>
            <td className={td}><form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const mode = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'refund' ? 'refund' : 'release'; void run(() => releaseLocked({ data: { userId: p.user_id, amount: Number(f.get('amount')), mode, note: String(f.get('note') ?? '') } })); }} className="flex flex-wrap gap-1">
              <Input name="amount" type="number" min={1} max={p.locked} required aria-label={`Locked coins for ${p.name}`} placeholder="coins" className="h-8 w-24" /><Input name="note" required minLength={5} aria-label={`Reason for ${p.name}`} placeholder="Reason" className="h-8 w-36" />
              <Button size="sm" name="mode" value="release" disabled={busy}>Release</Button><Button size="sm" variant="outline" name="mode" value="refund" disabled={busy}>Refunded</Button></form></td></tr>)}
          {!d.locked.length && <tr><td className={td} colSpan={4}>No locked paid coins.</td></tr>}
        </tbody></table></div>
      </>}

      {game === 'sn' && <>
        <h2 className="font-bold">Balances before the one wallet (read-only snapshot) · {snap.data?.rows.length ?? '…'} players</h2>
        <p className="text-xs text-muted-foreground">Everyone started again with the welcome coins. These are the old numbers from Rummy, Teen Patti, Aviator and Roulette, and the paid coins that were moved to locked. Nobody can change this table.</p>
        {snap.isError && <p role="alert" className="text-sm text-destructive">Could not load the snapshot ({snap.error instanceof Error ? snap.error.message : 'error'}). Migration 0032 may not be applied yet.</p>}
        <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Rummy</th><th className={th}>Teen Patti</th><th className={th}>Aviator</th><th className={th}>Roulette</th><th className={th}>Locked paid</th><th className={th}>New balance</th></tr></thead><tbody>
          {(snap.data?.rows ?? []).filter((r: any) => !term || r.name.toLowerCase().includes(term)).map((r: any) => <tr key={r.user_id} className="border-t border-border"><td className={td}>{r.name}</td><td className={td}>{Number(r.old_coins).toLocaleString('en-IN')}</td><td className={td}>{r.old_teenpatti == null ? '–' : Number(r.old_teenpatti).toLocaleString('en-IN')}</td><td className={td}>{r.old_aviator == null ? '–' : Number(r.old_aviator).toLocaleString('en-IN')}</td><td className={td}>{r.old_roulette == null ? '–' : Number(r.old_roulette).toLocaleString('en-IN')}</td><td className={td}>{Number(r.locked_paid_coins).toLocaleString('en-IN')}</td><td className={td}>{Number(r.new_coins).toLocaleString('en-IN')}</td></tr>)}
        </tbody></table></div>
      </>}
    </div>
  );
}
