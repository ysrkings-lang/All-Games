import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAccountSession } from '@/features/auth';
import { joinRoom } from '@/features/rooms.functions';
import { findTableByCode } from '@/features/teenpatti/lobby.functions';
import { joinTable } from '@/features/teenpatti/game.functions';
import { notificationsList, notificationsRead, respondInvite } from '@/features/social/invites.functions';

const when = (s: string) => new Date(s).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' });
/** The bell: friend requests, game invitations and club news. New ones arrive in realtime (polling every 30 s as a fallback). */
export function NotificationBell({ className = '' }: { className?: string }) {
  const { user } = useAccountSession(); const qc = useQueryClient(); const navigate = useNavigate();
  const list = useServerFn(notificationsList); const markRead = useServerFn(notificationsRead); const answer = useServerFn(respondInvite);
  const join = useServerFn(joinRoom); const findTp = useServerFn(findTableByCode); const sit = useServerFn(joinTable);
  const [open, setOpen] = useState(false); const [err, setErr] = useState(''); const box = useRef<HTMLDivElement>(null);
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => list(), enabled: !!user, refetchInterval: 30_000 });
  useEffect(() => {
    if (!user) return; let ch: ReturnType<typeof supabase.channel> | null = null;
    try { ch = supabase.channel(`notif-${user.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, () => void qc.invalidateQueries({ queryKey: ['notifications'] })).subscribe(); } catch { /* polling */ }
    return () => { if (ch) void supabase.removeChannel(ch); };
  }, [user?.id, qc]);
  useEffect(() => { if (!open) return; const f = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, [open]);
  if (!user || q.data?.needsMigration) return null;
  const items = (q.data?.items ?? []) as any[]; const unread = q.data?.unread ?? 0;
  async function toggle() { const next = !open; setOpen(next); setErr(''); if (next && unread) { await markRead({ data: {} }).catch(() => undefined); await qc.invalidateQueries({ queryKey: ['notifications'] }); } }
  async function acceptInvite(n: any) {
    setErr('');
    try {
      const r = await answer({ data: { id: n.data.invite, accept: true } });
      if (r) {
        if (r.game === 'rummy') { const id = await join({ data: { code: r.code, kind: 'friends', mode: 1, capacity: 2 } }); await navigate({ to: '/room/$roomId', params: { roomId: id } }); }
        else { const t = await findTp({ data: { roomCode: r.code } }); await sit({ data: { tableId: t.id } }); await navigate({ to: '/teenpatti/table/$tableId', params: { tableId: t.id } }); }
      }
      setOpen(false);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not join.'); }
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  }
  async function declineInvite(n: any) { try { await answer({ data: { id: n.data.invite, accept: false } }); } catch { /* ignore */ } await qc.invalidateQueries({ queryKey: ['notifications'] }); }
  return (
    <div ref={box} className={`relative ${className}`}>
      <button type="button" data-testid="notif-bell" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => void toggle()} className="relative grid h-11 w-11 place-items-center rounded-full border border-[#e8b84a]/40 text-[#f0b93a] hover:bg-white/10">
        <Bell className="h-5 w-5" />{unread > 0 && <span data-testid="notif-count" className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-5 text-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" data-testid="notif-panel" className="absolute right-0 z-50 mt-2 max-h-[70vh] w-80 max-w-[92vw] overflow-y-auto rounded-xl border border-border bg-card p-2 text-sm text-foreground shadow-xl">
          {err && <p role="alert" className="mb-2 rounded border border-destructive/50 p-2 text-destructive">{err}</p>}
          {!items.length && <p className="p-3 text-muted-foreground">Nothing new.</p>}
          {items.map((n) => (
            <div key={n.id} data-testid="notif-item" className={`rounded-lg p-2 ${n.read_at ? '' : 'bg-primary/10'}`}>
              <p className="font-medium">{n.title}</p>{n.body && <p className="text-muted-foreground">{n.body}</p>}<p className="text-xs text-muted-foreground">{when(n.created_at)}</p>
              {n.kind === 'game_invite' && (n.inviteState === 'pending'
                ? <div className="mt-1 flex gap-2"><button className="rounded bg-primary px-2 py-1 text-xs text-primary-foreground" onClick={() => void acceptInvite(n)}>Join</button><button className="rounded border px-2 py-1 text-xs" onClick={() => void declineInvite(n)}>Decline</button></div>
                : <p className="text-xs text-muted-foreground">{n.inviteState === 'accepted' ? 'Accepted' : n.inviteState === 'declined' ? 'Declined' : 'Expired'}</p>)}
              {n.kind === 'friend_request' && <div className="mt-1 flex gap-2"><Link to="/social" onClick={() => setOpen(false)} className="rounded border px-2 py-1 text-xs">Open requests</Link></div>}
              {n.kind === 'club_invite' && <Link to={'/clubs' as any} onClick={() => setOpen(false)} className="mt-1 inline-block rounded border px-2 py-1 text-xs">Open clubs</Link>}
              {n.kind === 'club_request' && <Link to={'/clubs' as any} onClick={() => setOpen(false)} className="mt-1 inline-block rounded border px-2 py-1 text-xs">Open my club</Link>}
            </div>))}
        </div>)}
    </div>
  );
}
