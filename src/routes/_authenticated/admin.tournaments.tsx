import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { AdminTournaments } from '@/components/admin/AdminTournaments';
import { adminTournaments } from '@/features/tournaments.functions';
import { adminTournamentDetail, adminTournamentRemoveEntry } from '@/features/admin/tournaments.functions';
import { Card, Notice, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/tournaments')({ component: TournamentsAdmin });

function TournamentsAdmin() {
  const list = useServerFn(adminTournaments); const detail = useServerFn(adminTournamentDetail); const remove = useServerFn(adminTournamentRemoveEntry); const qc = useQueryClient();
  const all = useQuery({ queryKey: ['admin', 'tournaments'], queryFn: () => list(), refetchInterval: 10_000 });
  const [pick, setPick] = useState(''); const [removing, setRemoving] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  const d = useQuery({ queryKey: ['admin', 'tournament', pick], queryFn: () => detail({ data: { id: pick } }), enabled: !!pick });
  const rows = (all.data ?? []) as unknown as { id: string; title: string; status: string; starts_at: string }[];
  async function doRemove(entryId: string, reason: string) {
    setBusy(true); setMsg(null);
    try { await remove({ data: { tournamentId: pick, entryId, reason } }); setMsg({ ok: true, t: 'Person removed and recorded in the audit log.' }); setRemoving(null); await qc.invalidateQueries({ queryKey: ['admin'] }); }
    catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Could not remove.' }); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-6" data-testid="admin-tournaments">
      <AdminTournaments />
      <Card title="Participants, results and leaderboard">
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Tournament</span>
          <select aria-label="Tournament" value={pick} onChange={(e) => { setPick(e.target.value); setMsg(null); }} className="h-9 min-w-72 rounded-md border border-input bg-background px-2 text-sm"><option value="">Choose a tournament…</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.status} · {when(r.starts_at)}</option>)}</select></label>
        {msg && <div className="mt-3"><Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice></div>}
        {d.isError && <div className="mt-3"><Notice kind="error">{d.error instanceof Error ? d.error.message : 'Could not load.'}</Notice></div>}
        {d.data && (
          <div className="mt-4 space-y-4" data-testid="tournament-detail">
            <p className="text-sm">Status <strong>{d.data.tournament.status}</strong> · prize {Number(d.data.tournament.prize_coins).toLocaleString('en-IN')} coins · winner <strong>{d.data.winnerName ?? 'not decided'}</strong></p>
            <div className="overflow-x-auto"><table className="w-full"><caption className="mb-1 text-left text-sm font-medium">Participants · {d.data.people.length}</caption><thead><tr><th className={th}>Name</th><th className={th}>Seed</th><th className={th}>Status</th><th className={th} /></tr></thead><tbody>
              {d.data.people.map((p: any) => <tr key={p.entryId} className="border-t" data-testid="participant"><td className={td}>{p.name}{p.computer ? ' (computer)' : ''}</td><td className={td}>{p.seed ?? '–'}</td><td className={td}>{p.status}</td>
                <td className={td}>{d.data.tournament.status !== 'registration' ? '' : removing === p.entryId
                  ? <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); void doRemove(p.entryId, String(new FormData(e.currentTarget).get('reason') ?? '')); }}><Input name="reason" aria-label="Reason to remove" required minLength={5} placeholder="Reason" className="h-8 w-40" /><Button size="sm" variant="destructive" disabled={busy}>Remove</Button><Button type="button" size="sm" variant="outline" onClick={() => setRemoving(null)}>Cancel</Button></form>
                  : <Button size="sm" variant="outline" onClick={() => setRemoving(p.entryId)}>Remove</Button>}</td></tr>)}
              {!d.data.people.length && <tr><td className={td} colSpan={4}>Nobody has registered yet.</td></tr>}</tbody></table></div>
            <div className="overflow-x-auto"><table className="w-full"><caption className="mb-1 text-left text-sm font-medium">Leaderboard (winner first, then by round reached)</caption><thead><tr><th className={th}>Place</th><th className={th}>Name</th><th className={th}>Reached round</th><th className={th}>Status</th></tr></thead><tbody>
              {d.data.placing.map((p: any) => <tr key={p.entryId} className="border-t"><td className={td}>{p.place}</td><td className={td}>{p.name}</td><td className={td}>{p.round || '–'}</td><td className={td}>{p.status}</td></tr>)}</tbody></table></div>
            <div className="overflow-x-auto"><table className="w-full"><caption className="mb-1 text-left text-sm font-medium">Results by match · {d.data.matches.length}</caption><thead><tr><th className={th}>Round</th><th className={th}>Table</th><th className={th}>Winner</th></tr></thead><tbody>
              {d.data.matches.map((m: any) => <tr key={`${m.round}-${m.slot}`} className="border-t"><td className={td}>{m.round}</td><td className={td}>{m.slot}</td><td className={td}>{m.winner_id || m.winner_entry ? 'decided' : 'not played yet'}</td></tr>)}
              {!d.data.matches.length && <tr><td className={td} colSpan={3}>No matches yet.</td></tr>}</tbody></table></div>
          </div>)}
      </Card>
    </div>
  );
}
