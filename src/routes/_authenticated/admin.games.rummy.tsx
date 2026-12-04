import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { adminRummyInfo } from '@/features/admin/games.functions';
import { operationalAction } from '@/features/results.functions';
import { modeLabel, type Mode } from '@/game/match';
import { Card, Notice, td, th, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AiConfigCard } from '@/components/admin/AiConfigCard';

export const Route = createFileRoute('/_authenticated/admin/games/rummy')({ component: RummyAdmin });

function RummyAdmin() {
  const fn = useServerFn(adminRummyInfo); const act = useServerFn(operationalAction); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'rummy'], queryFn: () => fn(), refetchInterval: 10_000 });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [closing, setClosing] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function close(roomId: string, reason: string) {
    setBusy(true); setMsg(null);
    try { await act({ data: { action: 'close_table', room_id: roomId, reason } }); setMsg({ ok: true, t: 'Room closed and recorded in the audit log. No coins moved.' }); setClosing(null); await qc.invalidateQueries({ queryKey: ['admin'] }); }
    catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Could not close.' }); } finally { setBusy(false); }
  }
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading Rummy…</p>;
  if (q.isError || !q.data) return <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load Rummy.'}</Notice>;
  const d = q.data;
  return (
    <div className="space-y-5" data-testid="admin-rummy">
      <h1 className="text-xl font-bold">Rummy</h1>
      <AiConfigCard />
      <Card title="Rules the game runs on (set in the code, read only here)">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Table levels (coins)</dt><dd className="font-semibold">{d.levels.join(' · ')}</dd></div>
          <div><dt className="text-muted-foreground">Turn speeds</dt><dd className="font-semibold">{d.speeds.map((s: number) => `${s} seconds`).join(' · ')}</dd></div>
          <div><dt className="text-muted-foreground">Coin stakes</dt><dd className="font-semibold">{d.stakes ? `ON: a real loser pays the table level to the real winner; a drop costs ${d.dropCoins} coins; computers never pay or win` : 'OFF: matches are played, no coins move'}</dd></div>
          <div><dt className="text-muted-foreground">Game types</dt><dd className="font-semibold">{d.modes.map((m: Mode) => modeLabel(m)).join(' · ')}</dd></div>
        </dl>
      </Card>
      {msg && <Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice>}
      <Card title={`Live rooms · ${d.rooms.length}`}><div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Code</th><th className={th}>Type</th><th className={th}>Game</th><th className={th}>Level</th><th className={th}>Speed</th><th className={th}>Players</th><th className={th}>Status</th><th className={th}>Created</th><th className={th} /></tr></thead><tbody>
        {d.rooms.map((r: any) => (
          <tr key={r.id} className="border-t" data-testid="rummy-room"><td className={td}>{r.code}</td><td className={td}>{r.kind}</td><td className={td}>{modeLabel(r.mode as Mode)}</td><td className={td}>{r.match_coins}</td><td className={td}>{r.turn_seconds}s</td><td className={td}>{r.players}/{r.capacity}</td><td className={td}>{r.status}</td><td className={td}>{when(r.created_at)}</td>
            <td className={td}>{closing === r.id
              ? <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); void close(r.id, String(new FormData(e.currentTarget).get('reason') ?? '')); }}><Input name="reason" aria-label="Reason to close" required minLength={5} placeholder="Reason" className="h-8 w-40" /><Button size="sm" variant="destructive" disabled={busy}>Close</Button><Button size="sm" type="button" variant="outline" onClick={() => setClosing(null)}>Cancel</Button></form>
              : <Button size="sm" variant="outline" onClick={() => setClosing(r.id)}>Force close</Button>}</td></tr>
        ))}
        {!d.rooms.length && <tr><td className={td} colSpan={9}>No live rooms.</td></tr>}
      </tbody></table></div><p className="mt-2 text-xs text-muted-foreground">Force close only ends the room; no coins move. Chip tables get their reserved chips back first.</p></Card>
    </div>
  );
}
