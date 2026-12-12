// The real database connection of the Rummy table advance. Its own file so a test can use it without starting the worker (worker.ts starts itself).
import type { SupabaseClient } from '@supabase/supabase-js';
import { coinOutcome } from '@/features/coin-outcome.server';
import { tournamentOnMatchFinished } from '@/features/tournaments.server';
import { recordRummyEvents, rummyLongOfflineIds, rummyOfflineIds } from '@/features/presence/liveness.server';
import type { Match } from '@/game/match';
import type { RummyDeps } from './rummy-advance';

const admin = async () => (await import('@/integrations/supabase/client.server')).supabaseAdmin as unknown as SupabaseClient;

export function realRummyDeps(): RummyDeps {
  return {
    async listPlaying() {
      const r = await (await admin()).from('rooms').select('id,version').eq('status', 'playing').limit(300);
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as { id: string; version: number }[];
    },
    async loadMatch(roomId) {
      const r = await (await admin()).from('game_state').select('state').eq('room_id', roomId).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data?.state as Match | undefined) ?? null;
    },
    async commit(roomId, expected, match, status) {
      const r = await (await admin()).rpc('commit_rummy_state', { rid: roomId, expected, payload: JSON.parse(JSON.stringify(match)), room_status: status });
      if (r.error) throw new Error(r.error.message);
      return Boolean(r.data);
    },
    async finished(roomId, match) {
      await tournamentOnMatchFinished(roomId);
      await coinOutcome(roomId, match, ''); // settles coins only when RUMMY_COIN_STAKES is on
    },
    offline: (roomId) => rummyOfflineIds(roomId),
    offlineLong: (roomId) => rummyLongOfflineIds(roomId),
    record: (roomId, events) => recordRummyEvents(roomId, events),
    now: () => Date.now(),
  };
}

