import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { installMode } from './pwa';

const SW = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');
const ORIGIN = 'https://jsk.test';

/** Runs public/sw.js in a sandbox with a fake cache and network, and returns its fetch handler. */
function loadWorker(network: (url: string) => Promise<unknown>) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const store = new Map<string, unknown>();
  const cache = { match: async (r: { url: string }) => store.get(r.url), put: vi.fn(async (r: { url: string }, res: unknown) => { store.set(r.url, res); }), addAll: async () => undefined };
  const caches = { open: async () => cache, match: async (u: string) => (u === '/offline.html' ? 'OFFLINE_PAGE' : undefined), keys: async () => [], delete: async () => true };
  const fetchMock = vi.fn(async (r: { url: string }) => network(r.url));
  const self = { location: new URL(`${ORIGIN}/sw.js?v=test`), addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; }, clients: { claim: async () => undefined }, skipWaiting: vi.fn() };
  vm.runInNewContext(SW, { self, caches, fetch: fetchMock, URL, Headers, Promise });
  const request = (path: string, init: { method?: string; mode?: string; headers?: Record<string, string>; origin?: string } = {}) => ({ url: `${init.origin ?? ORIGIN}${path}`, method: init.method ?? 'GET', mode: init.mode ?? 'no-cors', headers: new Headers(init.headers ?? {}) });
  const run = async (req: ReturnType<typeof request>) => {
    const respondWith = vi.fn();
    listeners['fetch']!({ request: req, respondWith });
    const out = respondWith.mock.calls.length ? await respondWith.mock.calls[0]![0] : undefined;
    return { handled: respondWith.mock.calls.length > 0, out };
  };
  return { run, request, cache, fetchMock, store, listeners, self };
}
const okResponse = () => { const r = { ok: true, type: 'basic', clone: () => r }; return r; };

describe('service worker: static files only, never API or wallet data', () => {
  it('does NOT handle or cache server functions, the API, other sites, writes or signed requests', async () => {
    const w = loadWorker(async () => okResponse());
    const blocked = [
      w.request('/_serverFn/abc123'), w.request('/_serverFn'), w.request('/api/health'), w.request('/api/cbs-webhook'), w.request('/api'),
      w.request('/assets/app.js?_serverFn=1'),
      w.request('/assets/app.js', { method: 'POST' }),
      w.request('/assets/app.js', { headers: { authorization: 'Bearer x' } }),
      w.request('/assets/app.js', { origin: 'https://abc.supabase.co' }),
      w.request('/rest/v1/wallets', { origin: 'https://abc.supabase.co' }),
      w.request('/wallet'), w.request('/'),
    ];
    for (const r of blocked) { const res = await w.run(r); expect(res.handled, `${r.method} ${r.url}`).toBe(false); }
    expect(w.fetchMock).not.toHaveBeenCalled();
    expect(w.cache.put).not.toHaveBeenCalled();
    expect(w.store.size).toBe(0);
  });
  it('caches hashed assets, icons and fonts, and serves them from the cache next time', async () => {
    const w = loadWorker(async () => okResponse());
    for (const path of ['/assets/index-abc.js', '/assets/manrope-latin.woff2', '/icons/icon-192.png', '/manifest.webmanifest']) {
      const first = await w.run(w.request(path)); expect(first.handled, path).toBe(true);
    }
    expect(w.cache.put).toHaveBeenCalledTimes(4);
    w.fetchMock.mockClear();
    const again = await w.run(w.request('/assets/index-abc.js'));
    expect(again.handled).toBe(true); expect(w.fetchMock).not.toHaveBeenCalled();
  });
  it('does not store failed answers', async () => {
    const w = loadWorker(async () => ({ ok: false, type: 'basic', clone() { return this; } }));
    await w.run(w.request('/assets/x.js')); expect(w.cache.put).not.toHaveBeenCalled();
  });
  it('a page opened with no connection shows the offline page; with a connection the network answers and nothing is stored', async () => {
    const off = loadWorker(async () => { throw new Error('offline'); });
    const r = await off.run(off.request('/wallet', { mode: 'navigate' }));
    expect(r.handled).toBe(true); expect(r.out).toBe('OFFLINE_PAGE');
    const on = loadWorker(async () => okResponse());
    const r2 = await on.run(on.request('/wallet', { mode: 'navigate' }));
    expect(r2.handled).toBe(true); expect(on.cache.put).not.toHaveBeenCalled();
    const other = await on.run(on.request('/x', { mode: 'navigate', origin: 'https://elsewhere.test' })); expect(other.handled).toBe(false);
  });
  it('only takes over after the player taps update (SKIP_WAITING)', () => {
    const w = loadWorker(async () => okResponse());
    w.listeners['message']!({ data: { type: 'noise' } }); expect(w.self.skipWaiting).not.toHaveBeenCalled();
    w.listeners['message']!({ data: { type: 'SKIP_WAITING' } }); expect(w.self.skipWaiting).toHaveBeenCalledTimes(1);
  });
});

describe('web app manifest', () => {
  const m = JSON.parse(readFileSync(resolve(process.cwd(), 'public/manifest.webmanifest'), 'utf8'));
  const png = (p: string) => { const b = readFileSync(resolve(process.cwd(), 'public', p.replace(/^\//, ''))); return { sig: b.subarray(0, 8).toString('hex'), w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
  it('has the required fields', () => {
    expect(m.name).toBe('JSK Gaming'); expect(m.short_name).toBe('JSK Gaming');
    expect(m.display).toBe('standalone'); expect(m.start_url).toBe('/'); expect(m.scope).toBe('/');
    expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/i); expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it('has real 192 and 512 icons plus a maskable one', () => {
    const icons = m.icons as { src: string; sizes: string; type: string; purpose?: string }[];
    for (const i of icons) { expect(existsSync(resolve(process.cwd(), 'public', i.src.replace(/^\//, ''))), i.src).toBe(true); const d = png(i.src); expect(d.sig).toBe('89504e470d0a1a0a'); expect(`${d.w}x${d.h}`).toBe(i.sizes); }
    expect(icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
  });
  it('has an offline page that says what to do', () => {
    const html = readFileSync(resolve(process.cwd(), 'public/offline.html'), 'utf8');
    expect(html).toContain('connect to play');
    expect(html).toContain('offline');
  });
});

describe('install button logic', () => {
  const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const IOS_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120 Mobile/15E148 Safari/604.1';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36';
  it('hides when already installed', () => { expect(installMode(IOS, true, false)).toBe('installed'); expect(installMode(ANDROID, true, true)).toBe('installed'); });
  it('Android/desktop uses the browser prompt once it is available', () => { expect(installMode(ANDROID, false, true)).toBe('prompt'); expect(installMode(ANDROID, false, false)).toBe('none'); });
  it('iPhone Safari shows the Share, Add to Home Screen steps', () => { expect(installMode(IOS, false, false)).toBe('ios'); expect(installMode(IOS_CHROME, false, false)).toBe('none'); });
});
