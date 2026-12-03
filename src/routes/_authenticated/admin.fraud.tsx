import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminFraudList, adminFraudReview } from '@/features/fraud/fraud.functions';
import { RULE_NAMES } from '@/features/fraud/rules';
import { Notice, Pager, td, th, when } from '@/components/admin/ui';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/fraud')({ component: Fraud });
const sel = 'h-10 rounded-md border border-input bg-background px-2 text-sm';
function Fraud() {
  const list = useServerFn(adminFraudList); const review = useServerFn(adminFraudReview); const qc = useQueryClient();
  const [status, setStatus] = useState<'open' | 'ok' | 'suspicious' | 'ban' | 'all'>('open'); const [rule, setRule] = useState(0); const [page, setPage] = useState(0); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [note, setNote] = useState<Record<string, string>>({}); const [openId, setOpenId] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'fraud', status, rule, page], queryFn: () => list({ data: { status, rule, page } }), placeholderData: keepPreviousData }); const d = q.data as any;
  async function decide(id: string, s: 'ok' | 'suspicious' | 'ban' | 'open') {
    setMsg(null); try { await review({ data: { id, status: s, note: note[id] ?? '' } }); setMsg({ ok: true, t: s === 'ban' ? 'The player was suspended.' : 'Saved.' }); await qc.invalidateQueries({ queryKey: ['admin', 'fraud'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Failed.' }); }
  }
  const who = (p: any) => p ? <Link to="/admin/players/$id" params={{ id: p.id }} className="text-primary hover:underline">{p.name} <span className="text-xs text-muted-foreground">{p.customerId}</span></Link> : <span className="text-muted-foreground">–</span>;
  return (
    <div className="space-y-4" data-testid="admin-fraud">
      <h1 className="text-xl font-bold">Fraud flags</h1>
      <Notice kind="info">A flag is only a pointer for you to look at. Nobody is banned automatically. “Ban” suspends the account (audited) and needs a reason.</Notice>
      <div className="flex flex-wrap gap-3">
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Status</span><select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value as any); setPage(0); }}><option value="open">Open</option><option value="ok">OK</option><option value="suspicious">Suspicious</option><option value="ban">Ban</option><option value="all">All</option></select></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Rule</span><select aria-label="Rule" className={sel} value={rule} onChange={(e) => { setRule(Number(e.target.value)); setPage(0); }}><option value={0}>All rules</option>{Object.entries(RULE_NAMES).map(([k, v]) => <option key={k} value={k}>{k}. {v}</option>)}</select></label>
      </div>
      {d?.needsMigration && <Notice kind="info">Needs migration 0037 (not applied yet).</Notice>}{msg && <Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice>}
      <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Rule</th><th className={th}>Player</th><th className={th}>Other</th><th className={th}>Why</th><th className={th}>Status</th><th className={th}>Decide</th></tr></thead>
        <tbody>{(d?.rows ?? []).map((f: any) => <tr key={f.id} className="border-t align-top" data-testid="fraud-row"><td className={td}>{when(f.created_at)}</td><td className={td}>{RULE_NAMES[f.rule]}</td><td className={td}>{who(f.user)}</td><td className={td}>{who(f.other)}</td>
          <td className={`${td} max-w-xs break-words`}>{f.reason}<button className="ml-2 text-xs text-primary underline" onClick={() => setOpenId(openId === f.id ? null : f.id)}>evidence</button>{openId === f.id && <pre className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{JSON.stringify(f.evidence, null, 1)}</pre>}{f.review_note && <p className="text-xs text-muted-foreground">Note: {f.review_note}</p>}</td>
          <td className={td}>{f.status}</td>
          <td className={td}><Input aria-label={`Note for flag ${f.id.slice(0, 6)}`} placeholder="Note / reason" value={note[f.id] ?? ''} onChange={(e) => setNote((n) => ({ ...n, [f.id]: e.target.value }))} className="mb-1 h-8 w-40" maxLength={200} />
            <div className="flex flex-wrap gap-1"><button className="rounded border px-2 py-1 text-xs" onClick={() => void decide(f.id, 'ok')}>OK</button><button className="rounded border px-2 py-1 text-xs" onClick={() => void decide(f.id, 'suspicious')}>Suspicious</button><button className="rounded border border-destructive/60 px-2 py-1 text-xs text-destructive" onClick={() => { if (confirm('Suspend this player?')) void decide(f.id, 'ban'); }}>Ban</button></div></td></tr>)}
          {d && !d.rows.length && <tr><td className={td} colSpan={7}>No flags.</td></tr>}</tbody></table></div>
      {d && <Pager page={page} total={d.total} size={d.pageSize} onPage={setPage} />}
    </div>
  );
}
