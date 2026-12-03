import { createFileRoute } from '@tanstack/react-router';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState } from 'react';
import { adminAuditLog } from '@/features/admin/overview.functions';
import { Notice, Pager, td, th, when } from '@/components/admin/ui';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/audit')({ component: Audit });

function Audit() {
  const fn = useServerFn(adminAuditLog);
  const [action, setAction] = useState(''); const [term, setTerm] = useState(''); const [search, setSearch] = useState(''); const [page, setPage] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setTerm(action.trim()); setPage(0); }, 300); return () => clearTimeout(t); }, [action]);
  const q = useQuery({ queryKey: ['admin', 'audit', term, search, page], queryFn: () => fn({ data: { action: term || undefined, search: search.trim() || undefined, page } }), placeholderData: keepPreviousData });
  return (
    <div className="space-y-4" data-testid="admin-audit">
      <h1 className="text-xl font-bold">Audit log</h1>
      <div className="flex flex-wrap gap-3"><label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Action contains</span><Input aria-label="Filter by action" value={action} onChange={(e) => setAction(e.target.value)} placeholder="wallet_adjust" className="h-9 w-56" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Search this page</span><Input aria-label="Search the page" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-56" /></label></div>
      {q.isError && <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load the audit log.'}</Notice>}
      <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Admin</th><th className={th}>Action</th><th className={th}>Player / target</th><th className={th}>Before → after</th><th className={th}>Reason</th></tr></thead><tbody>
        {(q.data?.rows ?? []).map((r: any) => <tr key={r.id} className="border-t" data-testid="audit-row"><td className={td}>{when(r.created_at)}</td><td className={td}>{r.adminName}</td><td className={td}>{r.action}</td><td className={td}>{r.targetName ?? (typeof r.details?.target === 'string' ? r.details.target : '–')}</td>
          <td className={`${td} max-w-md break-words text-xs`}>{r.details && 'before' in r.details ? `${JSON.stringify(r.details.before)} → ${JSON.stringify(r.details.after)}` : JSON.stringify(r.details ?? {}).slice(0, 220)}</td><td className={td}>{r.details?.reason ?? r.details?.note ?? ''}</td></tr>)}
        {q.data && !q.data.rows.length && <tr><td className={td} colSpan={6}>No entries.</td></tr>}</tbody></table></div>
      {q.data && <Pager page={page} total={q.data.total} size={q.data.pageSize} onPage={setPage} />}
    </div>
  );
}
