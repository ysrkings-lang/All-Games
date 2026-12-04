import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState } from 'react';
import { adminAiConfigGet, adminAiConfigSet } from '@/features/admin/rummy-ai.functions';
import { DEFAULT_AI_CONFIG, type AiConfig } from '@/game/ai-config';
import { Card, Notice } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const SELECT = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
/** Admin > Rummy: the computer opponents. A saved change applies to matches that start afterwards; running games keep what they started with. */
export function AiConfigCard() {
  const get = useServerFn(adminAiConfigGet); const set = useServerFn(adminAiConfigSet); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'ai-config'], queryFn: () => get() });
  const [c, setC] = useState<AiConfig>(DEFAULT_AI_CONFIG); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data) setC(q.data.config); }, [q.data]);
  const num = (k: keyof AiConfig) => (e: React.ChangeEvent<HTMLInputElement>) => setC({ ...c, [k]: Number(e.target.value) });
  async function save() {
    setBusy(true); setMsg(null);
    try { setC(await set({ data: c })); setMsg({ ok: true, t: 'Saved and written to the audit log. Games that are running now are not changed; the next match uses these settings.' }); await qc.invalidateQueries({ queryKey: ['admin', 'ai-config'] }); }
    catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Could not save.' }); } finally { setBusy(false); }
  }
  return (
    <Card title="Computer opponents" testId="ai-config">
      {q.data && !q.data.ready && <Notice kind="error">These settings need migration 0045 (not applied yet). Until then the built-in defaults are used.</Notice>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid="ai-enabled" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} /> Computer players may join tables</label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Most computers at one table (0–5)</span><Input type="number" min={0} max={5} value={c.maxAi} onChange={num('maxAi')} aria-label="Most computers per table" className="h-9 w-28" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">People needed before computers may join (1–5)</span><Input type="number" min={1} max={5} value={c.minHumans} onChange={num('minHumans')} aria-label="Minimum people" className="h-9 w-28" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Difficulty</span><select className={SELECT} value={c.difficulty} onChange={(e) => setC({ ...c, difficulty: e.target.value as AiConfig['difficulty'] })} aria-label="Difficulty"><option value="mixed">Mixed (each computer different)</option><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Playing style</span><select className={SELECT} value={c.strategy} onChange={(e) => setC({ ...c, strategy: e.target.value as AiConfig['strategy'] })} aria-label="Playing style"><option value="mixed">Mixed</option><option value="conservative">Conservative</option><option value="balanced">Balanced</option><option value="aggressive">Aggressive</option></select></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Online table waits for people (seconds, 5–120)</span><Input type="number" min={5} max={120} value={c.waitSeconds} onChange={num('waitSeconds')} aria-label="Wait seconds" className="h-9 w-28" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Fastest reaction (ms)</span><Input type="number" min={500} max={20000} value={c.reactionMinMs} onChange={num('reactionMinMs')} aria-label="Fastest reaction" className="h-9 w-28" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Slowest reaction (ms)</span><Input type="number" min={500} max={30000} value={c.reactionMaxMs} onChange={num('reactionMaxMs')} aria-label="Slowest reaction" className="h-9 w-28" /></label>
      </div>
      <div className="mt-3 flex items-center gap-3"><Button onClick={() => void save()} disabled={busy || !q.data}>Save settings</Button><span className="text-xs text-muted-foreground">Computers always play by the same rules and never see anyone else's cards. They are marked AI and named in the table list.</span></div>
      {msg && <div className="mt-2"><Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice></div>}
    </Card>
  );
}
