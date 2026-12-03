import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, JskBadge, SkeletonBlock } from '@/components/jsk/kit';
import { myGameHistory } from '@/features/game-history/game-history.functions';
import { GAME_IDS, GAME_LABEL, type GameHistory, type GameId, type GameResult } from '@/features/game-history/classify';
import { cn } from '@/lib/utils';

type Data = GameHistory & { days: number; truncated?: boolean };
export const signed = (n: number) => (n > 0 ? `+${n.toLocaleString('en-IN')}` : n < 0 ? `−${Math.abs(n).toLocaleString('en-IN')}` : '0');
const tone = (n: number) => (n > 0 ? 'text-success' : n < 0 ? 'text-destructive' : 'text-muted-foreground');
const LABEL: Record<GameResult['outcome'], string> = { won: 'Won', lost: 'Lost', even: 'Even', in_play: 'In play' };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** What the player won and lost in each game, and the latest results from all four. Pure view: the data comes from `useGameResults`. */
export function GameResultsView({ data }: { data: Data }) {
  const [filter, setFilter] = useState<GameId | 'all'>('all');
  const list = data.recent.filter((r) => filter === 'all' || r.game === filter);
  const none = data.total.played === 0 && data.recent.length === 0;
  return (
    <section data-testid="game-results" aria-labelledby="gr-h" className="my-8">
      <h2 id="gr-h" className="mb-1 text-xl font-bold">My results in every game</h2>
      <p className="mb-4 text-sm text-muted-foreground">Coins you won and lost in the last {data.days} days. One line per Rummy match, Teen Patti round, Aviator bet or Roulette spin.</p>
      {none ? <EmptyState title="No games yet">Play any game and your wins and losses show up here.</EmptyState> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {GAME_IDS.map((g) => { const s = data.summaries[g]; return (
              <div key={g} data-testid={`gr-card-${g}`} className="rounded-xl border border-border bg-card p-4">
                <p className="text-sm text-muted-foreground">{GAME_LABEL[g]}</p>
                <p data-testid={`gr-net-${g}`} className={cn('mt-1 text-2xl font-bold tabular-nums', tone(s.net))}>{signed(s.net)}</p>
                <p className="text-xs text-muted-foreground">coins net</p>
                <p className="mt-2 text-sm">Played {s.played} · Won {s.won} · Lost {s.lost}</p>
                <p className="text-xs text-muted-foreground"><span className="text-success">Gained {s.gained.toLocaleString('en-IN')}</span> · <span className="text-destructive">Lost {s.lostCoins.toLocaleString('en-IN')}</span></p>
                {s.inPlay > 0 && <p className="mt-1 text-xs text-gold">{s.inPlay} in play now</p>}
              </div>); })}
          </div>
          <p data-testid="gr-total" className="mt-3 text-sm">All games: <strong className={tone(data.total.net)}>{signed(data.total.net)} coins</strong> <span className="text-muted-foreground">({data.total.played} played · gained {data.total.gained.toLocaleString('en-IN')} · lost {data.total.lostCoins.toLocaleString('en-IN')})</span></p>
          <div role="group" aria-label="Show results of" className="mt-4 flex flex-wrap gap-2">
            {(['all', ...GAME_IDS] as const).map((g) => <button key={g} type="button" data-testid={`gr-filter-${g}`} aria-pressed={filter === g} onClick={() => setFilter(g)} className={cn('min-h-11 rounded-full border px-4 text-sm', filter === g ? 'border-gold bg-gold/15 text-gold' : 'border-border text-muted-foreground')}>{g === 'all' ? 'All games' : GAME_LABEL[g]}</button>)}
          </div>
          <ul data-testid="gr-list" className="mt-3 divide-y divide-border rounded-xl border border-border">
            {list.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No results in this game yet.</li>}
            {list.map((r) => (
              <li key={`${r.game}-${r.key}`} data-testid="gr-row" className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="flex min-w-0 items-center gap-2"><JskBadge tone={r.outcome === 'won' ? 'success' : r.outcome === 'lost' ? 'ruby' : 'neutral'}>{LABEL[r.outcome]}</JskBadge><span className="truncate font-medium">{GAME_LABEL[r.game]}</span></span>
                <span className="flex shrink-0 items-center gap-3"><span className="text-xs text-muted-foreground">{when(r.at)}</span><strong className={cn('w-20 text-right tabular-nums', tone(r.outcome === 'in_play' ? 0 : r.net))}>{r.outcome === 'in_play' ? '…' : signed(r.net)}</strong></span>
              </li>))}
          </ul>
          {data.truncated && <p className="mt-2 text-xs text-muted-foreground">Showing the most recent activity only.</p>}
        </>
      )}
    </section>
  );
}

/** The dashboard section: loads the player's history from the server. */
export function GameResults() {
  const q = useQuery({ queryKey: ['game-history'], queryFn: () => myGameHistory(), staleTime: 15_000, refetchOnWindowFocus: true });
  if (q.isLoading) return <section aria-label="Loading your results" className="my-8"><SkeletonBlock className="h-40 w-full" /></section>;
  if (q.isError || !q.data) return <section className="my-8"><EmptyState title="Your game results could not be loaded">Please refresh the page in a moment.</EmptyState></section>;
  return <GameResultsView data={q.data} />;
}
