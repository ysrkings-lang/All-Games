import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createStats, percentile } from './stats';
import { healthPayload } from './health';
import { classifyError, scrub, userIdFromAuthHeader } from './errors';
import { ALERT, createRunTracker, evaluateAlerts, newAlertState } from '@/server/alerts';
import { sendTelegram, telegramConfigured } from '@/server/telegram';

describe('response-time stats', () => {
  it('nearest-rank p50 / p95', () => { const s = Array.from({ length: 100 }, (_, i) => i + 1); expect(percentile(s, 50)).toBe(50); expect(percentile(s, 95)).toBe(95); expect(percentile([], 95)).toBe(0); expect(percentile([7], 95)).toBe(7); });
  it('records per function, counts errors, keeps the last 500 samples, sorts by p95', () => {
    const st = createStats(500, 300, () => 1); for (let i = 1; i <= 600; i++) st.record('slow', i, i % 100 !== 0); st.record('fast', 5, true);
    const [a, b] = st.snapshot(); expect(a!.name).toBe('slow'); expect(a!.calls).toBe(600); expect(a!.errors).toBe(6); expect(b!.p50).toBe(5);
    expect(a!.p50).toBeGreaterThan(300); // only the newest 500 samples (101..600)
  });
  it('is capped so it cannot grow forever', () => { const st = createStats(5, 3); for (const n of ['a', 'b', 'c', 'd', 'e']) st.record(n, 1, true); expect(st.size()).toBe(3); });
});
describe('public health endpoint has no private data', () => {
  it('answers only ok + version', () => { expect(healthPayload('2026-12-01')).toEqual({ ok: true, version: '2026-12-01' }); expect(Object.keys(healthPayload('x'))).toEqual(['ok', 'version']); });
  it('the route reads no environment, no database and no user', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'routes', 'api.health.ts'), 'utf8');
    expect(src).not.toMatch(/process\.env|supabase|getRequest|cookie|authorization/i); expect(src).toContain('status: 200');
  });
});
describe('error logging', () => {
  it('classifies crashes and refusals', () => {
    expect(classifyError(new TypeError('x is undefined'))).toBe('error'); expect(classifyError(new Error('fetch failed'))).toBe('error'); expect(classifyError(new Error('Not enough coins'))).toBe('warn'); expect(classifyError({ statusCode: 403 })).toBe('warn');
  });
  it('removes e-mails, long tokens and disk paths, and trims', () => {
    const t = scrub('failed for a.b@example.com token ' + 'x'.repeat(60) + ' at C:\\Users\\HP\\proj\\src\\file.ts', 500);
    expect(t).not.toMatch(/example\.com|x{40}|Users/); expect(scrub('word '.repeat(300), 500)).toHaveLength(500);
  });
  it('reads the user id from a token without verifying it (only to hash it)', () => {
    const p = Buffer.from(JSON.stringify({ sub: 'user-1' })).toString('base64url'); expect(userIdFromAuthHeader(`Bearer aaa.${p}.sig`)).toBe('user-1'); expect(userIdFromAuthHeader('Bearer junk')).toBeNull(); expect(userIdFromAuthHeader(null)).toBeNull();
  });
  it('the logger stores a hash of the user, never the id', () => { const src = readFileSync(join(__dirname, 'monitor.server.ts'), 'utf8'); expect(src).toContain("hashValue('user'"); const line = src.split(String.fromCharCode(10)).find((l) => l.includes("from('app_errors')"))!; expect(line).not.toMatch(/user_id/); expect(line).toContain('user_hash'); });
});
describe('alerts', () => {
  const T = 1_000_000_000_000; const quiet = { taskStreaks: {}, siteFailStreak: 0, errorsLast10Min: 0 };
  it('nothing happens when all is well', () => expect(evaluateAlerts(quiet, newAlertState(), T).messages).toEqual([]));
  it('a task failing 5 times in a row alerts, 4 does not', () => {
    expect(evaluateAlerts({ ...quiet, taskStreaks: { rummy: 4 } }, newAlertState(), T).messages).toEqual([]);
    expect(evaluateAlerts({ ...quiet, taskStreaks: { rummy: 5 } }, newAlertState(), T).messages[0]).toContain('"rummy"');
  });
  it('more than 50 errors in 10 minutes alerts, exactly 50 does not', () => {
    expect(evaluateAlerts({ ...quiet, errorsLast10Min: 50 }, newAlertState(), T).messages).toEqual([]); expect(evaluateAlerts({ ...quiet, errorsLast10Min: 51 }, newAlertState(), T).messages[0]).toContain('51');
  });
  it('the site check needs 2 failures; the same alert is not repeated for 30 minutes; recovery sends one message', () => {
    let s = newAlertState(); let r = evaluateAlerts({ ...quiet, siteFailStreak: 1 }, s, T); expect(r.messages).toEqual([]);
    r = evaluateAlerts({ ...quiet, siteFailStreak: 2 }, s, T); expect(r.messages).toHaveLength(1); s = r.state;
    expect(evaluateAlerts({ ...quiet, siteFailStreak: 3 }, s, T + 60_000).messages).toEqual([]);
    expect(evaluateAlerts({ ...quiet, siteFailStreak: 3 }, s, T + ALERT.cooldownMs).messages).toHaveLength(1);
    const back = evaluateAlerts(quiet, s, T + 120_000); expect(back.messages[0]).toContain('OK again'); expect(evaluateAlerts(quiet, back.state, T + 180_000).messages).toEqual([]);
  });
  it('the run tracker counts failures in a row and resets on success', () => {
    const t = createRunTracker(); for (let i = 0; i < 5; i++) t.record('x', false, 'boom', i); expect(t.streaks()['x']).toBe(5); t.record('x', true, null, 6); expect(t.streaks()['x']).toBe(0); expect(t.rows()[0]!.fails).toBe(5);
  });
});
describe('telegram', () => {
  it('does nothing and does not fail without a bot token', async () => { expect(telegramConfigured({})).toBe(false); expect(await sendTelegram('hi', {}, (() => { throw new Error('must not call'); }) as any)).toBe(false); });
  it('posts to the bot API and never returns or logs the token', async () => {
    let url = ''; let body = '';
    const ok = await sendTelegram('hello', { TELEGRAM_BOT_TOKEN: 'SECRET123', TELEGRAM_CHAT_ID: '42' }, (async (u: any, init: any) => { url = String(u); body = String(init.body); return { ok: true } as Response; }) as any);
    expect(ok).toBe(true); expect(url).toContain('/botSECRET123/sendMessage'); expect(JSON.parse(body)).toMatchObject({ chat_id: '42', text: 'hello' });
  });
  it('a network error is a false, not a crash', async () => expect(await sendTelegram('x', { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1' }, (async () => { throw new Error('offline'); }) as any)).toBe(false));
});
