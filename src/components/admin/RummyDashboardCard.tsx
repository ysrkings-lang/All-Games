import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminRummyComputers, adminRummyDashboard } from '@/features/admin/rummy-ai.functions';
import { Card, Notice, Stat, num, td, th, when } from '@/components/admin/ui';

const sign = (n: number) => `${n >= 0 ? '+' : '−'}${num(Math.abs(n))}`;
/** Admin > Wallet: the Rummy report — people and computers apart, totals, daily / weekly / monthly, and every match with its transactions (migration 0045). Refreshes every 5 seconds. */
export function RummyDashboardCard() {
  const fn = useServerFn(adminRummyDashboard);
  const q = useQuery({ queryKey: ['admin', 'rummy-dashboard'], queryFn: () => fn(), refetchInterval: 5_000 });
  const computersFn = useServerFn(adminRummyComputers);
  const computers = useQuery({ queryKey: ['admin', 'rummy-computers'], queryFn: () => computersFn(), refetchInterval: 15_000 });
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  const d = q.data;
  return (
    <Card title="Rummy report (people and computers)" testId="rummy-dashboard">
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {q.isSuccess && !d && <Notice kind="error">The report needs migration 0045 (not applied yet).</Notice>}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Human players" value={num(d.totals.humanPlayers)} testId="rd-humans" />
            <Stat label="Computer opponents" value={num(d.ai.opponents)} hint="different names" testId="rd-ai" />
            <Stat label="Games played" value={num(d.totals.games)} testId="rd-games" />
            <Stat label="Platform reserve net" value={sign(d.totals.reserveNet)} hint={`fees ${num(d.totals.fees)}`} testId="rd-reserve-net" />
            <Stat label="Human wins / losses" value={`${num(d.totals.humanWins)} / ${num(d.totals.humanLosses)}`} testId="rd-hw" />
            <Stat label="AI wins / losses" value={`${num(d.ai.wins)} / ${num(d.ai.losses)}`} testId="rd-aw" />
            <Stat label="Human wallet credits" value={num(d.totals.humanCredits)} hint="paid to winners" testId="rd-credits" />
            <Stat label="Human wallet debits" value={num(d.totals.humanDebits)} hint="paid in by losers" testId="rd-debits" />
            <Stat label="AI ledger: won / lost" value={`${num(d.ai.won)} / ${num(d.ai.lost)}`} hint="virtual, no wallet" testId="rd-ai-totals" />
          </div>
          <div className="mt-4 flex gap-2 text-sm">{(['day', 'week', 'month'] as const).map((p) => <button key={p} type="button" onClick={() => setPeriod(p)} aria-pressed={period === p} className={`rounded border px-3 py-1 ${period === p ? 'border-primary text-primary' : 'border-border'}`}>{p === 'day' ? 'Daily' : p === 'week' ? 'Weekly' : 'Monthly'}</button>)}</div>
          <div className="mt-2 overflow-x-auto"><table className="w-full" data-testid="rd-report"><thead><tr><th className={th}>Period starting</th><th className={th}>Games</th><th className={th}>Human credits</th><th className={th}>Human debits</th><th className={th}>Reserve net</th><th className={th}>AI won</th><th className={th}>AI lost</th></tr></thead>
            <tbody>{d.reports[period].map((r) => <tr key={r.period} className="border-t border-border"><td className={td}>{r.period}</td><td className={td}>{num(r.games)}</td><td className={td}>{num(r.humanCredits)}</td><td className={td}>{num(r.humanDebits)}</td><td className={td}>{sign(r.reserveNet)}</td><td className={td}>{num(r.aiWon)}</td><td className={td}>{num(r.aiLost)}</td></tr>)}{d.reports[period].length === 0 && <tr><td className={td} colSpan={7}>Nothing yet.</td></tr>}</tbody></table></div>
          <h3 className="mt-5 text-sm font-semibold">Each computer player</h3>
          <div className="mt-1 overflow-x-auto"><table className="w-full" data-testid="rd-computers"><thead><tr><th className={th}>Computer</th><th className={th}>Matches</th><th className={th}>Wins</th><th className={th}>Losses</th><th className={th}>Won</th><th className={th}>Lost</th><th className={th}>Net</th></tr></thead>
            <tbody>{(computers.data ?? []).map((c) => <tr key={c.name} className="border-t border-border" data-testid="rd-computer-row"><td className={td}>{c.name} (AI)</td><td className={td}>{num(c.matches)}</td><td className={td}>{num(c.wins)}</td><td className={td}>{num(c.losses)}</td><td className={td}>{num(c.won)}</td><td className={td}>{num(c.lost)}</td><td className={td}>{sign(c.net)}</td></tr>)}{(computers.data ?? []).length === 0 && <tr><td className={td} colSpan={7}>No computer has played yet.</td></tr>}</tbody></table></div>
          <h3 className="mt-5 text-sm font-semibold">Match-wise transactions (last 50)</h3>
          <div className="mt-1 overflow-x-auto"><table className="w-full" data-testid="rd-matches"><thead><tr><th className={th}>When</th><th className={th}>Game ID</th><th className={th}>People (transaction)</th><th className={th}>Computers (AI ledger)</th><th className={th}>Reserve</th></tr></thead>
            <tbody>{d.matches.map((m) => <tr key={m.txId} className="border-t border-border">
              <td className={td}>{when(m.at)}</td><td className={`${td} font-mono text-xs`}>{m.gameId.slice(0, 8)}</td>
              <td className={td}>{m.humans.map((h) => <div key={h.txId}>{h.name} · {h.result} {sign(h.amount)} <span className="font-mono text-xs text-muted-foreground">{h.txId.slice(0, 8)}</span></div>)}</td>
              <td className={td}>{m.ai.length === 0 ? '–' : m.ai.map((a) => <div key={a.txId}>{a.name} (AI) · {a.result} {sign(a.amount)} <span className="font-mono text-xs text-muted-foreground">{a.txId.slice(0, 8)}</span></div>)}</td>
              <td className={td}>{sign(m.reserveNet)}</td></tr>)}{d.matches.length === 0 && <tr><td className={td} colSpan={5}>No matches yet.</td></tr>}</tbody></table></div>
        </>
      )}
    </Card>
  );
}
