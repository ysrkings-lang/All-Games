import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { UserPlus } from 'lucide-react';
import { invitableFriends, inviteFriend } from '@/features/social/invites.functions';
import { Avatar } from '@/components/social/Avatar';
import { LIMITS } from '@/features/social/policy';

/** "Invite a friend" for a Rummy friends room or a Teen Patti private table. The invitation lasts 10 minutes; the link / WhatsApp share stays as it is. */
export function InviteFriends({ game, code, compact = false }: { game: 'rummy' | 'teenpatti'; code: string; compact?: boolean }) {
  const list = useServerFn(invitableFriends); const send = useServerFn(inviteFriend);
  const [open, setOpen] = useState(false); const [sent, setSent] = useState<Set<string>>(new Set()); const [msg, setMsg] = useState('');
  const q = useQuery({ queryKey: ['social', 'invitable'], queryFn: () => list(), enabled: open });
  async function invite(id: string, name: string) {
    setMsg('');
    try { await send({ data: { friendId: id, game, code } }); setSent((s) => new Set(s).add(id)); setMsg(`Invitation sent to ${name}. It lasts ${LIMITS.inviteMinutes} minutes.`); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Could not send.'); }
  }
  return (
    <div className="relative" data-testid="invite-friends">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`inline-flex items-center gap-1 rounded-md border border-primary/40 ${compact ? 'h-8 px-2 text-xs' : 'h-10 px-3 text-sm'}`}><UserPlus className="h-4 w-4" />Invite a friend</button>
      {open && (
        <div role="dialog" aria-label="Invite a friend" className="absolute right-0 z-50 mt-2 w-72 max-w-[90vw] rounded-xl border border-border bg-card p-2 text-sm text-foreground shadow-xl">
          {msg && <p role="status" className="mb-2 rounded border p-2 text-xs">{msg}</p>}
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {(q.data ?? []).map((f: any) => (
              <li key={f.id} className="flex items-center gap-2 rounded p-1"><Avatar id={f.avatar} size={28} /><span className="min-w-0 flex-1 truncate">{f.name}</span>
                <button type="button" disabled={sent.has(f.id)} onClick={() => void invite(f.id, f.name)} aria-label={`Invite ${f.name}`} className="rounded border px-2 py-1 text-xs disabled:opacity-50">{sent.has(f.id) ? 'Sent' : 'Invite'}</button></li>))}
            {q.data && !(q.data as any[]).length && <li className="p-2 text-muted-foreground">Add friends first (Friends page).</li>}
          </ul>
        </div>)}
    </div>
  );
}
