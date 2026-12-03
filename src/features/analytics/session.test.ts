import { describe, expect, it } from 'vitest';
import { startSession, type EventRow, type SessionStore } from './session.server';
import { hashValue, ipFromHeaders, shortHash } from './hash.server';

function fake(login: { at: string; method: string } | null = null) {
  const sessions = new Set<string>(); const events: EventRow[] = []; const devices: string[] = []; let lastLoginEvent: string | null = null;
  const store: SessionStore = {
    async insertSession(r) { if (sessions.has(r.id)) return false; sessions.add(r.id); return true; },
    async insertEvent(r) { events.push(r); if (r.event === 'login') lastLoginEvent = r.created_at ?? null; },
    async upsertDevice(u, ip, d) { devices.push(`${u}|${ip}|${d}`); },
    async latestLogin() { return login; }, async latestLoginEvent() { return lastLoginEvent; },
  };
  return { store, events, devices, sessions };
}
const base = { userId: 'u1', ipHash: 'iphash', deviceHash: 'devhash' };
describe('event tracking writes once per action', () => {
  it('a session start writes ONE session_start, however many times the page calls it', async () => {
    const f = fake();
    for (const _ of [1, 2, 3]) await startSession(f.store, { ...base, sessionId: 's1' });
    expect(f.events.filter((e) => e.event === 'session_start')).toHaveLength(1); expect(f.devices).toHaveLength(1); expect(f.sessions.size).toBe(1);
  });
  it('a new browser session is a new event', async () => {
    const f = fake(); await startSession(f.store, { ...base, sessionId: 's1' }); await startSession(f.store, { ...base, sessionId: 's2' });
    expect(f.events.filter((e) => e.event === 'session_start')).toHaveLength(2);
  });
  it('a login event is written once per sign-in, not once per session', async () => {
    const f = fake({ at: '2026-12-01T10:00:00.000Z', method: 'password' });
    await startSession(f.store, { ...base, sessionId: 's1' }); await startSession(f.store, { ...base, sessionId: 's2' });
    expect(f.events.filter((e) => e.event === 'login')).toHaveLength(1);
    expect(f.events.find((e) => e.event === 'login')).toMatchObject({ user_id: 'u1', meta: { method: 'password' } });
  });
  it('a player who never signed in through the form (no login row) gets no login event', async () => {
    const f = fake(null); await startSession(f.store, { ...base, sessionId: 's1' }); expect(f.events.map((e) => e.event)).toEqual(['session_start']);
  });
});
describe('hashes', () => {
  it('are stable, salted per kind, and never contain the raw value', () => {
    const h = hashValue('ip', '203.0.113.7'); expect(h).toBe(hashValue('ip', '203.0.113.7')); expect(h).not.toContain('203'); expect(h).toHaveLength(32);
    expect(hashValue('device', '203.0.113.7')).not.toBe(h);
  });
  it('reads the IP from the proxy header and shows only a short hash on screens', () => {
    const h = new Headers({ 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }); expect(ipFromHeaders(h)).toBe('198.51.100.9');
    expect(shortHash('abcdef0123456789')).toBe('abcdef…');
  });
});
