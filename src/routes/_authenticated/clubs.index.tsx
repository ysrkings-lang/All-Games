import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { pageHead } from '@/features/meta';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CLUB_LOGOS, LIMITS } from '@/features/social/policy';
import { ClubLogo } from '@/components/social/clubUi';
import { clubCreate, clubJoin, clubRequestRespond, clubsOverview } from '@/features/social/clubs.functions';

export const Route = createFileRoute('/_authenticated/clubs/')({ head: () => pageHead('JSK Clubs', 'Join or create a JSK club and play friendly competitions.'), component: Clubs });
const sel = 'h-10 w-full rounded-md border border-input bg-background px-2 text-sm';
function Clubs() {
  const qc = useQueryClient(); const navigate = useNavigate();
  const overview = useServerFn(clubsOverview); const create = useServerFn(clubCreate); const join = useServerFn(clubJoin); const answer = useServerFn(clubRequestRespond);
  const q = useQuery({ queryKey: ['clubs', 'overview'], queryFn: () => overview(), refetchInterval: 20_000 });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [logo, setLogo] = useState<string>('crown'); const [term, setTerm] = useState('');
  async function run(work: () => Promise<string | void>) { setMsg(null); try { const t = await work(); if (t) setMsg({ ok: true, t }); await qc.invalidateQueries({ queryKey: ['clubs'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Something went wrong.' }); } }
  function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    void run(async () => { const r = await create({ data: { name: String(f.get('name')), logo: logo as any, description: String(f.get('description') ?? ''), joinMode: f.get('joinMode') as any, maxMembers: Number(f.get('maxMembers')) } }); await navigate({ to: '/clubs/$id', params: { id: r.id } }); });
  }
  const d = q.data as any; const mine = d?.mine; const shown = ((d?.clubs ?? []) as any[]).filter((c) => !term.trim() || c.name.toLowerCase().includes(term.trim().toLowerCase()));
  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-background px-4 py-6 text-foreground" data-testid="clubs-page">
      <div className="flex justify-between text-sm"><Link to="/" className="inline-flex min-h-11 items-center text-primary">← JSK Gaming</Link><Link to="/social" className="inline-flex min-h-11 items-center text-primary">Friends →</Link></div>
      <h1 className="mt-3 text-2xl font-bold">JSK Clubs</h1>
      {d?.needsMigration && <p className="mt-3 rounded-md border px-3 py-2 text-sm text-muted-foreground" data-testid="clubs-needs-migration">Clubs are not open yet.</p>}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-3 rounded-md border px-3 py-2 text-sm ${msg.ok ? 'border-emerald-500/50 text-emerald-400' : 'border-destructive/50 text-destructive'}`}>{msg.t}</p>}
      {mine?.club && <Link to="/clubs/$id" params={{ id: mine.club.id }} data-testid="my-club" className="mt-4 flex items-center gap-3 rounded-xl border border-primary/40 p-3"><ClubLogo logo={mine.club.logo} /><div className="min-w-0 flex-1"><p className="font-semibold">{mine.club.name}</p><p className="text-xs text-muted-foreground">Your club · {mine.role} · {mine.club.members}/{mine.club.max_members} members</p></div><span className="text-sm text-primary">Open</span></Link>}
      {(d?.invites ?? []).length > 0 && <section className="mt-4"><h2 className="text-sm font-semibold">Invitations</h2><ul className="mt-2 space-y-2" data-testid="club-invites">{d.invites.map((i: any) => <li key={i.requestId} className="flex items-center gap-3 rounded-lg border p-2"><ClubLogo logo={i.club.logo} size={32} /><span className="min-w-0 flex-1 truncate text-sm">{i.club.name}</span>
        <button className="rounded border px-2 py-1 text-xs" onClick={() => void run(async () => { await answer({ data: { requestId: i.requestId, approve: true } }); return 'Welcome to the club.'; })}>Accept</button>
        <button className="rounded border px-2 py-1 text-xs" onClick={() => void run(async () => { await answer({ data: { requestId: i.requestId, approve: false } }); })}>Decline</button></li>)}</ul></section>}
      {d && !d.needsMigration && !mine && (
        <form onSubmit={onCreate} className="mt-5 space-y-3 rounded-xl border p-4" data-testid="club-create-form"><h2 className="font-semibold">Create a club</h2>
          <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">Name</span><Input name="name" aria-label="Club name" required minLength={LIMITS.clubNameMin} maxLength={LIMITS.clubNameMax} /></label>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Logo">{CLUB_LOGOS.map((l) => <button key={l} type="button" role="radio" aria-checked={logo === l} aria-label={`Logo ${l}`} onClick={() => setLogo(l)} className={`grid min-h-11 min-w-11 place-items-center rounded-xl ${logo === l ? 'ring-2 ring-primary' : ''}`}><ClubLogo logo={l} size={36} /></button>)}</div>
          <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">Description</span><textarea name="description" aria-label="Description" maxLength={200} className="min-h-16 w-full rounded-md border border-input bg-background p-2 text-sm" /></label>
          <div className="grid grid-cols-2 gap-3"><label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">Who can join</span><select name="joinMode" aria-label="Who can join" className={sel} defaultValue="public"><option value="public">Anyone (public)</option><option value="invite_only">Invite only (requests)</option></select></label>
            <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">Max members (up to 50)</span><Input name="maxMembers" aria-label="Max members" type="number" min={2} max={LIMITS.clubMax} defaultValue={LIMITS.clubMax} required /></label></div>
          <Button>Create club</Button></form>)}
      {d && !d.needsMigration && (
        <section className="mt-6"><h2 className="font-semibold">Clubs this week</h2>
          <ol className="mt-2 space-y-1 text-sm" data-testid="club-leaderboard">{(d.leaderboard ?? []).map((r: any) => <li key={r.club.id} className="flex items-center gap-2"><span className="w-6 text-muted-foreground">{r.rank}.</span><ClubLogo logo={r.club.logo} size={24} /><Link to="/clubs/$id" params={{ id: r.club.id }} className="min-w-0 flex-1 truncate hover:underline">{r.club.name}</Link><span>{r.wins} wins</span></li>)}{!(d.leaderboard ?? []).length && <li className="text-muted-foreground">No wins yet this week.</li>}</ol>
          <h2 className="mt-6 font-semibold">Find a club</h2><Input aria-label="Search clubs" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Club name" className="mt-2" />
          <ul className="mt-2 space-y-2" data-testid="club-list">{shown.map((c) => <li key={c.id} className="flex items-center gap-3 rounded-lg border p-2"><ClubLogo logo={c.logo} /><div className="min-w-0 flex-1"><Link to="/clubs/$id" params={{ id: c.id }} className="font-medium hover:underline">{c.name}</Link><p className="truncate text-xs text-muted-foreground">{c.members}/{c.max_members} · {c.join_mode === 'public' ? 'public' : 'invite only'}{c.description ? ` · ${c.description}` : ''}</p></div>
            {!mine && (d.asked ?? []).includes(c.id) ? <span className="text-xs text-muted-foreground">Requested</span> : !mine && c.members < c.max_members && <button className="rounded border px-2 py-1 text-xs" aria-label={`${c.join_mode === 'public' ? 'Join' : 'Ask to join'} ${c.name}`} onClick={() => void run(async () => { const r = await join({ data: { clubId: c.id } }); return r.result === 'joined' ? 'You joined the club.' : 'Request sent to the club owner.'; })}>{c.join_mode === 'public' ? 'Join' : 'Ask to join'}</button>}</li>)}
            {!shown.length && <li className="text-sm text-muted-foreground">No clubs found.</li>}</ul></section>)}
    </main>
  );
}
