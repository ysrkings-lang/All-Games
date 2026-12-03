import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { adminRlGet, adminRlSet } from '@/features/admin/games.functions';
import { Card, Notice, num, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/games/roulette')({ component: RlAdmin });

function RlAdmin() {
  const get = useServerFn(adminRlGet); const set = useServerFn(adminRlSet); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'rl'], queryFn: () => get(), refetchInterval: 15_000 });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setMsg(null);
    try {
      const chips = String(f.get('chips') ?? '').split(/[ ,]+/).filter(Boolean).map(Number);
      const r = await set({ data: { min_bet: Number(f.get('min')), max_bet: Number(f.get('max')), is_active: f.get('active') === 'on', chips } });
      setMsg({ ok: true, t: `Roulette settings saved and recorded in the audit log.${r.chipsSaved ? '' : ' Chip values were not saved: they need migration 0035.'}` }); await qc.invalidateQueries({ queryKey: ['admin', 'rl'] });
    } catch (err) { setMsg({ ok: false, t: err instanceof Error ? err.message : 'Could not save.' }); } finally { setBusy(false); }
  }
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading Roulette…</p>;
  if (q.isError || !q.data) return <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load Roulette.'}</Notice>;
  const c = q.data.config;
  return (
    <div className="space-y-5" data-testid="admin-roulette">
      <h1 className="text-xl font-bold">Roulette</h1>
      <Card title="Settings">
        {!c ? <Notice kind="error">The Roulette table settings are not there yet.</Notice> : (
          <form key={JSON.stringify([c, q.data.chips])} onSubmit={(e) => void save(e)} className="flex flex-wrap items-end gap-4">
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Minimum bet (1 to 100)</span><Input name="min" type="number" min={1} max={100} required defaultValue={c.min_bet} aria-label="Minimum bet" className="h-9 w-28" /></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Maximum bet (10 to 5,000)</span><Input name="max" type="number" min={10} max={5000} required defaultValue={c.max_bet} aria-label="Maximum bet" className="h-9 w-28" /></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Chip values (3 to 8, going up)</span><Input name="chips" required defaultValue={q.data.chips.join(', ')} aria-label="Chip values" className="h-9 w-56" /></label>
            <label className="flex items-center gap-2 text-sm"><input name="active" type="checkbox" defaultChecked={c.is_active} className="size-4" />Table open (untick to pause)</label>
            <Button disabled={busy}>Save settings</Button>
          </form>)}
        {q.data.chipsNeedMigration && <p className="mt-2 text-xs text-muted-foreground">Chip values are shown from the defaults; saving them needs migration 0035.</p>}
        {msg && <div className="mt-3"><Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice></div>}
      </Card>
      <Card title="Last 50 rounds (seed check)"><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Round</th><th className={th}>Result</th><th className={th}>Staked</th><th className={th}>Paid</th><th className={th}>Seed check</th><th className={th}>When</th></tr></thead><tbody>
        {q.data.rounds.map((r: any) => <tr key={r.id} className="border-t" data-testid="rl-round"><td className={td}>#{num(r.round_number)}</td><td className={td}>{r.winning_number} {r.winning_color}</td><td className={td}>{num(r.total_wagered)}</td><td className={td}>{num(r.total_payout)}</td>
          <td className={td}><span className={r.check === 'ok' ? 'text-emerald-400' : r.check === 'mismatch' ? 'font-bold text-destructive' : 'text-muted-foreground'}>{r.check === 'ok' ? 'Verified' : r.check === 'mismatch' ? 'MISMATCH' : 'pending'}</span></td><td className={td}>{when(r.created_at)}</td></tr>)}
        {!q.data.rounds.length && <tr><td className={td} colSpan={6}>No rounds yet.</td></tr>}
      </tbody></table></div><p className="mt-2 text-xs text-muted-foreground">"Verified" means the stored seed matches its published hash and gives exactly that winning number.</p></Card>
    </div>
  );
}
