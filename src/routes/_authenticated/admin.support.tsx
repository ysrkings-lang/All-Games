import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminSupportInbox, adminSupportReply, adminSupportThread, adminSupportUpdate } from '@/features/admin/support.functions';
import { resolveReport } from '@/features/reports.functions';
import { Card, Notice, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/support')({ component: Support });
const sel = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

function Support() {
  const inbox = useServerFn(adminSupportInbox); const thread = useServerFn(adminSupportThread); const reply = useServerFn(adminSupportReply); const update = useServerFn(adminSupportUpdate); const resolve = useServerFn(resolveReport); const qc = useQueryClient();
  const [status, setStatus] = useState<'all' | 'open' | 'in_progress' | 'closed'>('all'); const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['admin', 'support', status], queryFn: () => inbox({ data: { status } }), refetchInterval: 15_000 });
  const t = useQuery({ queryKey: ['admin', 'ticket', open], queryFn: () => thread({ data: { id: open! } }), enabled: !!open });
  async function run(work: () => Promise<string>) { setBusy(true); setMsg(null); try { setMsg({ ok: true, t: await work() }); await qc.invalidateQueries({ queryKey: ['admin'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Could not save.' }); } finally { setBusy(false); } }
  return (
    <div className="space-y-5" data-testid="admin-support">
      <h1 className="text-xl font-bold">Support</h1>
      <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Show</span><select aria-label="Ticket status" className={sel} value={status} onChange={(e) => setStatus(e.target.value as any)}><option value="all">Everything</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="closed">Closed / resolved</option></select></label>
      {msg && <Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice>}
      {q.data?.needsMigration && <Notice kind="info">Tickets need migration 0035 (not applied yet). Player reports below work now.</Notice>}
      <Card title={`Tickets · ${q.data?.tickets.length ?? 0}`}><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Subject</th><th className={th}>Category</th><th className={th}>Priority</th><th className={th}>Status</th><th className={th}>Updated</th></tr></thead><tbody>
        {(q.data?.tickets ?? []).map((x: any) => <tr key={x.id} className="border-t" data-testid="ticket-row"><td className={td}>{x.playerName}</td><td className={td}><button type="button" className="text-primary hover:underline" onClick={() => { setOpen(x.id); setMsg(null); }}>{x.subject}</button></td><td className={td}>{x.category}</td><td className={td}>{x.priority}</td><td className={td}>{x.status}</td><td className={td}>{when(x.updated_at)}</td></tr>)}
        {q.data && !q.data.tickets.length && <tr><td className={td} colSpan={6}>No tickets.</td></tr>}</tbody></table></div></Card>
      {open && t.data && (
        <Card title={`Ticket: ${t.data.ticket.subject} (${t.data.playerName})`} testId="ticket-thread">
          <ul className="space-y-2">{t.data.messages.map((m: any) => <li key={m.id} className={`rounded-md border p-2 text-sm ${m.from_admin ? 'border-primary/40 bg-primary/5' : ''}`}><span className="text-xs text-muted-foreground">{m.from_admin ? 'Support' : t.data.playerName} · {when(m.created_at)}</span><br />{m.body}</li>)}</ul>
          <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const body = String(new FormData(form).get('body') ?? ''); void run(async () => { await reply({ data: { id: open, body } }); form.reset(); return 'Reply sent and recorded in the audit log.'; }); }}>
            <label className="grow text-sm"><span className="mb-1 block text-xs text-muted-foreground">Reply</span><Input name="body" required maxLength={4000} aria-label="Reply" className="h-9" /></label><Button disabled={busy}>Send reply</Button></form>
          <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(async () => { await update({ data: { id: open, status: f.get('status') as any, priority: f.get('priority') as any } }); return 'Ticket updated and recorded in the audit log.'; }); }}>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Status</span><select name="status" aria-label="New status" defaultValue={t.data.ticket.status} className={sel}><option value="open">Open</option><option value="in_progress">In progress</option><option value="closed">Closed</option></select></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Priority</span><select name="priority" aria-label="New priority" defaultValue={t.data.ticket.priority} className={sel}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label>
            <Button variant="outline" disabled={busy}>Update</Button></form>
        </Card>)}
      <Card title={`Player reports and disputes · ${q.data?.reports.length ?? 0}`}><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Kind</th><th className={th}>Report</th><th className={th}>Status</th><th className={th}>Resolve</th></tr></thead><tbody>
        {(q.data?.reports ?? []).map((r: any) => <tr key={r.id} className="border-t" data-testid="report-row"><td className={td}>{r.playerName}</td><td className={td}>{r.kind}</td><td className={td}>{r.body}<br /><span className="text-xs text-muted-foreground">{when(r.created_at)}</span></td><td className={td}>{r.status}{r.resolution ? ` · ${r.resolution}` : ''}</td>
          <td className={td}>{r.status === 'open' && <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const note = String(new FormData(e.currentTarget).get('note') ?? ''); void run(async () => { await resolve({ data: { id: r.id, note } }); return 'Report resolved and recorded in the audit log.'; }); }}><Input name="note" required minLength={5} aria-label="Resolution" placeholder="Resolution" className="h-8 w-48" /><Button size="sm" disabled={busy}>Resolve</Button></form>}</td></tr>)}
        {q.data && !q.data.reports.length && <tr><td className={td} colSpan={5}>No reports.</td></tr>}</tbody></table></div></Card>
    </div>
  );
}
