import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { useAccountSession } from '@/features/auth';
import { PING_MS, activityFromPath, type Activity } from './policy';
import { presencePing } from './social.functions';
import { trackSessionPing, trackSessionStart } from '@/features/analytics/track.functions';

/** A short description of this browser (never sent anywhere unhashed). */
const fingerprint = () => [navigator.userAgent, `${screen.width}x${screen.height}x${screen.colorDepth}`, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language, navigator.hardwareConcurrency ?? 0].join('|');

// The live part: Supabase Realtime presence on the channel "online". Only a player id and the game name are shared on it.
// The fallback (works without Realtime): presencePing writes last_seen_at every 60 s and "online" means seen < 2 minutes ago.
type Live = ReadonlyMap<string, Activity | null>;
let live: Live = new Map(); const listeners = new Set<() => void>();
const setLive = (m: Live) => { live = m; listeners.forEach((l) => l()); };
export const useLivePresence = (): Live => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => live, () => live);

/** Mount once inside the signed-in layout. */
export function PresenceBridge() {
  const { user } = useAccountSession(); const path = useRouterState({ select: (s) => s.location.pathname });
  const ping = useServerFn(presencePing); const sStart = useServerFn(trackSessionStart); const sPing = useServerFn(trackSessionPing);
  const sessionRef = useRef(''); const activity = activityFromPath(path);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null); const actRef = useRef<Activity | null>(activity); actRef.current = activity;
  const uid = user?.id;
  useEffect(() => {
    if (!uid) return;
    let ch: ReturnType<typeof supabase.channel> | null = null;
    try {
      ch = supabase.channel('online', { config: { presence: { key: uid } } });
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch!.presenceState() as Record<string, { activity?: Activity | null }[]>; const next = new Map<string, Activity | null>();
        for (const [k, v] of Object.entries(state)) next.set(k, v[v.length - 1]?.activity ?? null);
        setLive(next);
      }).subscribe((s) => { if (s === 'SUBSCRIBED') void ch!.track({ activity: actRef.current }); });
      channelRef.current = ch;
    } catch { /* Realtime not available: the fallback below still works */ }
    return () => { if (ch) void supabase.removeChannel(ch); channelRef.current = null; setLive(new Map()); };
  }, [uid]);
  useEffect(() => { void channelRef.current?.track({ activity }); }, [activity]);
  // analytics: one session per browser tab session (the id lives in sessionStorage); the server records session_start once
  useEffect(() => {
    if (!uid) return;
    try { let id = sessionStorage.getItem('jsk-session'); if (!id) { id = crypto.randomUUID(); sessionStorage.setItem('jsk-session', id); } sessionRef.current = id; } catch { sessionRef.current = crypto.randomUUID(); }
    void sStart({ data: { sessionId: sessionRef.current, fingerprint: fingerprint() } }).catch(() => undefined);
  }, [uid, sStart]);
  useEffect(() => {
    if (!uid) return;
    const run = () => { if (document.visibilityState === 'visible') { void ping({ data: { activity: actRef.current } }).catch(() => undefined); if (sessionRef.current) void sPing({ data: { sessionId: sessionRef.current } }).catch(() => undefined); } };
    run(); const t = setInterval(run, PING_MS); document.addEventListener('visibilitychange', run);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', run); };
  }, [uid, ping, sPing]);
  return null;
}
