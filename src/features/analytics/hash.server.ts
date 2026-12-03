// Server only. Salted hashes of an IP address and a device fingerprint. The raw values are never stored, logged or returned.
import { createHmac } from 'node:crypto';

function salt(): string {
  // ANALYTICS_SALT in .env if set; otherwise a value derived from the service key (never printed). Changing it makes old hashes unmatchable.
  return process.env['ANALYTICS_SALT'] || `jsk:${process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? 'dev'}`;
}
export const hashValue = (kind: 'ip' | 'device' | 'user', value: string): string => createHmac('sha256', salt()).update(`${kind}:${value}`).digest('hex').slice(0, 32);
/** The visitor's IP from the proxy headers (Nginx sets X-Real-IP / X-Forwarded-For). */
export function ipFromHeaders(h: { get(name: string): string | null }): string {
  const xff = h.get('x-forwarded-for')?.split(',')[0]?.trim(); const real = h.get('x-real-ip')?.trim();
  return (real || xff || '').slice(0, 64);
}
/** Only the shape of an address, for the admin screens: never the full IP. */
export const shortHash = (h: string | null | undefined): string => (h ? `${h.slice(0, 6)}…` : '');
