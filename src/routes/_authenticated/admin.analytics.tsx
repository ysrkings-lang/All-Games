import { createFileRoute } from '@tanstack/react-router';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminAnalytics, adminAnalyticsCoins, adminAnalyticsPayments } from '@/features/analytics/analytics.functions';
import { GAMES, fmtSeconds, toCsv, type Preset } from '@/features/analytics/compute';
import { BarChart, Card, Notice, Stat, td, th } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/analytics')({ component: Analytics });
const NAME: Record<string, string> = { rummy: 'Rummy', teenpatti: 'Teen Patti', aviator: 'Aviator', roulette: 'Roulette' };
function download(name: string, header: string[], rows: (string | number | null)[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(header, rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
const CsvBtn = ({ name, header, rows }: { name: string; header: string[]; rows: (string | number | null)[][] }) => <Button type="button" variant="outline" size="sm" aria-label={`Export ${name} as CSV`} onClick={() => download(`${name}.csv`, header, rows)}>Export CSV</Button>;

function Analytics() {
  const overviewFn = useServerFn(adminAnalytics); const coinsFn = useServerFn(adminAnalyticsCoins); const payFn = useServerFn(adminAnalyticsPayments);
  const [tab, setTab] = useState<'activity' | 'coins' | 'payments'>('activity'); const [preset, setPreset] = useState<Preset>('7d');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const input = { preset, ...(preset === 'custom' ? { from, to } : {}) }; const ready = preset !== 'custom' || (!!from && !!to);
  const act = useQuery({ queryKey: ['admin', 'an', 'act', input], queryFn: () => overviewFn({ data: input }), enabled: ready && tab === 'activity', placeholderData: keepPreviousData });
  const coins = useQuery({ queryKey: ['admin', 'an', 'coins', input], queryFn: () => coinsFn({ data: input }), enabled: ready && tab === 'coins', placeholderData: keepPreviousData });
  const pay = useQuery({ queryKey: ['admin', 'an', 'pay', input], queryFn: () => payFn({ data: input }), enabled: ready && tab === 'payments', placeholderData: keepPreviousData });
  const o = (act.data as any)?.overview; const c = (coins.data as any)?.coins; const p = pay.data as any;
  const tabBtn = (t: typeof tab, label: string) => <button role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`whitespace-nowrap px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-primary font-semibold' : 'text-muted-foreground'}`}>{label}</button>;
  return (
    <div className="space-y-4" data-testid="admin-analytics">
      <h1 className="text-xl font-bold">Analytics</h1>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Period</span>
          <select aria-label="Period" value={preset} onChange={(e) => setPreset(e.target.value as Preset)} className="h-10 rounded-md border border-input bg-background px-2 text-sm"><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="custom">Custom</option></select></label>
        {preset === 'custom' && <><label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">From</span><Input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">To</span><Input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></>}
        <p className="text-xs text-muted-foreground">Days are UTC. At most 180 days.</p>
      </div>
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b">{tabBtn('activity', 'Activity')}{tabBtn('coins', 'Coins (virtual)')}{tabBtn('payments', 'Payments (₹)')}</div>

      {tab === 'activity' && <>
        {(act.error || (act.data as any)?.error) && <Notice kind="error">{(act.error as Error | null)?.message ?? (act.data as any).error}</Notice>}
        {(act.data as any)?.needsMigration && <Notice kind="info">Analytics needs migration 0037 (not applied yet). Until then there is nothing to show.</Notice>}
        {(act.data as any)?.capped && <Notice kind="info">Very many events: only the first part of the period is counted.</Notice>}
        {o && <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="an-cards">
            <Stat label="Daily active (last day)" value={o.dau} hint={`average ${o.avgDau} a day`} testId="an-dau" /><Stat label="Monthly active (30 days)" value={o.mau} testId="an-mau" />
            <Stat label="New registrations" value={o.newRegistrations} /><Stat label="Returning players" value={o.returning} />
            <Stat label="Average session" value={fmtSeconds(o.avgSessionSeconds)} hint={`${o.sessions} sessions`} /><Stat label="Match completion" value={o.completionRate === null ? '–' : `${o.completionRate}%`} />
            <Stat label="Abandoned games / errors" value={`${o.abandonedGames} / ${o.errors}`} /><Stat label="Peak players online" value={o.peakConcurrent} hint="sampled every minute" />
          </div>
          <Card title="Active players per day"><div className="mb-2 flex justify-end"><CsvBtn name="active-players" header={['day', 'active', 'new_registrations', 'peak_online']} rows={o.days.map((d: string, i: number) => [d, o.dauSeries[i], o.newSeries[i], o.peakSeries[i]])} /></div>
            <BarChart days={o.days} series={[{ name: 'Active', color: '#e8b84a', values: o.dauSeries }, { name: 'New', color: '#3b82f6', values: o.newSeries }]} /></Card>
          <Card title="Activity by game"><div className="mb-2 flex justify-end"><CsvBtn name="game-activity" header={['game', 'starts', 'completed', 'abandoned', 'players']} rows={GAMES.map((g) => [NAME[g]!, o.games[g].starts, o.games[g].completed, o.games[g].abandoned, o.games[g].players])} /></div>
            <table className="w-full"><thead><tr><th className={th}>Game</th><th className={th}>Started</th><th className={th}>Completed</th><th className={th}>Abandoned</th><th className={th}>Players</th></tr></thead>
              <tbody>{GAMES.map((g) => <tr key={g} className="border-t"><td className={td}>{NAME[g]}</td><td className={td}>{o.games[g].starts}</td><td className={td}>{o.games[g].completed}</td><td className={td}>{o.games[g].abandoned}</td><td className={td}>{o.games[g].players}</td></tr>)}</tbody></table></Card>
        </>}
      </>}

      {tab === 'coins' && <>
        <Notice kind="info">Virtual coins only. Rupee payments are on the Payments (₹) tab and are never added to these numbers.</Notice>
        {c && <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3" data-testid="coin-cards">
            <Stat label="Coins issued" value={c.issued.total.toLocaleString()} /><Stat label="Welcome" value={c.issued.welcome.toLocaleString()} /><Stat label="Rewards" value={c.issued.reward.toLocaleString()} />
            <Stat label="Top-ups" value={c.issued.topup.toLocaleString()} /><Stat label="Bought coins" value={c.issued.purchase.toLocaleString()} hint="amount in ₹ is on the Payments tab" /><Stat label="Admin adjustments" value={c.issued.admin.toLocaleString()} />
          </div>
          <Card title="Coins issued per day"><div className="mb-2 flex justify-end"><CsvBtn name="coins-issued" header={['day', 'coins_issued']} rows={c.days.map((d: string, i: number) => [d, c.issuedSeries[i]])} /></div><BarChart days={c.days} series={[{ name: 'Coins issued', color: '#10b981', values: c.issuedSeries }]} /></Card>
          <Card title="Coins won and lost by game"><div className="mb-2 flex justify-end"><CsvBtn name="coins-by-game" header={['game', 'coins_won', 'coins_lost', 'net']} rows={GAMES.map((g) => [NAME[g]!, c.games[g].won, c.games[g].lost, c.games[g].net])} /></div>
            <table className="w-full"><thead><tr><th className={th}>Game</th><th className={th}>Won</th><th className={th}>Lost / staked</th><th className={th}>Net for players</th></tr></thead>
              <tbody>{GAMES.map((g) => <tr key={g} className="border-t"><td className={td}>{NAME[g]}</td><td className={td}>{c.games[g].won.toLocaleString()}</td><td className={td}>{c.games[g].lost.toLocaleString()}</td><td className={td}>{c.games[g].net.toLocaleString()}</td></tr>)}</tbody></table></Card>
        </>}
        {(coins.data as any)?.error && <Notice kind="error">{(coins.data as any).error}</Notice>}
      </>}

      {tab === 'payments' && <>
        {p?.disabled && <Notice kind="info">Deposits are switched off, so there are no payment statistics.</Notice>}
        {p?.error && <Notice kind="error">{p.error}</Notice>}
        {p?.rupees && <>
          <Notice kind="info">Indian rupees only (payment_requests and withdrawal_requests). Virtual coins are on the Coins tab.</Notice>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="rupee-cards">
            <Stat label="Deposits paid" value={`₹${p.rupees.deposits.paidRupees.toLocaleString('en-IN')}`} hint={`${p.rupees.deposits.paidCount} payments`} /><Stat label="Pending / failed" value={`${p.rupees.deposits.pendingCount} / ${p.rupees.deposits.failedCount}`} />
            <Stat label="Refunded" value={`₹${p.rupees.deposits.refundedRupees.toLocaleString('en-IN')}`} />
            {p.withdrawalsOn && <><Stat label="Withdrawals paid" value={`₹${p.rupees.withdrawals.paidRupees.toLocaleString('en-IN')}`} hint={`${p.rupees.withdrawals.paidCount} payouts`} /><Stat label="Withdrawals waiting" value={`₹${p.rupees.withdrawals.pendingRupees.toLocaleString('en-IN')}`} hint={`${p.rupees.withdrawals.pendingCount} requests`} /><Stat label="Rejected" value={p.rupees.withdrawals.rejectedCount} /></>}
          </div>
          <Card title="Deposits paid per day (₹)"><div className="mb-2 flex justify-end"><CsvBtn name="deposits-rupees" header={['day', 'rupees_paid']} rows={p.rupees.days.map((d: string, i: number) => [d, p.rupees.paidSeries[i]])} /></div><BarChart days={p.rupees.days} series={[{ name: '₹ paid', color: '#f59e0b', values: p.rupees.paidSeries }]} /></Card>
        </>}
      </>}
    </div>
  );
}
