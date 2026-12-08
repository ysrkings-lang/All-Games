import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { myBlockedIds } from '@/features/social/social.functions';
import { reportMessage } from '@/features/social/chat.functions';
import { hideBlocked } from '@/features/social/policy';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { sendChat } from '@/features/rooms.functions';
import { MessageCircle, Send, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** `kind: 'ai'` is a computer player talking (shown with an AI tag); `at` / `created_at` order the lines. */
export interface ChatLine { id: string; display_name: string; body: string; user_id: string; kind?: 'ai' | 'system'; at?: number; created_at?: string }
const when = (l: ChatLine) => l.at ?? (l.created_at ? Date.parse(l.created_at) : 0);
/** Lines from people (saved on the server) and from computers (local), oldest first. */
export const mergeChat = (...lists: ChatLine[][]): ChatLine[] => lists.flat().map((l, i) => ({ l, i })).sort((a, b) => (when(a.l) - when(b.l)) || (a.i - b.i)).map((x) => x.l);
const QUICK = ['Good luck!', 'Nice move 👍', 'Well played', 'Hurry up ⏳'];
/** `roomId` for an online table (messages are saved for everyone); `onSend` for a table with no server room (practice), where messages stay on this screen. */
export function TableChat({ roomId, lines, me, onSend }: { roomId?: string; lines: ChatLine[]; me: string; onSend?: (body: string) => void }) {
  const send = useServerFn(sendChat); const query = useQueryClient(); const blockedFn = useServerFn(myBlockedIds); const flag = useServerFn(reportMessage);
  // table chat in realtime: a new line refreshes the room at once (the room still refreshes by itself as before)
  useEffect(() => {
    if (!roomId || onSend) return; let ch: ReturnType<typeof supabase.channel> | null = null;
    try { ch = supabase.channel(`table-chat-${roomId}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_messages', filter: `room_id=eq.${roomId}` }, () => void query.invalidateQueries({ queryKey: ['room', roomId] })).subscribe(); } catch { /* polling */ }
    return () => { if (ch) void supabase.removeChannel(ch); };
  }, [roomId, onSend, query]);
  // lines from blocked players (either way) are hidden
  const blockedQ = useQuery({ queryKey: ['social', 'blocked-ids'], queryFn: () => blockedFn(), enabled: !!roomId && !onSend, staleTime: 60_000, retry: false });
  const visible = hideBlocked(lines, new Set<string>(blockedQ.data ?? []));
  const [reported, setReported] = useState('');
  const [open, setOpen] = useState(false); const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  async function post(body: string) {
    if (!body.trim()) return; setBusy(true);
    try {
      if (onSend || !roomId) onSend?.(body.trim());
      else { await send({ data: { id: roomId, body } }); await query.invalidateQueries({ queryKey: ['room', roomId] }); }
      setText('');
    } finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" aria-label="Open chat" onClick={() => setOpen((o) => !o)} className="absolute left-[max(17cqw,122px)] top-[1.5cqh] z-40 flex items-center gap-[0.7cqw] whitespace-nowrap rounded-full bg-background/70 px-[max(2.2cqw,12px)] py-[max(1.8cqh,7px)] text-[length:max(3.6cqh,18px)] font-semibold">
        <MessageCircle className="h-[max(4.4cqh,19px)] w-[max(4.4cqh,19px)] text-gold" />Chat{visible.length ? ` (${visible.length})` : ''}
      </button>
      {open && (
        <div className="absolute left-[2cqw] top-[12cqh] z-50 flex h-[62cqh] w-[34cqw] flex-col rounded-xl border border-border bg-card/95 p-[1.4cqh] shadow-gold">
          <div className="flex items-center justify-between text-[length:calc(2.4cqh*var(--tx,1))] font-bold"><span>Table chat</span><button aria-label="Close chat" onClick={() => setOpen(false)}><X className="h-[3cqh] w-[3cqh]" /></button></div>
          <div className="mt-[1cqh] flex-1 space-y-[0.6cqh] overflow-y-auto text-[length:calc(2.2cqh*var(--tx,1))]">
            {!visible.length && <p className="text-muted-foreground">Say hello to the table.</p>}
            {visible.map((l) => l.kind === 'system'
              ? <p key={l.id} className="text-center text-[length:calc(1.9cqh*var(--tx,1))] italic text-muted-foreground">{l.body}</p>
              : <p key={l.id} data-kind={l.kind ?? 'person'} className={cn(l.user_id === me && 'text-right')}><span className="font-bold text-gold">{l.user_id === me ? 'You' : l.display_name}{l.kind === 'ai' && <span data-testid="chat-ai-tag" className="ml-[0.4cqw] rounded border border-gold px-[0.4cqw] align-middle text-[length:calc(1.5cqh*var(--tx,1))] text-gold">AI</span>}: </span>{l.body}{roomId && !onSend && l.kind !== 'ai' && l.user_id !== me && <button type="button" aria-label="Report this message" className="ml-[0.6cqw] align-middle text-[length:calc(1.8cqh*var(--tx,1))] opacity-50 hover:opacity-100" onClick={() => { void flag({ data: { kind: 'table', id: l.id } }).then(() => setReported('Reported.')).catch(() => setReported('Could not report.')); }}>⚑</button>}</p>)}
            {reported && <p role="status" className="text-center text-[length:calc(1.8cqh*var(--tx,1))] text-muted-foreground">{reported}</p>}
          </div>
          <div className="mt-[1cqh] flex flex-wrap gap-[0.5cqw]">{QUICK.map((q) => <button key={q} disabled={busy} onClick={() => post(q)} className="rounded-full bg-secondary px-[1cqw] py-[0.4cqh] text-[length:calc(1.9cqh*var(--tx,1))]">{q}</button>)}</div>
          <form className="mt-[1cqh] flex gap-[0.6cqw]" onSubmit={(e) => { e.preventDefault(); void post(text); }}>
            <input aria-label="Chat message" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 rounded-md border border-border bg-background px-[1cqw] py-[0.8cqh] text-[length:calc(2.2cqh*var(--tx,1))]" placeholder="Type a message" />
            <button aria-label="Send message" disabled={busy || !text.trim()} className="rounded-md bg-gold px-[1.2cqw] text-primary-foreground"><Send className="h-[2.8cqh] w-[2.8cqh]" /></button>
          </form>
        </div>
      )}
    </>
  );
}
