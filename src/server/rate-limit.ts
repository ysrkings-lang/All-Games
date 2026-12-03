// In-memory sliding-window rate limiter (server only).
// The web app runs as ONE PM2 process (see deploy/jsk-rummy/ecosystem.config.cjs), so a plain Map in memory is enough. If the app is ever run as
// several processes, each would count on its own (the limit becomes N times looser) and this must move to the database or Redis.
// Nginx adds a per-IP limit in front of this (deploy/jsk-rummy/nginx/).
export const TOO_MANY = 'Too many requests, wait a moment.';

export function createLimiter(clock: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  let lastSweep = clock();
  return {
    /** Records one request for `key` and returns true if it is allowed: at most `limit` per `windowMs`. A blocked request is not recorded. */
    allow(key: string, limit: number, windowMs: number): boolean {
      const now = clock();
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) { hits.set(key, recent); return false; }
      recent.push(now); hits.set(key, recent);
      if (now - lastSweep > 60_000 || hits.size > 20_000) { // forget people who have been quiet for a while, so the map cannot grow forever
        lastSweep = now;
        for (const [k, v] of hits) if (v.length === 0 || now - (v[v.length - 1] ?? 0) > 10 * 60_000) hits.delete(k);
      }
      return true;
    },
    size: () => hits.size,
  };
}
const shared = createLimiter();

/** Throws "Too many requests, wait a moment." when `who` (a user id, or an IP when signed out) is over `limit` per `windowMs` for this bucket. */
export function enforceRateLimit(bucket: string, who: string, limit: number, windowMs: number): void {
  if (!shared.allow(`${bucket}:${who || 'unknown'}`, limit, windowMs)) throw new Error(TOO_MANY);
}
/** Same check without throwing (for the webhook, which answers with HTTP 429). */
export function rateAllowed(bucket: string, who: string, limit: number, windowMs: number): boolean {
  return shared.allow(`${bucket}:${who || 'unknown'}`, limit, windowMs);
}
