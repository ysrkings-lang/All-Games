import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState, type FormEvent } from 'react';
import { Flag, Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAccountSession } from '@/features/auth';
import { pageHead } from '@/features/meta';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar } from '@/components/social/Avatar';
import { ClubLogo } from '@/components/social/clubUi';
import { LIMITS, canAnswerRequests, canKick, canTransfer, statusText } from '@/features/social/policy';
import { useLivePresence } from '@/features/social/presence';
import { invitableFriends } from '@/features/social/invites.functions';
import { reportMessage } from '@/features/social/chat.functions';
import { tournamentRegistration } from '@/features/tournaments.functions';
import { clubCompetitionCreate, clubDetail, clubInvite, clubJoin, clubKick, clubLeave, clubRequestRespond, clubSendMessage, clubSetRole, clubTransfer } from '@/features/social/clubs.functions';

export const Route = createFileRoute('/_authenticated/clubs/$id')({ head: () => pageHead('Club', 'A JSK club.'), component: ClubPage });
const sel = 'h-10 w-full rounded-md border border-input bg-background px-2 text-sm';
const btn = 'rounded border px-2 py-1 text-xs hover:bg-muted';
function ClubPage() {
  const { id } = Route.useParams(); const { user } = useAccountSession(); const qc = useQueryClient(); const navigate = useNavigate(); const live = useLivePresence();
  const detail = useServerFn(clubDetail); const join = useServerFn(clubJoin); const leave = useServerFn(clubLeave); const kick = useServerFn(clubKick); const role = useServerFn(clubSetRole); const transfer = useServerFn(clubTransfer);
  const answer = useServerFn(clubRequestRespond); const invite = useServerFn(clubInvite); const friendsFn = useServerFn(invitableFriends); const sendMsg = useServerFn(clubSendMessage); const flag = useServerFn(reportMessage);
  const compete = useServerFn(clubCompetitionCreate); const register = useServerFn(tournamentRegistration);
  const key = ['clubs', 'detail', id]; const q = useQuery({ queryKey: key, queryFn: () => detail({ data: { clubId: id } }), refetchInterval: 15_000 });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [text, setText] = useState(''); const [showInvite, setShowInvite] = useState(false);
  const friends = useQuery({ queryKey: ['social', 'invitable'], queryFn: () => friendsFn(), enabled: showInvite });
  useEffect(() => {
    let ch: ReturnType<typeof supabase.channel> | null = null;
    try { ch = supabase.channel(`club-${id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'club_messages', filter: `club_id=eq.${id}` }, () => void qc.invalidateQueries({ queryKey: key })).subscribe(); } catch { /* polling */ }
    return () => { if (ch) void supabase.removeChannel(ch); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function run(work: () => Promise<string | void>) { setMsg(null); try { const t = await work(); if (t) setMsg({ ok: true, t }); await qc.invalidateQueries({ queryKey: ['clubs'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Something went wrong.' }); } }
  const d = q.data as any; const mine = d?.myRole as 'owner' | 'admin' | 'member' | null | undefined;
  function post(e: FormEvent) { e.preventDefault(); const body = text.trim(); if (!body) return; void run(async () => { await sendMsg({ data: { clubId: id, body } }); setText(''); }); }
  function onCompete(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = e.currentTarget; const v = new FormData(f);
    void run(async () => { await compete({ data: { clubId: id, title: String(v.get('title')), mode: Number(v.get('mode')), capacity: Number(v.get('capacity')), seats: Number(v.get('seats')), turnSeconds: Number(v.get('speed')), startsAt: String(v.get('startsAt')) } }); f.reset(); return 'Competition created. Members were told.'; });
  }
  if (q.isError) return <main className="mx-auto max-w-2xl px-4 py-10"><p role="alert">{q.error instanceof Error ? q.error.message : 'Club not found.'}</p><Link to="/clubs" className="text-primary">← Clubs</Link></main>;
  if (!d) return <main className="mx-auto max-w-2xl px-4 py-10 text-sm text-muted-foreground">Loading…</main>;
  const c = d.club;
  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-background px-4 py-6 text-foreground" data-testid="club-page">
      <Link to="/clubs" className="text-sm text-primary">← Clubs</Link>
      <div className="mt-3 flex items-center gap-3"><ClubLogo logo={c.logo} size={52} /><div className="min-w-0"><h1 className="truncate text-2xl font-bold" data-testid="club-name">{c.name}</h1><p className="text-xs text-muted-foreground">{c.members}/{c.max_members} members · {c.join_mode === 'public' ? 'public' : 'invite only'}</p></div></div>
      {c.description && <p className="mt-2 text-sm text-muted-foreground">{c.description}</p>}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-3 rounded-md border px-3 py-2 text-sm ${msg.ok ? 'border-emerald-500/50 text-emerald-400' : 'border-destructive/50 text-destructive'}`}>{msg.t}</p>}
      {!mine && <div className="mt-4">{d.asked ? <p className="text-sm text-muted-foreground">You asked to join. The owner will answer.</p> : <Button onClick={() => void run(async () => { const r = await join({ data: { clubId: id } }); return r.result === 'joined' ? 'You joined the club.' : 'Request sent to the club owner.'; })}>{c.join_mode === 'public' ? 'Join club' : 'Ask to join'}</Button>}</div>}
      {mine && (<>
        <p className="mt-2 text-sm">This week: <b data-testid="club-week-wins">{d.weekWins}</b> wins by the members</p>
        <section className="mt-5"><h2 className="font-semibold">Members</h2>
          <ul className="mt-2 space-y-2" data-testid="club-members">{(d.members as any[]).map((m) => { const l = live.has(m.id); const online = m.online || l; return (
            <li key={m.id} className="flex items-center gap-2 rounded-lg border p-2" data-testid="club-member"><Avatar id={m.avatar} online={online} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{m.name} <span className="text-xs text-muted-foreground">· {m.role}</span></p><p className="text-xs text-muted-foreground">{statusText(online, (l ? live.get(m.id) : null) ?? m.activity)} · {m.weekWins} wins this week</p></div>
              {canKick(mine, m.role, m.id === user?.id) && <button className={btn} aria-label={`Remove ${m.name}`} onClick={() => void run(async () => { await kick({ data: { clubId: id, userId: m.id } }); return 'Removed.'; })}>Remove</button>}
              {mine === 'owner' && m.role !== 'owner' && <button className={btn} aria-label={`${m.role === 'admin' ? 'Make member' : 'Make admin'} ${m.name}`} onClick={() => void run(async () => { await role({ data: { clubId: id, userId: m.id, role: m.role === 'admin' ? 'member' : 'admin' } }); })}>{m.role === 'admin' ? 'Make member' : 'Make admin'}</button>}
              {canTransfer(mine) && m.id !== user?.id && <button className={btn} aria-label={`Make ${m.name} the owner`} onClick={() => { if (confirm(`Make ${m.name} the owner of the club?`)) void run(async () => { await transfer({ data: { clubId: id, userId: m.id } }); return 'Ownership transferred.'; }); }}>Make owner</button>}
            </li>); })}</ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {canAnswerRequests(mine) && <Button variant="outline" size="sm" onClick={() => setShowInvite((s) => !s)}>Invite a friend</Button>}
            <Button variant="outline" size="sm" onClick={() => { if (confirm('Leave this club?')) void run(async () => { await leave({ data: { clubId: id } }); await navigate({ to: '/clubs' }); }); }}>Leave club</Button>
          </div>
          {showInvite && <ul className="mt-2 space-y-1 rounded-lg border p-2 text-sm">{(friends.data ?? []).map((f: any) => <li key={f.id} className="flex items-center gap-2"><Avatar id={f.avatar} size={24} /><span className="flex-1 truncate">{f.name}</span><button className={btn} aria-label={`Invite ${f.name} to the club`} onClick={() => void run(async () => { await invite({ data: { clubId: id, userId: f.id } }); return `Invitation sent to ${f.name}.`; })}>Invite</button></li>)}{friends.data && !(friends.data as any[]).length && <li className="text-muted-foreground">Add friends first.</li>}</ul>}
        </section>
        {canAnswerRequests(mine) && (d.requests as any[]).length > 0 && <section className="mt-5"><h2 className="font-semibold">Requests</h2><ul className="mt-2 space-y-2" data-testid="club-requests">{(d.requests as any[]).map((r) => <li key={r.requestId} className="flex items-center gap-2 rounded-lg border p-2"><Avatar id={r.avatar} size={28} /><span className="flex-1 truncate text-sm">{r.name} <span className="text-xs text-muted-foreground">{r.kind === 'invite' ? '(invited)' : '(wants to join)'}</span></span>
          {r.kind === 'request' && <><button className={btn} aria-label={`Approve ${r.name}`} onClick={() => void run(async () => { await answer({ data: { requestId: r.requestId, approve: true } }); return 'Approved.'; })}>Approve</button><button className={btn} aria-label={`Decline ${r.name}`} onClick={() => void run(async () => { await answer({ data: { requestId: r.requestId, approve: false } }); })}>Decline</button></>}</li>)}</ul></section>}
        <section className="mt-5"><h2 className="font-semibold">Club chat</h2>
          <div className="mt-2 max-h-72 space-y-1 overflow-y-auto rounded-lg border p-2 text-sm" data-testid="club-chat">{(d.messages as any[]).map((m) => <p key={m.id} className="break-words"><b className="text-primary">{m.user_id === user?.id ? 'You' : m.display_name}: </b>{m.body}{m.user_id !== user?.id && m.display_name !== 'Club news' && <button aria-label="Report this message" className="ml-1 opacity-40 hover:opacity-100" onClick={() => void run(async () => { await flag({ data: { kind: 'club', id: m.id } }); return 'Reported. Thank you.'; })}><Flag className="inline h-3 w-3" /></button>}</p>)}{!(d.messages as any[]).length && <p className="text-muted-foreground">Say hello to the club.</p>}</div>
          <form onSubmit={post} className="mt-2 flex gap-2"><Input aria-label="Club message" value={text} maxLength={LIMITS.chatMax} onChange={(e) => setText(e.target.value)} placeholder="Type a message" /><Button aria-label="Send club message" disabled={!text.trim()}><Send className="h-4 w-4" /></Button></form></section>
        <section className="mt-5"><h2 className="font-semibold">Friendly competitions</h2><p className="text-xs text-muted-foreground">Free, members only. No entry coins and no coin prizes.</p>
          <ul className="mt-2 space-y-2" data-testid="club-competitions">{(d.competitions as any[]).map((t) => <li key={t.id} className="flex items-center gap-2 rounded-lg border p-2 text-sm"><span className="min-w-0 flex-1 truncate">{t.title} <span className="text-xs text-muted-foreground">· {t.status} · {t.registered}/{t.capacity} · {new Date(t.starts_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</span></span>
            {t.status === 'registration' && <button className={btn} onClick={() => void run(async () => { await register({ data: { id: t.id, register: !t.joined } }); return t.joined ? 'You left the competition.' : 'You are in.'; })}>{t.joined ? 'Leave' : 'Join'}</button>}<Link to="/tournaments" className={btn}>Open</Link></li>)}{!(d.competitions as any[]).length && <li className="text-sm text-muted-foreground">None yet.</li>}</ul>
          {mine === 'owner' && <form onSubmit={onCompete} className="mt-3 grid grid-cols-2 gap-3 rounded-xl border p-3" data-testid="club-competition-form">
            <label className="col-span-2 text-sm"><span className="mb-1 block text-xs text-muted-foreground">Name</span><Input name="title" aria-label="Competition name" required minLength={3} maxLength={50} /></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Game</span><select name="mode" aria-label="Game mode" className={sel} defaultValue="1"><option value="1">Points Rummy</option><option value="2">2 Deals</option><option value="3">3 Deals</option><option value="101">Pool 101</option><option value="201">Pool 201</option><option value="300">Best of Three</option></select></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Size</span><select name="capacity" aria-label="Size" className={sel} defaultValue="8"><option value="8">8 players</option><option value="16">16 players</option><option value="32">32 players</option></select></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Seats per table</span><select name="seats" aria-label="Seats per table" className={sel} defaultValue="2"><option value="2">2</option><option value="4">4</option><option value="6">6</option></select></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Turn speed</span><select name="speed" aria-label="Turn speed" className={sel} defaultValue="30"><option value="30">Fast · 30s</option><option value="60">Normal · 60s</option></select></label>
            <label className="col-span-2 text-sm"><span className="mb-1 block text-xs text-muted-foreground">Starts at</span><Input name="startsAt" aria-label="Starts at" type="datetime-local" required /></label>
            <Button className="col-span-2">Create competition</Button></form>}
        </section>
      </>)}
    </main>
  );
}
