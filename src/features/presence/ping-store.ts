// The last connection round-trip time, measured by the game heartbeat (it already calls the server every 5 seconds). The table shows it as "86ms".
// null = the last call failed (offline) or nothing has been measured yet. Browser-only state, nothing is sent anywhere.
type Listener = () => void;
let last: number | null = null;
const listeners = new Set<Listener>();
export const recordPing = (ms: number | null): void => { const next = ms === null ? null : Math.max(1, Math.round(ms)); if (next === last) return; last = next; listeners.forEach((l) => l()); };
export const getPing = (): number | null => last;
export const subscribePing = (l: Listener): (() => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** green up to 150 ms, amber up to 400 ms, red above that or offline */
export const pingTone = (ms: number | null): 'good' | 'slow' | 'bad' | 'none' => (ms === null ? 'none' : ms <= 150 ? 'good' : ms <= 400 ? 'slow' : 'bad');
