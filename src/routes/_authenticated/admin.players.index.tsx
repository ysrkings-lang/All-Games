import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState } from 'react';
import { adminPlayersList } from '@/features/admin/players.functions';
import { Notice, Pager, num, td, th, when } from '@/components/admin/ui';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/players/')({ component: Players });
const sel = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

function Players() {
  const fn = useServerFn(adminPlayersList);
  const [search, setSearch] = useState(''); const [term, setTerm] = useState(''); const [status, setStatus] = useState<'all' | 'active' | 'suspended'>('all');
  const [seen, setSeen] = useState<'all' | '1d' | '7d' | '30d'>('all'); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [page, setPage] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setTerm(search.trim()); setPage(0); }, 300); return () => clearTimeout(t); }, [search]);
  const q = useQuery({ queryKey: ['admin', 'players', term, status, seen, from, to, page], queryFn: () => fn({ data: { search: term || undefined, status, seen, joinedFrom: from || undefined, joinedTo: to || undefined, page } }), placeholderData: keepPreviousData });
  return (
    <div className="space-y-4" data-testid="admin-players">
      <h1 className="text-xl font-bold">Players</h1>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Search name, customer ID or player id</span><Input aria-label="Search players" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-64" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Status</span><select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value as any); setPage(0); }}><option value="all">All</option><option value="active">Active</option><option value="suspended">Suspended</option></select></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Last seen</span><select aria-label="Last seen" className={sel} value={seen} onChange={(e) => { setSeen(e.target.value as any); setPage(0); }}><option value="all">Any time</option><option value="1d">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Joined from</span><Input type="date" aria-label="Joined from" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} className="h-9" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Joined to</span><Input type="date" aria-label="Joined to" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} className="h-9" /></label>
      </div>
      {q.isError && <Notice kind="error">Could not load players: {q.error instanceof Error ? q.error.message : 'error'}</Notice>}
      <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Player</th><th className={th}>Customer ID</th><th className={th}>Joined</th><th className={th}>Last seen</th><th className={th}>Coins</th><th className={th}>Locked</th><th className={th}>Status</th></tr></thead><tbody>
        {(q.data?.rows ?? []).map((p: any) => (
          <tr key={p.id} className="border-t" data-testid="player-row"><td className={td}><Link to="/admin/players/$id" params={{ id: p.id }} className="font-medium text-primary hover:underline">{p.name}</Link></td><td className={td}>{p.customerId ?? '–'}</td><td className={td}>{when(p.joinedAt)}</td><td className={td}>{when(p.lastSeen)}</td><td className={td}>{num(p.coins)}</td><td className={td}>{num(p.locked)}</td><td className={td}>{p.suspended ? <span className="text-destructive">Suspended</span> : 'Active'}</td></tr>
        ))}
        {q.data && !q.data.rows.length && <tr><td className={td} colSpan={7}>No players match.</td></tr>}
      </tbody></table></div>
      {q.data && <Pager page={page} total={q.data.total} size={q.data.pageSize} onPage={setPage} />}
    </div>
  );
}
