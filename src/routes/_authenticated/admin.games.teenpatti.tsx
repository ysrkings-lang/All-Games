import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminTpTableClose, adminTpTierUpdate, adminTpTiers } from '@/features/admin/games.functions';
import { Card, Notice, num, td, th } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/games/teenpatti')({ component: TpAdmin });

function TpAdmin() {
  const fn = useServerFn(adminTpTiers); const upd = useServerFn(adminTpTierUpdate); const close = useServerFn(adminTpTableClose); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'tp'], queryFn: () => fn(), refetchInterval: 10_000 });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false); const [closing, setClosing] = useState<string | null>(null);
  async function run(work: () => Promise<string>) { setBusy(true); setMsg(null); try { setMsg({ ok: true, t: await work() }); await qc.invalidateQueries({ queryKey: ['admin', 'tp'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Could not save.' }); } finally { setBusy(false); } }
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading Teen Patti…</p>;
  if (q.isError || !q.data) return <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load Teen Patti.'}</Notice>;
  return (
    <div className="space-y-5" data-testid="admin-teenpatti">
      <h1 className="text-xl font-bold">Teen Patti</h1>
      {msg && <Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice>}
      <Card title="The six tiers (boot, entry and limits)"><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Tier</th><th className={th}>Status</th><th className={th}>Boot</th><th className={th}>Entry (sit)</th><th className={th}>Chaal limit</th><th className={th}>Pot limit</th><th className={th} /></tr></thead><tbody>
        {q.data.tiers.map((t: any) => (
          <tr key={t.id} className="border-t" data-testid="tp-tier"><td className={td}><strong>{t.name}</strong></td><td className={td}>{t.status}</td>
            <td colSpan={5} className={td}><form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(async () => { await upd({ data: { id: t.id, boot: Number(f.get('boot')), entry: Number(f.get('entry')), chaal: Number(f.get('chaal')), pot: Number(f.get('pot')) } }); return `${t.name} saved and recorded in the audit log.`; }); }}>
              {([['boot', t.boot_amount], ['entry', t.min_entry_chips], ['chaal', t.chaal_limit], ['pot', t.pot_limit]] as const).map(([k, v]) => <Input key={k} name={k} type="number" min={1} required defaultValue={v} aria-label={`${t.name} ${k}`} className="h-8 w-28" />)}
              <Button size="sm" disabled={busy}>Save</Button><span className="text-xs text-muted-foreground">now: {num(t.boot_amount)} / {num(t.min_entry_chips)} / {num(t.chaal_limit)} / {num(t.pot_limit)}</span></form></td></tr>
        ))}
        {!q.data.tiers.length && <tr><td className={td} colSpan={7}>The six tier tables are not there yet (migration 0033).</td></tr>}
      </tbody></table></div><p className="mt-2 text-xs text-muted-foreground">Order of the boxes: boot, entry, chaal limit, pot limit. Entry must be at least 2 × boot. Tables that are already running keep their old numbers for the current hand.</p></Card>
      <Card title={`Live tables · ${q.data.live.length}`}><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Table</th><th className={th}>Mode</th><th className={th}>Status</th><th className={th}>People</th><th className={th}>Computers</th><th className={th} /></tr></thead><tbody>
        {q.data.live.map((t: any) => (
          <tr key={t.id} className="border-t" data-testid="tp-live"><td className={td}>{t.name}{t.is_private ? ' (private)' : ''}</td><td className={td}>{t.mode_id}</td><td className={td}>{t.status}</td><td className={td}>{t.people}</td><td className={td}>{t.bots}</td>
            <td className={td}>{closing === t.id
              ? <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const reason = String(new FormData(e.currentTarget).get('reason') ?? ''); void run(async () => { const r = await close({ data: { id: t.id, reason } }); setClosing(null); return `Table closed. ${r.refunded} player(s) got their bets back. Recorded in the audit log.`; }); }}><Input name="reason" required minLength={5} aria-label="Reason to close" placeholder="Reason" className="h-8 w-40" /><Button size="sm" variant="destructive" disabled={busy}>Close</Button><Button size="sm" type="button" variant="outline" onClick={() => setClosing(null)}>Cancel</Button></form>
              : <Button size="sm" variant="outline" onClick={() => setClosing(t.id)}>Close table</Button>}</td></tr>
        ))}
        {!q.data.live.length && <tr><td className={td} colSpan={6}>No hand is being played right now.</td></tr>}
      </tbody></table></div><p className="mt-2 text-xs text-muted-foreground">Closing a table cancels its hand and gives every person their bets back, once.</p></Card>
    </div>
  );
}
