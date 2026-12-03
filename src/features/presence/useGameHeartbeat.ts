import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { HEARTBEAT_MS, type HeartbeatGame } from '@/game/liveness';
import { gameHeartbeat } from './heartbeat.functions';
import { recordPing } from './ping-store';

/** While `enabled`, ping the server every 5 seconds so it knows this browser is still in the game.
 *  When the connection is lost and comes back, the page refetches its game state straight away (the seat, table or bet is on the server, so it is restored)
 *  and shows a "Reconnected" toast. While the connection is down it retries every 2 seconds, and the browser's own "online" event triggers an immediate try,
 *  so the page is back within about 3 seconds. */
export const RETRY_MS = 2_000;
export function useGameHeartbeat(game: HeartbeatGame, ref: string | null, enabled = true): void {
  const ping = useServerFn(gameHeartbeat);
  const pingRef = useRef(ping); pingRef.current = ping;
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let stopped = false; let timer: ReturnType<typeof setTimeout> | undefined; let down = false; let busy = false;
    const schedule = (ms: number) => { if (!stopped) { clearTimeout(timer); timer = setTimeout(() => void tick(), ms); } };
    async function tick() {
      if (stopped || busy) return;
      busy = true;
      try {
        const t0 = performance.now();
        await pingRef.current({ data: { game, ref } });
        recordPing(performance.now() - t0);
        if (down) { down = false; toast.success('Reconnected'); void qc.invalidateQueries(); } // a server answer of any kind means the network is back
        schedule(HEARTBEAT_MS);
      } catch {
        down = true; // the request itself failed: no network
        recordPing(null);
        schedule(RETRY_MS);
      } finally { busy = false; }
    }
    const onOnline = () => { void tick(); };
    const onOffline = () => { down = true; };
    const onVisible = () => { if (document.visibilityState === 'visible') void tick(); };
    window.addEventListener('online', onOnline); window.addEventListener('offline', onOffline); document.addEventListener('visibilitychange', onVisible);
    void tick();
    return () => { stopped = true; clearTimeout(timer); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); document.removeEventListener('visibilitychange', onVisible); };
  }, [game, ref, enabled, qc]);
}
