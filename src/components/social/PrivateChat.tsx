import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Flag, Send, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAccountSession } from '@/features/auth';
import { LIMITS } from '@/features/social/policy';
import { privateThread, reportMessage, sendPrivate } from '@/features/social/chat.functions';
import { Avatar } from '@/components/social/Avatar';

/** One-to-one chat with a friend: realtime (new messages arrive at once; it also refreshes every 10 s), 200 characters, 5 messages per 10 s. */
export function PrivateChat({ friend, onClose }: { friend: { id: string; name: string; avatar?: string }; onClose: () => void }) {
  const { user } = useAccountSession(); const qc = useQueryClient();
  const read = useServerFn(privateThread); const send = useServerFn(sendPrivate); const report = useServerFn(reportMessage);
  const [text, setText] = useState(''); const [err, setErr] = useState(''); const [note, setNote] = useState(''); const end = useRef<HTMLDivElement>(null);
  const key = ['social', 'thread', friend.id];
  const q = useQuery({ queryKey: key, queryFn: () => read({ data: { friendId: friend.id } }), refetchInterval: 10_000 });
  useEffect(() => {
    if (!user) return; let ch: ReturnType<typeof supabase.channel> | null = null;
    try { ch = supabase.channel(`pm-${user.id}-${friend.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'private_messages', filter: `recipient=eq.${user.id}` }, () => void qc.invalidateQueries({ queryKey: key })).subscribe(); } catch { /* polling */ }
    return () => { if (ch) void supabase.removeChannel(ch); };
  }, [user?.id, friend.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const msgs = (q.data?.messages ?? []) as { id: string; mine: boolean; body: string; created_at: string }[];
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);
  async function post() {
    const body = text.trim(); if (!body) return; setErr('');
    try { await send({ data: { friendId: friend.id, body } }); setText(''); await qc.invalidateQueries({ queryKey: key }); } catch (e) { setErr(e instanceof Error ? e.message : 'Message not sent.'); }
  }
  async function flag(id: string) { setNote(''); try { await report({ data: { kind: 'private', id } }); setNote('Reported. Thank you.'); } catch (e) { setNote(e instanceof Error ? e.message : 'Could not report.'); } }
  return (
    <div role="dialog" aria-label={`Chat with ${friend.name}`} data-testid="private-chat" className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[70vh] w-full max-w-md flex-col rounded-t-2xl border bg-card p-3 text-foreground shadow-2xl sm:bottom-4 sm:rounded-2xl">
      <div className="flex items-center gap-2 border-b pb-2"><Avatar id={friend.avatar} size={28} /><strong className="min-w-0 flex-1 truncate">{friend.name}</strong><button aria-label="Close chat" onClick={onClose}><X className="h-5 w-5" /></button></div>
      <div className="flex-1 space-y-1 overflow-y-auto py-2 text-sm" data-testid="private-messages">
        {q.data?.notFriends && <p className="text-muted-foreground">You can chat only with friends.</p>}
        {!msgs.length && !q.data?.notFriends && <p className="text-muted-foreground">Say hello.</p>}
        {msgs.map((m) => <p key={m.id} className={`group flex items-start gap-1 ${m.mine ? 'justify-end text-right' : ''}`}><span className={`max-w-[80%] break-words rounded-lg px-2 py-1 ${m.mine ? 'bg-primary/20' : 'bg-muted'}`}>{m.body}</span>{!m.mine && <button aria-label="Report this message" className="opacity-40 hover:opacity-100" onClick={() => void flag(m.id)}><Flag className="h-3 w-3" /></button>}</p>)}
        <div ref={end} />
      </div>
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}{err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      <form className="mt-1 flex gap-2" onSubmit={(e) => { e.preventDefault(); void post(); }}>
        <input aria-label="Message" value={text} maxLength={LIMITS.chatMax} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 rounded-md border bg-background px-2 py-2 text-sm" placeholder="Type a message" />
        <button aria-label="Send message" disabled={!text.trim()} className="rounded-md bg-primary px-3 text-primary-foreground disabled:opacity-50"><Send className="h-4 w-4" /></button>
      </form>
    </div>
  );
}
