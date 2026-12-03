import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { adminChatWordAdd, adminChatWordRemove, adminChatWordsGet, adminClubsList } from '@/features/admin/social.functions';
import { Card, Notice } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/social')({ component: AdminSocial });
function AdminSocial() {
  const get = useServerFn(adminChatWordsGet); const add = useServerFn(adminChatWordAdd); const del = useServerFn(adminChatWordRemove); const qc = useQueryClient();
  const clubsFn = useServerFn(adminClubsList); const clubs = useQuery({ queryKey: ['admin', 'clubs'], queryFn: () => clubsFn() });
  const q = useQuery({ queryKey: ['admin', 'chat-words'], queryFn: () => get() });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  async function run(work: () => Promise<unknown>, ok: string) { setMsg(null); try { await work(); setMsg({ ok: true, t: ok }); await qc.invalidateQueries({ queryKey: ['admin', 'chat-words'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Failed.' }); } }
  function onAdd(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = e.currentTarget; const word = String(new FormData(f).get('word') ?? ''); void run(async () => { await add({ data: { word } }); f.reset(); }, 'Word added.'); }
  return (
    <div className="space-y-4" data-testid="admin-social">
      <h1 className="text-xl font-bold">Social</h1>
      {q.data?.needsMigration && <Notice kind="info">The editable list needs migration 0036 (not applied yet). The built-in list is in use.</Notice>}
      {msg && <Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice>}
      <Card title="Chat bad-word list">
        <p className="mb-3 text-sm text-muted-foreground">Listed words are replaced by stars in table, private and club chat. Whole words only, any capitals.</p>
        <form onSubmit={onAdd} className="mb-3 flex gap-2"><Input name="word" aria-label="New word" required minLength={2} maxLength={30} className="max-w-xs" /><Button disabled={!!q.data?.needsMigration}>Add</Button></form>
        <ul className="flex flex-wrap gap-2" data-testid="word-list">{(q.data?.words ?? []).map((w: string) => <li key={w} className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm">{w}{!q.data?.needsMigration && <button aria-label={`Remove ${w}`} className="text-muted-foreground hover:text-destructive" onClick={() => void run(() => del({ data: { word: w } }), 'Word removed.')}>×</button>}</li>)}</ul>
      </Card>
      <Card title={`Clubs (${clubs.data?.clubs?.length ?? 0})`}><ul className="space-y-1 text-sm" data-testid="admin-clubs">{(clubs.data?.clubs ?? []).map((c: any) => <li key={c.id}>{c.name} · {c.members}/{c.max_members} members · {c.join_mode === 'public' ? 'public' : 'invite only'}</li>)}{!(clubs.data?.clubs ?? []).length && <li className="text-muted-foreground">No clubs yet.</li>}</ul></Card>
      <Card title="Reported messages and players"><p className="text-sm">Chat and player reports arrive in the <Link to="/admin/support" className="text-primary underline">Support inbox</Link> (Reports section), next to the other player reports.</p></Card>
    </div>
  );
}
