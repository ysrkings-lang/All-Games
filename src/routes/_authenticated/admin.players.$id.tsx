import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { adminPlayerProfile } from '@/features/admin/players.functions';
import { operationalAction } from '@/features/results.functions';
import { Card, Notice, Stat, num, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/players/$id')({ component: Profile });

function Profile() {
  const { id } = Route.useParams(); const qc = useQueryClient();
  const load = useServerFn(adminPlayerProfile); const act = useServerFn(operationalAction);
  const q = useQuery({ queryKey: ['admin', 'player', id], queryFn: () => load({ data: { id } }) });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading the player…</p>;
  if (q.isError || !q.data) return <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load the player.'}</Notice>;
  const d = q.data; const suspended = !!d.restriction?.suspended;
  async function toggle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const reason = String(new FormData(form).get('reason') ?? '');
    setBusy(true); setMsg(null);
    try { await act({ data: { action: 'suspend', user_id: id, suspended: !suspended, reason } }); setMsg({ ok: true, t: suspended ? 'Player activated and recorded in the audit log.' : 'Player suspended and recorded in the audit log.' }); form.reset(); await qc.invalidateQueries({ queryKey: ['admin'] }); }
    catch (err) { setMsg({ ok: false, t: err instanceof Error ? err.message : 'Could not save.' }); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-5" data-testid="admin-player">
      <Link to="/admin/players" className="text-sm text-primary">← All players</Link>
      <h1 className="text-xl font-bold">{d.profile.name} <span className="text-sm font-normal text-muted-foreground">{d.profile.customerId ?? ''}</span></h1>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Balance" value={`${num(d.wallet.coins)} coins`} testId="player-balance" /><Stat label="Locked paid coins" value={num(d.wallet.locked_paid_coins)} />
        <Stat label="Joined" value={<span className="text-base">{when(d.profile.joinedAt)}</span>} /><Stat label="Status" value={<span className={suspended ? 'text-destructive' : ''}>{suspended ? 'Suspended' : 'Active'}</span>} hint={suspended ? d.restriction.reason : d.profile.email ?? ''} />
      </div>
      <Card title={suspended ? 'Activate this player' : 'Suspend this player'}>
        <form onSubmit={(e) => void toggle(e)} className="flex flex-wrap items-end gap-2">
          <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Reason (required, at least 5 characters)</span><Input name="reason" aria-label="Reason" required minLength={5} maxLength={200} className="h-9 w-80" /></label>
          <Button variant={suspended ? 'default' : 'destructive'} disabled={busy}>{suspended ? 'Activate' : 'Suspend'}</Button>
        </form>
        {msg && <div className="mt-2"><Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice></div>}
      </Card>
      <Card title="Per-game stats"><dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <div><dt className="text-muted-foreground">Rummy</dt><dd>{num(d.stats.rummy.played)} played · {num(d.stats.rummy.won)} won</dd></div>
        <div><dt className="text-muted-foreground">Teen Patti</dt><dd>{d.stats.teenpatti ? `${num(d.stats.teenpatti.games_played)} played · ${num(d.stats.teenpatti.games_won)} won · ${num(d.stats.teenpatti.games_lost)} lost` : 'not played'}</dd></div>
        <div><dt className="text-muted-foreground">Aviator</dt><dd>{num(d.stats.aviator.bets)} bets · {num(d.stats.aviator.cashedOut)} cashed out · staked {num(d.stats.aviator.staked)} · paid {num(d.stats.aviator.paid)}</dd></div>
        <div><dt className="text-muted-foreground">Roulette</dt><dd>{d.stats.roulette ? `${num(d.stats.roulette.rounds_played)} rounds · ${num(d.stats.roulette.bets_won)} winning bets · staked ${num(d.stats.roulette.chips_used)} · won ${num(d.stats.roulette.chips_won)}` : 'not played'}</dd></div>
      </dl></Card>
      <Card title="Coin ledger (last 50)"><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Change</th><th className={th}>Reason</th><th className={th}>Reference</th></tr></thead><tbody>
        {d.ledger.map((l: any) => <tr key={l.id} className="border-t"><td className={td}>{when(l.created_at)}</td><td className={`${td} ${l.amount < 0 ? 'text-destructive' : 'text-emerald-400'}`}>{l.amount > 0 ? '+' : ''}{num(l.amount)}</td><td className={td}>{l.reason}</td><td className={`${td} break-all text-xs text-muted-foreground`}>{l.reference}</td></tr>)}
        {!d.ledger.length && <tr><td className={td} colSpan={4}>No ledger rows.</td></tr>}</tbody></table></div></Card>
      {d.snapshot && <Card title="Balances before the one wallet (snapshot)"><p className="text-sm">Rummy {num(d.snapshot.old_coins)} · Teen Patti {d.snapshot.old_teenpatti == null ? '–' : num(d.snapshot.old_teenpatti)} · Aviator {d.snapshot.old_aviator == null ? '–' : num(d.snapshot.old_aviator)} · Roulette {d.snapshot.old_roulette == null ? '–' : num(d.snapshot.old_roulette)} · locked paid {num(d.snapshot.locked_paid_coins)}</p></Card>}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Sign-ins (last 20)"><ul className="space-y-1 text-sm">{d.logins.map((l: any, i: number) => <li key={i}>{when(l.signed_in_at)} · {l.method ?? 'sign-in'}</li>)}{!d.logins.length && <li className="text-muted-foreground">None recorded.</li>}</ul></Card>
        <Card title="Sessions (last 20)"><ul className="space-y-1 text-sm">{d.sessions.map((s: any, i: number) => <li key={i}>{when(s.started_at)} → {s.ended_at ? when(s.ended_at) : 'open'}</li>)}{!d.sessions.length && <li className="text-muted-foreground">No table sessions.</li>}</ul></Card>
        <Card title="Reports"><ul className="space-y-2 text-sm">{d.reports.map((r: any) => <li key={r.id}><strong>{r.kind}</strong> · {r.status} · {when(r.created_at)}<br /><span className="text-muted-foreground">{r.body}</span></li>)}{!d.reports.length && <li className="text-muted-foreground">No reports.</li>}</ul></Card>
        <Card title="Support tickets"><ul className="space-y-1 text-sm">{d.tickets.map((t: any) => <li key={t.id}>{t.subject} · {t.status} · {when(t.created_at)}</li>)}{!d.tickets.length && <li className="text-muted-foreground">No tickets.</li>}</ul></Card>
      </div>
    </div>
  );
}
