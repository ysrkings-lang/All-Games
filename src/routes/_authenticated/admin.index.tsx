import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { adminOverview } from '@/features/admin/overview.functions';
import { BarChart, Card, Notice, Stat, num, td, th, when } from '@/components/admin/ui';

export const Route = createFileRoute('/_authenticated/admin/')({ component: Overview });

function Overview() {
  const fn = useServerFn(adminOverview);
  const q = useQuery({ queryKey: ['admin', 'overview'], queryFn: () => fn(), refetchInterval: 30_000 });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading the overview…</p>;
  if (q.isError || !q.data) return <Notice kind="error">Could not load the overview: {q.error instanceof Error ? q.error.message : 'error'}</Notice>;
  const d = q.data;
  const workerAge = d.health.workerAt ? Math.round((Date.now() - Date.parse(d.health.workerAt)) / 1000) : null;
  return (
    <div data-testid="admin-overview" className="space-y-6">
      <h1 className="text-xl font-bold">Overview</h1>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Players" value={num(d.players.total)} hint={`${num(d.players.newToday)} new today · ${num(d.players.new7)} in 7 days`} testId="stat-players" />
        <Stat label="Active today" value={num(d.activeToday)} hint="signed in today (UTC)" />
        <Stat label="Online now" value={num(d.onlineNow)} hint="seen in the last 2 minutes" testId="stat-online" />
        <Stat label="Sessions today" value={num(Object.values(d.sessionsToday).reduce((a: number, b: any) => a + Number(b ?? 0), 0))} hint={`Rummy ${num(d.sessionsToday.rummy)} · Teen Patti ${num(d.sessionsToday.teenpatti)} · Aviator ${num(d.sessionsToday.aviator)} · Roulette ${num(d.sessionsToday.roulette)}`} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="pending-cards">
        <Link to="/admin/deposits"><Stat label="Pending payments" value={d.pending.payments == null ? '–' : num(d.pending.payments)} /></Link>
        <Link to="/admin/cashouts"><Stat label="Pending withdrawals" value={d.pending.withdrawals == null ? '–' : num(d.pending.withdrawals)} /></Link>
        <Link to="/admin/support"><Stat label="Open reports" value={d.pending.reports == null ? '–' : num(d.pending.reports)} /></Link>
        <Link to="/admin/support"><Stat label="Open tickets" value={d.pending.tickets == null ? 'needs 0035' : num(d.pending.tickets)} /></Link>
      </div>
      <Card title="Last 7 days"><BarChart days={d.chart.days} series={[{ name: 'New players', color: '#f0b93a', values: d.chart.signups }, { name: 'Rummy sessions', color: '#4ade80', values: d.chart.sessions }]} /></Card>
      <Card title="Health" testId="health">
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div><dt className="text-muted-foreground">Database answer time</dt><dd className="font-semibold">{d.health.dbMs} ms</dd></div>
          <div><dt className="text-muted-foreground">Last worker activity</dt><dd className="font-semibold">{!d.health.workerKnown ? 'needs migration 0035' : workerAge == null ? 'no heartbeat yet (is the worker running?)' : workerAge < 120 ? `${workerAge} s ago` : `${Math.round(workerAge / 60)} min ago`}</dd></div>
          <div><dt className="text-muted-foreground">Build time</dt><dd className="font-semibold">{d.health.buildTime ? when(d.health.buildTime) : 'dev server'}</dd></div>
        </dl>
      </Card>
      <Card title="Last 20 admin actions"><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Admin</th><th className={th}>Action</th></tr></thead><tbody>
        {d.audit.map((r: any) => <tr key={r.id} className="border-t"><td className={td}>{when(r.created_at)}</td><td className={td}>{r.adminName}</td><td className={td}>{r.action}</td></tr>)}
        {!d.audit.length && <tr><td className={td} colSpan={3}>No admin actions yet.</td></tr>}
      </tbody></table></div><Link to="/admin/audit" className="mt-2 inline-block text-sm text-primary">Open the full audit log</Link></Card>
    </div>
  );
}
