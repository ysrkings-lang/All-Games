import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLimiter } from '@/server/rate-limit';
import { LIMITS } from './policy';

// Structural guards for the social features: every server function needs a signed-in user, every write is rate limited, and the 0036 migration
// has row level security on every table and keeps its write functions away from the browser.
const dir = __dirname;
const files = readdirSync(dir).filter((f) => f.endsWith('.functions.ts')).map((f) => join(dir, f));
function fns(file: string) {
  const src = readFileSync(file, 'utf8'); const re = /export const (\w+)\s*=\s*createServerFn\(\{ method: '(GET|POST)' \}\)/g;
  const starts: { name: string; method: string; i: number }[] = [];
  for (let m; (m = re.exec(src)); ) starts.push({ name: m[1]!, method: m[2]!, i: m.index });
  return starts.map((s, k) => ({ name: s.name, method: s.method, body: src.slice(s.i, starts[k + 1]?.i ?? src.length) }));
}
const all = files.flatMap(fns);
describe('social server functions', () => {
  it('finds them', () => expect(all.length).toBeGreaterThan(30));
  it('every one needs a signed-in user', () => expect(all.filter((f) => !/requireSupabaseAuth/.test(f.body)).map((f) => f.name)).toEqual([]));
  it('every write (POST) is rate limited', () => expect(all.filter((f) => f.method === 'POST' && !/enforceRateLimit\(/.test(f.body)).map((f) => f.name)).toEqual([]));
  it('chat is limited to 5 messages per 10 seconds', () => {
    for (const n of ['sendPrivate', 'clubSendMessage']) expect(all.find((f) => f.name === n)!.body).toContain('LIMITS.chatBurst, LIMITS.chatWindowMs');
    const l = createLimiter(() => 0); const ok = Array.from({ length: 7 }, () => l.allow('chat:u', LIMITS.chatBurst, LIMITS.chatWindowMs));
    expect(ok).toEqual([true, true, true, true, true, false, false]);
  });
  it('friend requests, invitations and club invites have their own limits', () => {
    for (const n of ['friendRequest', 'inviteFriend', 'clubInvite', 'clubJoin']) expect(all.find((f) => f.name === n)!.body).toMatch(/enforceRateLimit\('[\w-]+', context\.userId, \d+, \d+/);
  });
  it('no function selects an e-mail address', () => { for (const f of files) expect(readFileSync(f, 'utf8')).not.toMatch(/\bemail\b/i); });
});
describe('0036_social.sql', () => {
  const sql = readFileSync(join(dir, '..', '..', '..', 'drizzle', 'migrations', '0036_social.sql'), 'utf8');
  const tables = [...sql.matchAll(/CREATE TABLE public\.(\w+)/g)].map((m) => m[1]!);
  it('creates the tables', () => expect(tables.length).toBeGreaterThanOrEqual(13));
  it('has row level security on every table', () => {
    const missing = tables.filter((t) => !new RegExp(`ALTER TABLE public\.${t}[^;]*ENABLE ROW LEVEL SECURITY|ALTER TABLE public\.\w+ ENABLE ROW LEVEL SECURITY; ALTER TABLE public\.${t} ENABLE|ENABLE ROW LEVEL SECURITY;[^\n]*public\.${t}`).test(sql) && !sql.split('\n').some((l) => /ENABLE ROW LEVEL SECURITY/.test(l) && l.includes(`public.${t} `)));
    expect(missing).toEqual([]);
  });
  it('lets the browser read only (no INSERT / UPDATE / DELETE grant to authenticated)', () => {
    expect(sql).not.toMatch(/GRANT[^;]*\b(INSERT|UPDATE|DELETE)\b[^;]*TO authenticated/i);
  });
  it('keeps the write functions away from the browser (service role only)', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.%s FROM PUBLIC, anon, authenticated/);
    for (const f of ['social_friend_request', 'social_friend_respond', 'social_invite_accept', 'club_kick', 'club_create', 'club_tournament_create']) expect(sql).toContain(`'${f}(`);
    expect((sql.match(/IF coalesce\(auth\.role\(\), ''\) <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'/g) ?? []).length).toBeGreaterThanOrEqual(16);
  });
  it('enforces the numbers of the brief in the database', () => {
    expect(sql).toContain('n >= 200'); expect(sql).toContain('n >= 20 THEN'); expect(sql).toContain("interval '10 minutes'"); expect(sql).toContain('LIMIT 100'); expect(sql).toContain('max_members BETWEEN 2 AND 50');
    expect(sql).toContain('UNIQUE (user_id)'); expect(sql).toMatch(/VALUES \(me, '\[Club\] ' \|\| ttl[^;]*, 0, true\)/); // prize_coins is always 0
  });
  it('has no entry fee and no e-mail column', () => { expect(sql).not.toMatch(/entry_fee|\bemail\b/i); });
});
