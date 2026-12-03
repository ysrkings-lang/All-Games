import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Needs migration 0036_social.sql (NOT applied by the assistant: this spec skips itself until you apply it). Real database, three temporary players.
//  RLS: a player cannot read other players' private chat or friend lists   block works both ways   a request is accepted once only
//  invite expiry   club roles (a member cannot kick)   chat limit (the database keeps only the last 100 per pair)
// Everything created here is deleted afterwards.
const db = supabaseAdmin as any;
const stamp = Date.now(); const password = randomBytes(18).toString('base64url');
const ids: Record<'a' | 'b' | 'c', string> = { a: '', b: '', c: '' }; const clients = {} as Record<'a' | 'b' | 'c', SupabaseClient>;
let ready = false; let clubId = '';

test.beforeAll(async () => {
  const probe = await db.from('friendships').select('id').limit(1);
  if (probe.error) return;
  for (const k of ['a', 'b', 'c'] as const) {
    const email = `e2e_test_${stamp}_soc${k}@example.com`;
    const r = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_soc_${k}_${stamp}` } });
    if (r.error || !r.data.user) throw new Error('could not create a temp player'); ids[k] = r.data.user.id;
    await db.from('profiles').upsert({ id: ids[k], display_name: `e2e_soc_${k}_${stamp}` }, { onConflict: 'id', ignoreDuplicates: true });
    const c = createClient(process.env['SUPABASE_URL']!, process.env['SUPABASE_PUBLISHABLE_KEY']!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw new Error('could not sign in a temp player'); clients[k] = c;
  }
  ready = true;
});
test.afterAll(async () => {
  if (clubId) await db.from('clubs').delete().eq('id', clubId);
  for (const id of Object.values(ids)) if (id) {
    await db.from('notifications').delete().eq('user_id', id); await db.from('game_invites').delete().or(`from_user.eq.${id},to_user.eq.${id}`);
    await db.from('private_messages').delete().or(`sender.eq.${id},recipient.eq.${id}`); await db.from('friendships').delete().or(`requester.eq.${id},addressee.eq.${id}`);
    await db.from('player_blocks').delete().or(`blocker.eq.${id},blocked.eq.${id}`); await db.from('club_members').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id).catch(() => undefined);
  }
});
const need = () => test.skip(!ready, 'needs migration 0036_social.sql (not applied yet)');
const fr = async (me: 'a' | 'b' | 'c', other: 'a' | 'b' | 'c') => db.rpc('social_friend_request', { me: ids[me], other: ids[other] });

test('friend request: sent once, accepted once, then friends; nobody else can read the list or the chat', async () => {
  need();
  expect((await fr('a', 'b')).data).toBe('sent');
  expect((await fr('a', 'b')).error?.message).toMatch(/already sent/i);
  const row = (await db.from('friendships').select('id').eq('requester', ids.a).eq('addressee', ids.b).single()).data;
  expect((await db.rpc('social_friend_respond', { me: ids.c, fid: row.id, accept: true })).error?.message).toMatch(/no longer open/i); // only the addressee can answer
  expect((await db.rpc('social_friend_respond', { me: ids.b, fid: row.id, accept: true })).error).toBeNull();
  expect((await db.rpc('social_friend_respond', { me: ids.b, fid: row.id, accept: true })).error?.message).toMatch(/no longer open/i); // accepted once only
  expect((await db.from('friendships').select('id').eq('status', 'accepted').or(`requester.eq.${ids.a},addressee.eq.${ids.a}`)).data).toHaveLength(1);
  expect((await db.from('notifications').select('kind').eq('user_id', ids.a).eq('kind', 'friend_accepted')).data).toHaveLength(1);
  // a private message between friends
  expect((await db.rpc('social_private_message', { me: ids.a, other: ids.b, msg: 'hello b' })).error).toBeNull();
  // RLS (real signed-in sessions): C sees none of it
  expect((await clients.c.from('friendships').select('id')).data).toEqual([]);
  expect((await clients.c.from('private_messages').select('id')).data).toEqual([]);
  expect((await clients.c.from('notifications').select('id')).data).toEqual([]);
  expect((await clients.a.from('private_messages').select('body')).data).toEqual([{ body: 'hello b' }]);
  expect((await clients.b.from('friendships').select('id')).data).toHaveLength(1);
  // the browser cannot write at all
  expect((await clients.c.from('private_messages').insert({ pair_key: 'x', sender: ids.c, recipient: ids.a, body: 'spam' })).error).not.toBeNull();
  expect((await clients.c.rpc('social_friend_request', { me: ids.c, other: ids.a })).error).not.toBeNull();
  // only friends can chat
  expect((await db.rpc('social_private_message', { me: ids.c, other: ids.a, msg: 'hi' })).error?.message).toMatch(/friends/i);
});
test('the database keeps only the last 100 messages of a pair', async () => {
  need(); test.setTimeout(120_000);
  const rows = Array.from({ length: 105 }, (_, i) => ({ pair_key: [ids.a, ids.b].sort().join(':'), sender: ids.a, recipient: ids.b, body: `m${i}` }));
  for (let i = 0; i < rows.length; i += 35) expect((await db.from('private_messages').insert(rows.slice(i, i + 35))).error).toBeNull();
  expect((await db.from('private_messages').select('id', { count: 'exact', head: true }).eq('pair_key', [ids.a, ids.b].sort().join(':'))).count).toBe(100);
});
test('block works both ways', async () => {
  need();
  expect((await db.rpc('social_block', { me: ids.b, other: ids.a })).error).toBeNull();
  expect((await db.from('friendships').select('id').or(`requester.eq.${ids.a},addressee.eq.${ids.a}`)).data).toEqual([]); // friendship removed
  expect((await fr('a', 'b')).error?.message).toMatch(/cannot send/i);   // the blocked player cannot ask
  expect((await fr('b', 'a')).error?.message).toMatch(/cannot send/i);   // and the blocker cannot either
  expect((await db.rpc('social_private_message', { me: ids.a, other: ids.b, msg: 'x' })).error).not.toBeNull();
  expect((await clients.a.from('player_blocks').select('*')).data).toEqual([]); // the blocked player cannot even see the block
  expect((await clients.b.from('player_blocks').select('blocked')).data).toEqual([{ blocked: ids.a }]);
  await db.rpc('social_unblock', { me: ids.b, other: ids.a });
});
test('an invitation expires after 10 minutes', async () => {
  need();
  await db.rpc('social_friend_request', { me: ids.a, other: ids.b }); const f = (await db.from('friendships').select('id').eq('requester', ids.a).eq('addressee', ids.b).single()).data;
  await db.rpc('social_friend_respond', { me: ids.b, fid: f.id, accept: true });
  const inv = await db.rpc('social_invite_create', { me: ids.a, other: ids.b, g: 'rummy', c: 'ABC123' }); expect(inv.error).toBeNull();
  const row = (await db.from('game_invites').select('expires_at').eq('id', inv.data).single()).data; const mins = (Date.parse(row.expires_at) - Date.now()) / 60_000; expect(mins).toBeGreaterThan(9); expect(mins).toBeLessThanOrEqual(10.5); // small tolerance: PC and database clocks differ by a second or two
  expect((await db.rpc('social_invite_accept', { me: ids.c, iid: inv.data })).error?.message).toMatch(/not found/i); // somebody else cannot accept
  await db.from('game_invites').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', inv.data);
  expect((await db.rpc('social_invite_accept', { me: ids.b, iid: inv.data })).error?.message).toMatch(/expired/i);
  const ok = await db.rpc('social_invite_create', { me: ids.a, other: ids.b, g: 'rummy', c: 'XYZ789' });
  expect((await db.rpc('social_invite_accept', { me: ids.b, iid: ok.data })).data).toEqual({ game: 'rummy', code: 'XYZ789' });
  expect((await db.rpc('social_invite_accept', { me: ids.b, iid: ok.data })).error?.message).toMatch(/already answered/i); // once only
});
test('club roles: a member cannot kick; admin kicks members only; one club per player; owner must transfer before leaving', async () => {
  need();
  const made = await db.rpc('club_create', { me: ids.a, n: `E2E ${stamp}`, lg: 'crown', descr: '', jm: 'public', mx: 5 }); expect(made.error).toBeNull(); clubId = made.data;
  expect((await db.rpc('club_create', { me: ids.a, n: `E2E2 ${stamp}`, lg: 'crown', descr: '', jm: 'public', mx: 5 })).error?.message).toMatch(/already in a club/i);
  expect((await db.rpc('club_join', { me: ids.b, cid: clubId })).data).toBe('joined');
  expect((await db.rpc('club_join', { me: ids.c, cid: clubId })).data).toBe('joined');
  expect((await db.rpc('club_kick', { me: ids.b, cid: clubId, target: ids.c })).error?.message).toMatch(/only the owner or an admin/i); // a member cannot kick
  expect((await db.rpc('club_set_role', { me: ids.b, cid: clubId, target: ids.c, new_role: 'admin' })).error?.message).toMatch(/only the owner/i);
  expect((await db.rpc('club_set_role', { me: ids.a, cid: clubId, target: ids.b, new_role: 'admin' })).error).toBeNull();
  expect((await db.rpc('club_kick', { me: ids.b, cid: clubId, target: ids.a })).error).not.toBeNull(); // nobody removes the owner
  expect((await db.rpc('club_leave', { me: ids.a, cid: clubId })).error?.message).toMatch(/transfer/i);
  expect((await db.rpc('club_transfer', { me: ids.a, cid: clubId, target: ids.b })).error).toBeNull();
  expect((await db.rpc('club_kick', { me: ids.b, cid: clubId, target: ids.c })).error).toBeNull(); // the new owner removes a member
  // RLS: a non-member cannot read the members or the chat
  await db.from('club_messages').insert({ club_id: clubId, user_id: ids.b, display_name: 'b', body: 'secret club talk' });
  expect((await clients.c.from('club_messages').select('id')).data).toEqual([]); expect((await clients.c.from('club_members').select('user_id').eq('club_id', clubId)).data).toEqual([]);
  expect((await clients.b.from('club_messages').select('body')).data).toEqual([{ body: 'secret club talk' }]);
});
test('a club competition is free (prize 0) and for members only', async () => {
  need();
  const starts = new Date(Date.now() + 3_600_000).toISOString();
  const t = await db.rpc('club_tournament_create', { me: ids.b, cid: clubId, payload: { title: 'Friendly cup', mode: 1, capacity: 8, seats_per_table: 2, turn_seconds: 30, starts_at: starts } }); expect(t.error).toBeNull();
  expect((await db.rpc('club_tournament_create', { me: ids.a, cid: clubId, payload: { title: 'Nope', mode: 1, capacity: 8, seats_per_table: 2, turn_seconds: 30, starts_at: starts } })).error?.message).toMatch(/only the club owner/i);
  expect((await db.rpc('club_tournament_create', { me: ids.b, cid: clubId, payload: { title: 'Fee', mode: 1, capacity: 8, seats_per_table: 2, turn_seconds: 30, starts_at: starts, entry_fee: 5 } })).error?.message).toMatch(/unknown setting/i);
  expect((await db.from('social_tournaments').select('prize_coins').eq('id', t.data).single()).data.prize_coins).toBe(0);
  expect((await db.rpc('tournament_register', { uid: ids.c, tid: t.data })).error?.message).toMatch(/members only/i); // C was removed from the club
  expect((await db.rpc('tournament_register', { uid: ids.b, tid: t.data })).error).toBeNull();
  await db.from('club_tournaments').delete().eq('tournament_id', t.data); await db.from('tournament_entries').delete().eq('tournament_id', t.data); await db.from('social_tournaments').delete().eq('id', t.data);
});
