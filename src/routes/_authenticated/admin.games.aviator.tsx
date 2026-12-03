import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { adminAvGet, adminAvSet } from '@/features/admin/games.functions';
import { Card, Notice, num, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/games/aviator')({ component: AvAdmin });

function AvAdmin() {
  const get = useServerFn(adminAvGet); const set = useServerFn(adminAvSet); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'av'], queryFn: () => get(), refetchInterval: 15_000 });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setMsg(null);
    try { const r = await set({ data: { min_bet: Number(f.get('min')), max_bet: Number(f.get('max')), bots: f.get('bots') === 'on', paused: f.get('paused') === 'on' } }); setMsg({ ok: true, t: `Aviator settings saved and recorded in the audit log.${r.pauseNeedsMigration ? ' (Pausing needs migration 0035 to block new bets.)' : ''}` }); await qc.invalidateQueries({ queryKey: ['admin', 'av'] }); }
    catch (err) { setMsg({ ok: false, t: err instanceof Error ? err.message : 'Could not save.' }); } finally { setBusy(false); }
  }
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading Aviator…</p>;
  if (q.isError || !q.data) return <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load Aviator.'}</Notice>;
  const c = q.data.config;
  return (
    <div className="space-y-5" data-testid="admin-aviator">
      <h1 className="text-xl font-bold">Aviator</h1>
      <Card title="Settings">
        <form key={JSON.stringify(c)} onSubmit={(e) => void save(e)} className="flex flex-wrap items-end gap-4">
          <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Minimum bet (coins)</span><Input name="min" type="number" min={1} required defaultValue={c.min_bet} aria-label="Minimum bet" className="h-9 w-32" /></label>
          <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Maximum bet (coins)</span><Input name="max" type="number" min={1} required defaultValue={c.max_bet} aria-label="Maximum bet" className="h-9 w-32" /></label>
          <label className="flex items-center gap-2 text-sm"><input name="bots" type="checkbox" defaultChecked={c.bots} className="size-4" />Computer bettors on</label>
          <label className="flex items-center gap-2 text-sm"><input name="paused" type="checkbox" defaultChecked={c.paused} className="size-4" />Pause (no new bets)</label>
          <Button disabled={busy}>Save settings</Button>
        </form>
        {msg && <div className="mt-3"><Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice></div>}
      </Card>
      <Card title="Last 50 rounds (seed check)"><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Round</th><th className={th}>Status</th><th className={th}>Crash point</th><th className={th}>Seed check</th><th className={th}>When</th><th className={th}>Seed hash</th></tr></thead><tbody>
        {q.data.rounds.map((r: any) => <tr key={r.id} className="border-t" data-testid="av-round"><td className={td}>#{num(r.id)}</td><td className={td}>{r.status}</td><td className={td}>{r.crash_point == null ? '–' : `${Number(r.crash_point).toFixed(2)}x`}</td>
          <td className={td}><span className={r.check === 'ok' ? 'text-emerald-400' : r.check === 'mismatch' ? 'font-bold text-destructive' : 'text-muted-foreground'}>{r.check === 'ok' ? 'Verified' : r.check === 'mismatch' ? 'MISMATCH' : 'seed not revealed yet'}</span></td><td className={td}>{when(r.created_at)}</td><td className={`${td} break-all text-xs text-muted-foreground`}>{String(r.server_seed_hash ?? '').slice(0, 16)}…</td></tr>)}
        {!q.data.rounds.length && <tr><td className={td} colSpan={6}>No rounds yet.</td></tr>}
      </tbody></table></div><p className="mt-2 text-xs text-muted-foreground">"Verified" means the stored seed matches its published hash and gives exactly that crash point.</p></Card>
    </div>
  );
}
