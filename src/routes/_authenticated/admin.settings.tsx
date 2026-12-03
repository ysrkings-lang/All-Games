import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type ReactNode } from 'react';
import { adminAnnouncementDelete, adminAnnouncementSave, adminSettingSave, adminSettingsGet } from '@/features/admin/settings.functions';
import { Card, Notice, when } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/admin/settings')({ component: SettingsAdmin });
const area = 'min-h-40 w-full rounded-md border border-input bg-background p-2 text-sm';
const toLocal = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

function SettingsAdmin() {
  const get = useServerFn(adminSettingsGet); const save = useServerFn(adminSettingSave); const saveAnn = useServerFn(adminAnnouncementSave); const delAnn = useServerFn(adminAnnouncementDelete); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => get() });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  const [banners, setBanners] = useState<any[] | null>(null); const [faq, setFaq] = useState<any[] | null>(null); const [editAnn, setEditAnn] = useState<any | null>(null);
  async function run(work: () => Promise<string>) { setBusy(true); setMsg(null); try { setMsg({ ok: true, t: await work() }); await qc.invalidateQueries({ queryKey: ['admin', 'settings'] }); await qc.invalidateQueries({ queryKey: ['public-settings'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Could not save.' }); } finally { setBusy(false); } }
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading settings…</p>;
  if (q.isError || !q.data) return <Notice kind="error">{q.error instanceof Error ? q.error.message : 'Could not load the settings.'}</Notice>;
  const s = q.data.settings; const bl = banners ?? s.banners; const fq = faq ?? s.faq;
  const saveKey = (key: any, value: unknown, label: string) => run(async () => { await save({ data: { key, value } }); return `${label} saved and recorded in the audit log.`; });
  const Box = ({ title, children }: { title: string; children: ReactNode }) => <Card title={title}>{children}</Card>;
  return (
    <div className="space-y-5" data-testid="admin-settings">
      <h1 className="text-xl font-bold">Settings</h1>
      {q.data.needsMigration && <Notice kind="info">Settings are shown with their defaults. Saving them needs migration 0035 (not applied yet).</Notice>}
      {msg && <Notice kind={msg.ok ? 'ok' : 'error'}>{msg.t}</Notice>}
      <Box title="Maintenance mode">
        <form key={JSON.stringify(s.maintenance)} className="space-y-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void saveKey('maintenance', { on: f.get('on') === 'on', message: String(f.get('message') ?? '') }, 'Maintenance mode'); }}>
          <label className="flex items-center gap-2 text-sm"><input name="on" type="checkbox" defaultChecked={s.maintenance.on} className="size-4" />Maintenance mode on (players see the notice; admins still enter)</label>
          <Input name="message" aria-label="Maintenance message" required minLength={3} maxLength={400} defaultValue={s.maintenance.message} className="h-9" /><Button disabled={busy}>Save maintenance</Button></form>
      </Box>
      <Box title="Games on / off">
        <form key={JSON.stringify(s.games)} className="flex flex-wrap items-center gap-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void saveKey('games', { rummy: f.get('rummy') === 'on', teenpatti: f.get('teenpatti') === 'on', aviator: f.get('aviator') === 'on', roulette: f.get('roulette') === 'on' }, 'Game switches'); }}>
          {(['rummy', 'teenpatti', 'aviator', 'roulette'] as const).map((g) => <label key={g} className="flex items-center gap-2 text-sm capitalize"><input name={g} type="checkbox" defaultChecked={s.games[g]} className="size-4" />{g === 'teenpatti' ? 'Teen Patti' : g}</label>)}
          <Button disabled={busy}>Save games</Button></form>
        <p className="mt-2 text-xs text-muted-foreground">A game that is off shows a "paused" notice to players; admins can still open it.</p>
      </Box>
      <Box title="Homepage banners">
        <ul className="space-y-2">{bl.map((b: any, i: number) => <li key={b.id} className="flex flex-wrap items-center gap-2">
          <Input aria-label={`Banner ${i + 1} text`} value={b.text} onChange={(e) => setBanners(bl.map((x: any, j: number) => (j === i ? { ...x, text: e.target.value } : x)))} className="h-8 w-72" /><Input aria-label={`Banner ${i + 1} link`} placeholder="/rummy (optional)" value={b.link ?? ''} onChange={(e) => setBanners(bl.map((x: any, j: number) => (j === i ? { ...x, link: e.target.value } : x)))} className="h-8 w-44" />
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={b.active} onChange={(e) => setBanners(bl.map((x: any, j: number) => (j === i ? { ...x, active: e.target.checked } : x)))} />Show</label><Button size="sm" variant="outline" onClick={() => setBanners(bl.filter((_: any, j: number) => j !== i))}>Remove</Button></li>)}
          {!bl.length && <li className="text-sm text-muted-foreground">No banners.</li>}</ul>
        <div className="mt-3 flex gap-2"><Button size="sm" variant="outline" onClick={() => setBanners([...bl, { id: crypto.randomUUID().slice(0, 8), text: 'New banner', active: true }])}>Add a banner</Button><Button size="sm" disabled={busy} onClick={() => void saveKey('banners', bl.map((b: any) => ({ ...b, link: b.link || undefined })), 'Banners').then(() => setBanners(null))}>Save banners</Button></div>
      </Box>
      <Box title="Announcements (with start and end dates)">
        <ul className="space-y-1 text-sm">{q.data.announcements.map((a: any) => <li key={a.id} className="flex flex-wrap items-center gap-2"><strong>{a.title}</strong><span className="text-muted-foreground">{when(a.starts_at)} → {a.ends_at ? when(a.ends_at) : 'no end'} · {a.active ? 'on' : 'off'}</span><Button size="sm" variant="outline" onClick={() => setEditAnn(a)}>Edit</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { await delAnn({ data: { id: a.id } }); return 'Announcement deleted and recorded in the audit log.'; })}>Delete</Button></li>)}{!q.data.announcements.length && <li className="text-muted-foreground">No announcements.</li>}</ul>
        <form key={editAnn?.id ?? 'new'} className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const ends = String(f.get('ends') ?? ''); void run(async () => { await saveAnn({ data: { ...(editAnn ? { id: editAnn.id } : {}), title: String(f.get('title')), body: String(f.get('body') ?? ''), starts_at: new Date(String(f.get('starts'))).toISOString(), ends_at: ends ? new Date(ends).toISOString() : null, active: f.get('active') === 'on' } }); setEditAnn(null); return 'Announcement saved and recorded in the audit log.'; }); }}>
          <Input name="title" aria-label="Announcement title" required minLength={2} placeholder="Title" defaultValue={editAnn?.title ?? ''} className="h-9" /><Input name="body" aria-label="Announcement text" placeholder="Text" defaultValue={editAnn?.body ?? ''} className="h-9" />
          <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Starts</span><Input name="starts" type="datetime-local" required defaultValue={toLocal(editAnn?.starts_at ?? new Date().toISOString())} aria-label="Starts" className="h-9" /></label>
          <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Ends (optional)</span><Input name="ends" type="datetime-local" defaultValue={toLocal(editAnn?.ends_at ?? null)} aria-label="Ends" className="h-9" /></label>
          <label className="flex items-center gap-2 text-sm"><input name="active" type="checkbox" defaultChecked={editAnn?.active ?? true} className="size-4" />On</label><div className="flex gap-2"><Button disabled={busy}>{editAnn ? 'Save changes' : 'Add announcement'}</Button>{editAnn && <Button type="button" variant="outline" onClick={() => setEditAnn(null)}>Cancel</Button>}</div></form>
      </Box>
      <Box title="FAQ (shown on the FAQ page)">
        <ul className="space-y-3">{fq.map((x: any, i: number) => <li key={i} className="space-y-1"><Input aria-label={`Question ${i + 1}`} value={x.q} onChange={(e) => setFaq(fq.map((y: any, j: number) => (j === i ? { ...y, q: e.target.value } : y)))} className="h-8" /><textarea aria-label={`Answer ${i + 1}`} value={x.a} onChange={(e) => setFaq(fq.map((y: any, j: number) => (j === i ? { ...y, a: e.target.value } : y)))} className={area + ' min-h-20'} /><Button size="sm" variant="outline" onClick={() => setFaq(fq.filter((_: any, j: number) => j !== i))}>Remove</Button></li>)}{!fq.length && <li className="text-sm text-muted-foreground">No questions yet.</li>}</ul>
        <div className="mt-3 flex gap-2"><Button size="sm" variant="outline" onClick={() => setFaq([...fq, { q: 'New question', a: 'Answer' }])}>Add a question</Button><Button size="sm" disabled={busy} onClick={() => void saveKey('faq', fq, 'FAQ').then(() => setFaq(null))}>Save FAQ</Button></div>
      </Box>
      {(['terms', 'privacy'] as const).map((k) => (
        <Box key={k} title={k === 'terms' ? 'Terms and conditions' : 'Privacy policy'}>
          <form key={s[k].text} onSubmit={(e) => { e.preventDefault(); void saveKey(k, { text: String(new FormData(e.currentTarget).get('text') ?? '') }, k === 'terms' ? 'Terms' : 'Privacy policy'); }}>
            <textarea name="text" aria-label={k === 'terms' ? 'Terms text' : 'Privacy text'} defaultValue={s[k].text} className={area} /><Button className="mt-2" disabled={busy}>Save {k === 'terms' ? 'terms' : 'privacy policy'}</Button></form>
        </Box>))}
    </div>
  );
}
