import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { adminHealth } from '@/features/monitor/monitor.functions';
import { Card, Notice, Stat, td, th, when } from '@/components/admin/ui';

export const Route = createFileRoute('/_authenticated/admin/health')({ component: Health });
const up = (s: number) => (s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m`);
function Health() {
  const fn = useServerFn(adminHealth); const q = useQuery({ queryKey: ['admin', 'health'], queryFn: () => fn(), refetchInterval: 15_000 }); const h = q.data as any;
  return (
    <div className="space-y-4" data-testid="admin-health">
      <h1 className="text-xl font-bold">Health</h1>
      {q.isError && <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load.'}</Notice>}
      {h && <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Database ping" value={h.db.ok ? `${h.db.ms} ms` : 'DOWN'} testId="h-db" /><Stat label="Uptime" value={up(h.uptimeSeconds)} hint={`since ${when(h.startedAt)}`} />
          <Stat label="Memory" value={`${h.memory.rssMb} MB`} hint={`heap ${h.memory.heapMb} MB`} /><Stat label="Build" value={String(h.version).slice(0, 19)} hint={`Node ${h.node}`} />
          <Stat label="Errors (1 h)" value={h.errors.lastHour ?? '–'} /><Stat label="Errors (24 h)" value={h.errors.last24h ?? '–'} /><Stat label="Open errors" value={h.errors.open ?? '–'} hint="see Errors" />
          <Stat label="Telegram alerts" value={h.telegram ? 'on' : 'off'} hint="set in .env on the VPS" />
        </div>
        {h.errors.needsMigration && <Notice kind="info">Error and worker history need migration 0037 (not applied yet).</Notice>}
        <Card title="Server functions: response time (this server process, since it started)">
          <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Function</th><th className={th}>Calls</th><th className={th}>Errors</th><th className={th}>p50 ms</th><th className={th}>p95 ms</th><th className={th}>Max ms</th></tr></thead>
            <tbody>{(h.functions as any[]).map((f) => <tr key={f.name} className="border-t" data-testid="fn-row"><td className={td}>{f.name}</td><td className={td}>{f.calls}</td><td className={td}>{f.errors}</td><td className={td}>{f.p50}</td><td className={td}>{f.p95}</td><td className={td}>{f.max}</td></tr>)}
              {!(h.functions as any[]).length && <tr><td className={td} colSpan={6}>No calls yet since the last restart.</td></tr>}</tbody></table></div></Card>
        <Card title="Worker tasks"><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Task</th><th className={th}>Last run</th><th className={th}>Last OK</th><th className={th}>Fails in a row</th><th className={th}>Runs / fails</th><th className={th}>Last error</th></tr></thead>
          <tbody>{(h.worker.tasks as any[]).map((t) => <tr key={t.task} className="border-t"><td className={td}>{t.task}</td><td className={td}>{t.last_run_at ? when(t.last_run_at) : '–'}</td><td className={td}>{t.last_ok_at ? when(t.last_ok_at) : '–'}</td><td className={td}>{t.fail_streak}</td><td className={td}>{t.runs} / {t.fails}</td><td className={`${td} max-w-xs break-words text-xs`}>{t.last_error ?? ''}</td></tr>)}
            {!(h.worker.tasks as any[]).length && <tr><td className={td} colSpan={6}>{h.worker.needsMigration ? 'Needs migration 0037.' : 'The worker has not reported yet (is pm2 jsk-worker running?).'}</td></tr>}</tbody></table></div></Card>
      </>}
    </div>
  );
}
