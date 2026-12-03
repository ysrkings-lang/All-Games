import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { lastThreeGames, popularGames, type GameId, type HomeData, type LiveTable } from './sections';
import { TIER_NAMES } from '@/features/teenpatti/tiers';

const ACT: Record<string, GameId> = { Rummy: 'rummy', 'Teen Patti': 'teenpatti', Aviator: 'aviator', Roulette: 'roulette' };
async function db(): Promise<any> { return (await import('@/integrations/supabase/client.server')).supabaseAdmin; }
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

/** Public, read-only numbers for the home page. Every part is null when its table is missing or the query fails (the page then hides that section). No names, ids of players or emails are returned. */
export const getHomeData = createServerFn({ method: 'GET' }).handler(async (): Promise<HomeData> => {
  const a = await db();
  const [pres, ev, rooms, tp] = await Promise.all([
    a.from('player_presence').select('activity').gt('last_seen_at', ago(120_000)).limit(5000),
    a.from('app_events').select('game').eq('event', 'game_start').gt('created_at', ago(7 * 86_400_000)).limit(20000),
    a.from('rooms').select('id,mode,capacity,match_coins,room_players(count)').eq('kind', 'online').eq('status', 'waiting').gt('created_at', ago(120_000)).limit(12),
    a.from('tp_tables').select('id,name,max_players,tp_seats(is_bot)').eq('is_private', false).in('name', TIER_NAMES).neq('status', 'closed').limit(12),
  ]);
  const online = pres.error ? null : (() => { const byGame: Partial<Record<GameId, number>> = {}; for (const r of pres.data ?? []) { const g = ACT[r.activity as string]; if (g) byGame[g] = (byGame[g] ?? 0) + 1; } return { total: (pres.data ?? []).length, byGame }; })();
  const popular = ev.error ? null : popularGames(ev.data ?? []);
  const live: LiveTable[] = [];
  if (!rooms.error) for (const r of rooms.data ?? []) { const seated = r.room_players?.[0]?.count ?? 0; if (seated < r.capacity) live.push({ id: r.id, game: 'rummy', title: `Rummy · ${r.match_coins} coins`, seatsFree: r.capacity - seated, capacity: r.capacity, href: '/rummy' }); }
  if (!tp.error) for (const t of tp.data ?? []) { const humans = (t.tp_seats ?? []).filter((s: { is_bot: boolean }) => !s.is_bot).length; if (humans > 0 && humans < t.max_players) live.push({ id: t.id, game: 'teenpatti', title: `Teen Patti · ${t.name}`, seatsFree: t.max_players - humans, capacity: t.max_players, href: `/teenpatti/table/${t.id}` }); }
  // No leaderboard source exists yet and no admin "featured game" setting: both stay null and the page falls back or hides.
  return { online, popular: popular && popular.length ? popular : null, liveTables: live.length ? live.slice(0, 6) : null, leaderboard: null, featured: null };
});

/** The signed-in player's last three games (from the game-start events). Empty when migration 0037 is not applied. */
export const getMyRecentGames = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<GameId[]> => {
  const a = await db();
  const r = await a.from('app_events').select('game').eq('user_id', context.userId).eq('event', 'game_start').order('created_at', { ascending: false }).limit(30);
  return r.error ? [] : lastThreeGames(r.data ?? []);
});
