import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, isMissingObject, requireAdmin, writeAudit } from './guard.server';
import { DEFAULT_BAD_WORDS, cleanWord, validWord } from '@/features/social/policy';
import { resetWordCache } from '@/features/social/chat.server';

// Admin > Social: the editable chat bad-word list. Every change is written to admin_audit.
export const adminChatWordsGet = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context);
  const r = await (await adminDb()).from('chat_filter_words').select('word').order('word').limit(1000);
  if (r.error) return { words: [...DEFAULT_BAD_WORDS], needsMigration: isMissingObject(r.error) };
  return { words: (r.data ?? []).map((x: any) => x.word), needsMigration: false };
});
export const adminChatWordAdd = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ word: z.string().refine(validWord, 'Use 2 to 30 characters.') }).parse(v)).handler(async ({ context, data }) => {
    await requireAdmin(context); const db = await adminDb(); const word = cleanWord(data.word);
    const r = await db.from('chat_filter_words').upsert({ word }, { onConflict: 'word' });
    if (r.error) throw new Error(isMissingObject(r.error) ? 'Needs migration 0036 (not applied yet).' : 'Could not save the word.');
    resetWordCache(); await writeAudit(db, context.userId, 'chat_word_add', { target: 'chat_filter_words', before: null, after: word });
    return true;
  });
export const adminChatWordRemove = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ word: z.string().min(2).max(30) }).parse(v)).handler(async ({ context, data }) => {
    await requireAdmin(context); const db = await adminDb(); const word = cleanWord(data.word);
    const r = await db.from('chat_filter_words').delete().eq('word', word);
    if (r.error) throw new Error('Could not remove the word.');
    resetWordCache(); await writeAudit(db, context.userId, 'chat_word_remove', { target: 'chat_filter_words', before: word, after: null });
    return true;
  });

/** Admin > Social: the clubs (read only) with their size, for support questions. */
export const adminClubsList = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context); const db = await adminDb();
  const c = await db.from('clubs').select('id,name,join_mode,max_members,created_at').order('created_at', { ascending: false }).limit(100);
  if (c.error) return { clubs: [], needsMigration: isMissingObject(c.error) };
  const m = await db.from('club_members').select('club_id');
  const n = new Map<string, number>(); for (const x of m.data ?? []) n.set(x.club_id, (n.get(x.club_id) ?? 0) + 1);
  return { clubs: (c.data ?? []).map((x: any) => ({ ...x, members: n.get(x.id) ?? 0 })), needsMigration: false };
});
