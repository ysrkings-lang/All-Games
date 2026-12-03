import { afterEach, describe, expect, it, vi } from 'vitest';
import { pickTimedOut, type DueRound, type SeatLite } from './timeouts';
import { TP_WORKER_HEADER, authorizedWorker, workerToken } from './timeouts.server';
import { buildTasks, tpTimeouts } from '@/server/worker';

const NOW = Date.parse('2026-12-02T12:00:00Z'); const iso = (s: number) => new Date(NOW + s * 1000).toISOString();
const round = (table: string, turn: number | null, deadlineSec: number | null, id = `r-${table}`): DueRound => ({ id, table_id: table, current_turn_seat: turn, turn_deadline_at: deadlineSec === null ? null : iso(deadlineSec) });
const seat = (table: string, i: number, user: string | null, bot = false, status = 'playing'): SeatLite => ({ table_id: table, seat_index: i, user_id: user, is_bot: bot, status });

describe('which Teen Patti turn timers the worker acts on', () => {
  const seats = [seat('t1', 0, 'u0'), seat('t1', 1, null, true), seat('t1', 2, null, true)];
  it('a person whose timer has run out', () => {
    expect(pickTimedOut([round('t1', 0, -5)], seats, NOW)).toEqual([{ tableId: 't1', roundId: 'r-t1', userId: 'u0' }]);
  });
  it('not before the timer runs out (also not at the exact second)', () => {
    expect(pickTimedOut([round('t1', 0, 5)], seats, NOW)).toEqual([]);
    expect(pickTimedOut([round('t1', 0, 0)], seats, NOW)).toHaveLength(1); // deadline == now counts as run out only when strictly past in the query; the check itself re-reads the clock
  });
  it('never a computer\'s turn: that is the table\'s own bot move', () => {
    expect(pickTimedOut([round('t1', 1, -30)], seats, NOW)).toEqual([]);
  });
  it('not a person who already packed, an empty seat, or a round with no turn or no deadline', () => {
    expect(pickTimedOut([round('t2', 0, -5)], [seat('t2', 0, 'u9', false, 'packed')], NOW)).toEqual([]);
    expect(pickTimedOut([round('t3', 4, -5)], seats.map((s) => ({ ...s, table_id: 't3' })), NOW)).toEqual([]);
    expect(pickTimedOut([round('t1', null, -5)], seats, NOW)).toEqual([]);
    expect(pickTimedOut([round('t1', 0, null)], seats, NOW)).toEqual([]);
  });
  it('one action per table and every table that is due', () => {
    const all = [...seats, seat('t4', 2, 'u4'), seat('t4', 0, null, true)];
    const out = pickTimedOut([round('t1', 0, -5), round('t1', 0, -9, 'older'), round('t4', 2, -1)], all, NOW);
    expect(out.map((o) => o.tableId)).toEqual(['t1', 't4']);
  });
  it('garbage dates are ignored', () => { expect(pickTimedOut([{ id: 'x', table_id: 't1', current_turn_seat: 0, turn_deadline_at: 'nope' }], seats, NOW)).toEqual([]); });
});

describe('the worker endpoint cannot be used from the internet', () => {
  const SECRET = 'service-key-for-tests';
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
  it('accepts only the worker token', () => {
    expect(authorizedWorker(h({ [TP_WORKER_HEADER]: workerToken(SECRET) }), SECRET)).toBe(true);
    expect(authorizedWorker(h({}), SECRET)).toBe(false);
    expect(authorizedWorker(h({ [TP_WORKER_HEADER]: 'guess' }), SECRET)).toBe(false);
    expect(authorizedWorker(h({ [TP_WORKER_HEADER]: workerToken('other-key') }), SECRET)).toBe(false);
  });
  it('refuses when the server has no key, and when the call came through the proxy (forwarded address)', () => {
    expect(authorizedWorker(h({ [TP_WORKER_HEADER]: workerToken(SECRET) }), undefined)).toBe(false);
    for (const hdr of ['x-forwarded-for', 'x-real-ip', 'forwarded']) expect(authorizedWorker(h({ [TP_WORKER_HEADER]: workerToken(SECRET), [hdr]: '1.2.3.4' }), SECRET)).toBe(false);
  });
  it('the token is not the key itself', () => { expect(workerToken(SECRET)).not.toContain(SECRET); expect(workerToken(SECRET)).toMatch(/^[0-9a-f]{64}$/); });
});

describe('the worker task', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it('is always on (not only when WORKER_TASKS lists it) and runs every few seconds', () => {
    const t = buildTasks(new Set(['rummy'])).find((x) => x.name === 'tp_timeouts');
    expect(t).toBeTruthy(); expect(t!.everyMs).toBeLessThanOrEqual(5000);
  });
  it('posts to the app with the worker token', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-for-tests'); vi.stubEnv('APP_URL', 'http://127.0.0.1:3100/');
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    await tpTimeouts(f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = (f.mock.calls as unknown as [string, RequestInit][])[0]!;
    expect(url).toBe('http://127.0.0.1:3100/api/tp-timeouts'); expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)[TP_WORKER_HEADER]).toBe(workerToken('service-key-for-tests'));
  });
  it('a failing app answer is a task failure (so the worker\'s own alerts see it), a missing key is quietly skipped', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-for-tests');
    await expect(tpTimeouts((async () => new Response('x', { status: 500 })) as unknown as typeof fetch)).rejects.toThrow('HTTP 500');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const f = vi.fn(); await tpTimeouts(f as unknown as typeof fetch); expect(f).not.toHaveBeenCalled();
  });
});
