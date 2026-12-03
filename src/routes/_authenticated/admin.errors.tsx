import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminErrorSolve, adminErrorsList } from '@/features/monitor/monitor.functions';
import { Notice, Pager, td, th, when } from '@/components/admin/ui';

export const Route = createFileRoute('/_authenticated/admin/errors')({ component: Errors });
const sel = 'h-10 rounded-md border border-input bg-background px-2 text-sm';
function Errors() {
  const list = useServerFn(adminErrorsList); const solve = useServerFn(adminErrorSolve); const qc = useQueryClient();
  const [status, setStatus] = useState<'open' | 'solved' | 'all'>('open'); const [severity, setSeverity] = useState<'error' | 'warn' | 'all'>('all'); const [page, setPage] = useState(0); const [open, setOpen] = useState<string | null>(null); const [err, setErr] = useState('');
  const q = useQuery({ queryKey: ['admin', 'errors', status, severity, page], queryFn: () => list({ data: { status, severity, page } }), placeholderData: keepPreviousData }); const d = q.data as any;
  async function mark(id: string, solved: boolean) { setErr(''); try { await solve({ data: { id, solved } }); await qc.invalidateQueries({ queryKey: ['admin', 'errors'] }); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); } }
  return (
    <div className="space-y-4" data-testid="admin-errors">
      <h1 className="text-xl font-bold">Errors</h1>
      <div className="flex flex-wrap gap-3">
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Status</span><select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value as any); setPage(0); }}><option value="open">Open</option><option value="solved">Solved</option><option value="all">All</option></select></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Kind</span><select aria-label="Severity" className={sel} value={severity} onChange={(e) => { setSeverity(e.target.value as any); setPage(0); }}><option value="all">All</option><option value="error">Errors (crashes)</option><option value="warn">Warnings (refusals)</option></select></label>
      </div>
      {d?.needsMigration && <Notice kind="info">Needs migration 0037 (not applied yet).</Notice>}{err && <Notice kind="error">{err}</Notice>}
      <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Kind</th><th className={th}>Where</th><th className={th}>Message</th><th className={th}>User (hash)</th><th className={th}></th></tr></thead>
        <tbody>{(d?.rows ?? []).map((r: any) => <tr key={r.id} className="border-t align-top" data-testid="error-row"><td className={td}>{when(r.created_at)}</td><td className={td}>{r.severity}</td><td className={td}>{r.source}</td>
          <td className={`${td} max-w-md break-words`}>{r.message}{r.stack && <><button className="ml-2 text-xs text-primary underline" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'hide' : 'stack'}</button>{open === r.id && <pre className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{r.stack}</pre>}</>}</td>
          <td className={td}>{r.user_hash ? `${String(r.user_hash).slice(0, 8)}…` : ''}</td><td className={td}><button className="rounded border px-2 py-1 text-xs" onClick={() => void mark(r.id, !r.solved)}>{r.solved ? 'Reopen' : 'Mark solved'}</button></td></tr>)}
          {d && !d.rows.length && <tr><td className={td} colSpan={6}>Nothing here.</td></tr>}</tbody></table></div>
      {d && <Pager page={page} total={d.total} size={d.pageSize} onPage={setPage} />}
    </div>
  );
}
