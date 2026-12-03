import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';
import { LIMITS, pairKey } from './policy';
import { filterChat } from './chat.server';
import { cards, fail, sdb } from './social.server';

const body = z.string().trim().min(1).max(LIMITS.chatMax);
// ---------------- Stage 4: private chat between friends ----------------
/** The last 100 messages with one friend (friends only; the database policy says the same). */
export const privateThread = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ friendId: z.string().uuid() }).parse(v)).handler(async ({ context, data }): Promise<any> => {
    enforceRateLimit('private-read', context.userId, 60, 60_000);
    const db = await sdb(); const me = context.userId;
    const ok = await db.rpc('are_friends', { a: me, b: data.friendId });
    if (ok.error) return { messages: [], needsMigration: true };
    if (!ok.data) return { messages: [], notFriends: true };
    const blocked = await db.rpc('is_blocked_either', { a: me, b: data.friendId });
    if (blocked.data) return { messages: [], notFriends: true };
    const r = await db.from('private_messages').select('id,sender,body,created_at').eq('pair_key', pairKey(me, data.friendId)).order('created_at', { ascending: false }).limit(LIMITS.privateKeep);
    return { messages: (r.data ?? []).reverse().map((m: any) => ({ id: m.id, mine: m.sender === me, body: m.body, created_at: m.created_at })) };
  });
/** Send: friends only, never across a block, 200 characters, 5 messages per 10 seconds, bad words masked. */
export const sendPrivate = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ friendId: z.string().uuid(), body }).parse(v)).handler(async ({ context, data }) => {
    enforceRateLimit('chat', context.userId, LIMITS.chatBurst, LIMITS.chatWindowMs);
    const r = await (await sdb()).rpc('social_private_message', { me: context.userId, other: data.friendId, msg: await filterChat(data.body) });
    if (r.error) fail(r.error, 'Message not sent.');
    return true;
  });
/** Report one message. It goes to the SAME admin inbox as the other player reports, with the text as it was sent. */
export const reportMessage = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ kind: z.enum(['private', 'table', 'club']), id: z.string().uuid() }).parse(v)).handler(async ({ context, data }) => {
    enforceRateLimit('player-report', context.userId, 3, 60_000);
    const db = await sdb(); const me = context.userId; let sender = '', text = '', where = '';
    if (data.kind === 'private') {
      const m = await db.from('private_messages').select('sender,recipient,body').eq('id', data.id).maybeSingle();
      if (!m.data || (m.data.sender !== me && m.data.recipient !== me)) throw new Error('Message not found.');
      sender = m.data.sender; text = m.data.body; where = 'private chat';
    } else if (data.kind === 'table') {
      const m = await db.from('room_messages').select('room_id,user_id,body').eq('id', data.id).maybeSingle();
      const mem = m.data ? await db.from('room_players').select('user_id').eq('room_id', m.data.room_id).eq('user_id', me).maybeSingle() : { data: null };
      if (!m.data || !mem.data) throw new Error('Message not found.');
      sender = m.data.user_id; text = m.data.body; where = 'table chat';
    } else {
      const m = await db.from('club_messages').select('club_id,user_id,body').eq('id', data.id).maybeSingle();
      const mem = m.data ? await db.from('club_members').select('user_id').eq('club_id', m.data.club_id).eq('user_id', me).maybeSingle() : { data: null };
      if (!m.data || !mem.data) throw new Error('Message not found.');
      sender = m.data.user_id; text = m.data.body; where = 'club chat';
    }
    if (sender === me) throw new Error('You cannot report your own message.');
    const c = (await cards(db, [sender])).get(sender);
    const r = await db.from('player_reports').insert({ user_id: me, kind: 'complaint', body: `Chat report · ${where} · ${c?.name ?? 'player'} (${c?.customerId ?? '?'}) · "${text}"`.slice(0, 2000) });
    if (r.error) throw new Error('Could not send the report.');
    return true;
  });
