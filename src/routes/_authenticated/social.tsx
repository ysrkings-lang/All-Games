import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState, type FormEvent } from 'react';
import { Ban, Check, Flag, MessageCircle, UserMinus, UserPlus, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAccountSession } from '@/features/auth';
import { pageHead } from '@/features/meta';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, avatarIds } from '@/components/social/Avatar';
import { PrivateChat } from '@/components/social/PrivateChat';
import { statusText, isOnline } from '@/features/social/policy';
import { useLivePresence } from '@/features/social/presence';
import { blockPlayer, friendRemove, friendRequest, friendRespond, friendsOverview, recentPlayers, reportPlayer, setMyAvatar, socialSearch, unblockPlayer } from '@/features/social/social.functions';

export const Route = createFileRoute('/_authenticated/social')({ head: () => pageHead('Friends', 'Friends, requests and private chat on JSK Gaming.'), component: Social });
type Person = { id: string; name: string; customerId: string; avatar: string; online?: boolean; activity?: string | null; relation?: string; requestId?: string; lastPlayed?: string };
const tabs = ['friends', 'requests', 'find', 'recent', 'blocked'] as const;

function Social() {
  const { user } = useAccountSession(); const qc = useQueryClient();
  const overviewFn = useServerFn(friendsOverview); const recentFn = useServerFn(recentPlayers); const searchFn = useServerFn(socialSearch);
  const request = useServerFn(friendRequest); const respond = useServerFn(friendRespond); const remove = useServerFn(friendRemove); const block = useServerFn(blockPlayer);
  const unblock = useServerFn(unblockPlayer); const report = useServerFn(reportPlayer); const saveAvatar = useServerFn(setMyAvatar);
  const live = useLivePresence();
  const [tab, setTab] = useState<(typeof tabs)[number]>('friends'); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [found, setFound] = useState<Person[] | null>(null); const [chatWith, setChatWith] = useState<Person | null>(null); const [reporting, setReporting] = useState<Person | null>(null); const [busy, setBusy] = useState(false);
  const ov = useQuery({ queryKey: ['social', 'overview'], queryFn: () => overviewFn(), refetchInterval: 15_000 });
  const recent = useQuery({ queryKey: ['social', 'recent'], queryFn: () => recentFn(), enabled: tab === 'recent' });
  // a request or an answer arrives in realtime
  useEffect(() => {
    if (!user) return; let ch: ReturnType<typeof supabase.channel> | null = null;
    try { ch = supabase.channel(`friends-${user.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => void qc.invalidateQueries({ queryKey: ['social', 'overview'] })).subscribe(); } catch { /* polling still works */ }
    return () => { if (ch) void supabase.removeChannel(ch); };
  }, [user?.id, qc]);
  async function run(work: () => Promise<string | void>) {
    setBusy(true); setMsg(null);
    try { const t = await work(); if (t) setMsg({ ok: true, t }); await qc.invalidateQueries({ queryKey: ['social'] }); }
    catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Something went wrong.' }); } finally { setBusy(false); }
  }
  const withLive = (p: Person): Person => { const l = live.has(p.id); return { ...p, online: p.online || l, activity: (l ? live.get(p.id) : null) ?? p.activity ?? null }; };
  async function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const term = String(new FormData(e.currentTarget).get('term') ?? '').trim(); if (term.length < 2) return;
    setMsg(null); try { setFound((await searchFn({ data: { term } })) as Person[]); } catch (er) { setMsg({ ok: false, t: er instanceof Error ? er.message : 'Search failed.' }); }
  }
  const data = ov.data as any;
  const incoming: Person[] = data?.incoming ?? []; const outgoing: Person[] = data?.outgoing ?? []; const friends: Person[] = (data?.friends ?? []).map(withLive);
  const sub = (p: Person) => <span className="text-xs text-muted-foreground">{p.customerId}</span>;
  const iconBtn = 'inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs hover:bg-muted disabled:opacity-50';
  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-background px-4 py-6 text-foreground" data-testid="social-page">
      <div className="flex items-center justify-between"><Link to="/" className="inline-flex min-h-11 items-center text-sm text-primary">← JSK Gaming</Link><Link to={"/clubs" as any} className="inline-flex min-h-11 items-center text-sm text-primary">Clubs →</Link></div>
      <h1 className="mt-3 text-2xl font-bold">Friends</h1>
      {data?.needsMigration && <p className="mt-3 rounded-md border px-3 py-2 text-sm text-muted-foreground" data-testid="social-needs-migration">Friends are not open yet.</p>}
      {data && !data.needsMigration && (
        <div className="mt-3 flex items-center gap-3"><Avatar id={data.me?.avatar} size={44} />
          <div className="min-w-0 text-sm"><p className="font-semibold">{data.me?.name}</p>{sub(data.me)}</div>
          <div className="ml-auto flex flex-wrap gap-1" aria-label="Choose an avatar">{avatarIds.map((a) => <button key={a} type="button" aria-label={`Avatar ${a}`} className={`grid min-h-11 min-w-11 place-items-center rounded-full ${data.me?.avatar === a ? 'ring-2 ring-primary' : ''}`} onClick={() => void run(async () => { await saveAvatar({ data: { avatar: a } }); })}><Avatar id={a} size={24} /></button>)}</div>
        </div>)}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-3 rounded-md border px-3 py-2 text-sm ${msg.ok ? 'border-emerald-500/50 text-emerald-400' : 'border-destructive/50 text-destructive'}`}>{msg.t}</p>}
      <div role="tablist" className="mt-4 flex gap-1 overflow-x-auto border-b">
        {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`whitespace-nowrap px-3 py-2 text-sm capitalize ${tab === t ? 'border-b-2 border-primary font-semibold' : 'text-muted-foreground'}`}>{t === 'requests' ? `Requests${incoming.length ? ` (${incoming.length})` : ''}` : t}</button>)}
      </div>

      {tab === 'friends' && <ul className="mt-3 space-y-2" data-testid="friends-list">
        {friends.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-lg border p-2" data-testid="friend-row">
            <Avatar id={p.avatar} online={isOnline(null, 0, p.online)} />
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p><p className="text-xs text-muted-foreground" data-testid="friend-status">{statusText(!!p.online, p.activity as any)} · {p.customerId}</p></div>
            <button className={iconBtn} aria-label={`Chat with ${p.name}`} onClick={() => setChatWith(p)}><MessageCircle className="h-4 w-4" />Chat</button>
            <button className={iconBtn} aria-label={`Remove ${p.name}`} disabled={busy} onClick={() => void run(async () => { await remove({ data: { userId: p.id } }); return 'Removed.'; })}><UserMinus className="h-4 w-4" /></button>
            <button className={iconBtn} aria-label={`Block ${p.name}`} disabled={busy} onClick={() => void run(async () => { await block({ data: { userId: p.id } }); return `${p.name} is blocked.`; })}><Ban className="h-4 w-4" /></button>
          </li>))}
        {data && !data.needsMigration && !friends.length && <li className="text-sm text-muted-foreground">No friends yet. Use <b>Find</b> to add one by customer ID or name.</li>}
      </ul>}

      {tab === 'requests' && <div className="mt-3 space-y-4">
        <section><h2 className="text-sm font-semibold">Received</h2><ul className="mt-2 space-y-2" data-testid="incoming-list">
          {incoming.map((p) => <li key={p.requestId} className="flex items-center gap-3 rounded-lg border p-2"><Avatar id={p.avatar} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p>{sub(p)}</div>
            <button className={iconBtn} aria-label={`Accept ${p.name}`} disabled={busy} onClick={() => void run(async () => { await respond({ data: { requestId: p.requestId!, accept: true } }); return 'You are now friends.'; })}><Check className="h-4 w-4" />Accept</button>
            <button className={iconBtn} aria-label={`Decline ${p.name}`} disabled={busy} onClick={() => void run(async () => { await respond({ data: { requestId: p.requestId!, accept: false } }); })}><X className="h-4 w-4" />Decline</button></li>)}
          {!incoming.length && <li className="text-sm text-muted-foreground">No requests waiting.</li>}</ul></section>
        <section><h2 className="text-sm font-semibold">Sent ({outgoing.length}/{data?.limits?.pendingSent ?? 20})</h2><ul className="mt-2 space-y-2" data-testid="outgoing-list">
          {outgoing.map((p) => <li key={p.requestId} className="flex items-center gap-3 rounded-lg border p-2"><Avatar id={p.avatar} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p>{sub(p)}</div>
            <button className={iconBtn} aria-label={`Cancel request to ${p.name}`} disabled={busy} onClick={() => void run(async () => { await remove({ data: { userId: p.id } }); return 'Request cancelled.'; })}>Cancel</button></li>)}
          {!outgoing.length && <li className="text-sm text-muted-foreground">Nothing sent.</li>}</ul></section>
      </div>}

      {tab === 'find' && <div className="mt-3">
        <form onSubmit={search} className="flex gap-2"><Input name="term" aria-label="Customer ID or name" placeholder="Customer ID (YG123456) or name" minLength={2} maxLength={40} required /><Button type="submit">Search</Button></form>
        <ul className="mt-3 space-y-2" data-testid="search-results">
          {(found ?? []).map((p) => <li key={p.id} className="flex items-center gap-3 rounded-lg border p-2"><Avatar id={p.avatar} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p>{sub(p)}</div>
            {p.relation === 'none' && <button className={iconBtn} aria-label={`Add ${p.name}`} disabled={busy} onClick={() => void run(async () => { const r = await request({ data: { userId: p.id } }); setFound((f) => (f ?? []).map((x) => (x.id === p.id ? { ...x, relation: r.result === 'accepted' ? 'friend' : 'sent' } : x))); return r.result === 'accepted' ? 'You are now friends.' : 'Request sent.'; })}><UserPlus className="h-4 w-4" />Add</button>}
            {p.relation === 'sent' && <span className="text-xs text-muted-foreground">Request sent</span>}{p.relation === 'received' && <span className="text-xs text-muted-foreground">Asked you: see Requests</span>}{p.relation === 'friend' && <span className="text-xs text-muted-foreground">Friend</span>}
          </li>)}
          {found && !found.length && <li className="text-sm text-muted-foreground">Nobody found.</li>}</ul></div>}

      {tab === 'recent' && <ul className="mt-3 space-y-2" data-testid="recent-list">
        {((recent.data as Person[] | undefined) ?? []).map((p) => <li key={p.id} className="flex items-center gap-3 rounded-lg border p-2"><Avatar id={p.avatar} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.customerId} · {p.lastPlayed ? new Date(p.lastPlayed).toLocaleDateString('en-IN') : ''}</p></div>
          <button className={iconBtn} aria-label={`Add ${p.name}`} disabled={busy} onClick={() => void run(async () => { await request({ data: { userId: p.id } }); return 'Request sent.'; })}><UserPlus className="h-4 w-4" />Add</button>
          <button className={iconBtn} aria-label={`Report ${p.name}`} onClick={() => setReporting(p)}><Flag className="h-4 w-4" /></button>
          <button className={iconBtn} aria-label={`Block ${p.name}`} disabled={busy} onClick={() => void run(async () => { await block({ data: { userId: p.id } }); return `${p.name} is blocked.`; })}><Ban className="h-4 w-4" /></button></li>)}
        {recent.data && !(recent.data as any[]).length && <li className="text-sm text-muted-foreground">Nobody from the last 30 days yet.</li>}</ul>}

      {tab === 'blocked' && <ul className="mt-3 space-y-2" data-testid="blocked-list">
        {((data?.blocked ?? []) as Person[]).map((p) => <li key={p.id} className="flex items-center gap-3 rounded-lg border p-2"><Avatar id={p.avatar} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p>{sub(p)}</div>
          <button className={iconBtn} disabled={busy} onClick={() => void run(async () => { await unblock({ data: { userId: p.id } }); return 'Unblocked.'; })}>Unblock</button></li>)}
        {!(data?.blocked ?? []).length && <li className="text-sm text-muted-foreground">You have not blocked anyone.</li>}</ul>}

      {tab === 'friends' && friends.length > 0 && <p className="mt-3 text-xs text-muted-foreground">To report a friend, open Recent. Their chat can also be reported from the chat window.</p>}
      {reporting && <ReportBox person={reporting} onClose={() => setReporting(null)} onSend={(reason) => run(async () => { await report({ data: { userId: reporting.id, reason } }); setReporting(null); return 'Thank you. The report went to the admin.'; })} />}
      {chatWith && <PrivateChat friend={chatWith} onClose={() => setChatWith(null)} />}
    </main>
  );
}
function ReportBox({ person, onClose, onSend }: { person: Person; onClose: () => void; onSend: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  return (
    <div role="dialog" aria-label={`Report ${person.name}`} className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <form className="w-full max-w-sm space-y-3 rounded-xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); void onSend(reason); }}>
        <h2 className="font-semibold">Report {person.name}</h2><textarea aria-label="Reason" required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-24 w-full rounded-md border bg-background p-2 text-sm" placeholder="What happened?" />
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button>Send report</Button></div>
      </form>
    </div>
  );
}
