import { Trophy } from 'lucide-react';
import { PlayingCard } from './PlayingCard';
import { classifyGroup } from '@/game/engine';
import type { Player } from '@/game/table';
import { cn } from '@/lib/utils';

// Card size: like the declaration panel, but never wider than 4.6cqw, so all of a player's groups (13 cards) always stay in ONE row.
const CARDS = { ['--cw' as string]: 'max(min(calc(min(6.4cqw, 15cqh) * 1.1), 11.5cqh, 4.6cqw), 22px)', ['--ch' as string]: 'calc(var(--cw) * 1.4)' } as React.CSSProperties;
const COLS = 'grid-cols-[minmax(4.5rem,1.1fr)_minmax(3rem,0.6fr)_minmax(0,4.2fr)_minmax(3rem,0.6fr)_minmax(4rem,0.8fr)]';

/** Rows of the result table: the winner first, then the lowest score to the highest. */
export function resultRows(players: Player[], winnerId?: string): Player[] {
  return players.map((p, i) => ({ p, i })).sort((a, b) => (b.p.id === winnerId ? 1 : 0) - (a.p.id === winnerId ? 1 : 0) || (a.p.score ?? 0) - (b.p.score ?? 0) || a.i - b.i).map((r) => r.p);
}
const noShow = (p: Player) => (p.wrongShow ? 'Wrong declaration' : p.left ? 'Left the table' : p.eliminated ? 'Out' : p.dropped ? 'Dropped' : 'Cards not shown');

/**
 * End-of-deal result table (display only): who won, each player's final groups (green bar = valid, red = invalid), the game score from the deal result,
 * and the won amount. `amounts` holds only what the server's settlement record says for a player (never worked out here); a player without an entry shows "—".
 */
export function DealResult({ gameId, players, wildRank, winnerId, amounts, secondsLeft, continues, onLeave, onContinue, busy, note }: {
  note?: string | undefined;
  gameId: string; players: Player[]; wildRank: number; winnerId?: string | undefined;
  amounts?: Record<string, number | null | undefined> | undefined;
  secondsLeft: number; continues: boolean; onLeave: () => void; onContinue: () => void; busy?: boolean | undefined;
}) {
  const rows = resultRows(players, winnerId);
  return (
    <div className="absolute inset-0 z-50 grid place-items-center bg-background/70 animate-in fade-in" data-testid="deal-result">
      <div className="flex max-h-[94cqh] w-[92cqw] flex-col overflow-hidden rounded-xl border border-border bg-card text-center shadow-gold animate-in zoom-in-95">
        <div data-testid="result-game-id" className="border-b border-border px-[2cqw] py-[1.6cqh] text-left text-[length:max(3cqh,14px)] font-semibold">Game ID: {gameId}</div>
        <div className="min-h-0 flex-1 overflow-auto px-[1.5cqw] py-[1cqh]">
          <div className="min-w-[34rem]">
            <div className={cn('grid items-center gap-x-[1cqw] px-[1cqw] py-[1cqh] text-[length:max(2.6cqh,12px)] font-semibold text-muted-foreground', COLS)}>
              <span>User Name</span><span>Result</span><span>Cards</span><span>Game Score</span><span>Won Amount</span>
            </div>
            {rows.map((p) => {
              const win = p.id === winnerId, amount = amounts?.[p.id];
              return (
                <div key={p.id} data-testid="result-row" data-winner={win ? 'true' : 'false'} className={cn('mb-[0.8cqh] grid items-center gap-x-[1cqw] rounded-lg px-[1cqw] py-[1cqh] text-[length:max(2.8cqh,13px)]', COLS, win ? 'bg-gold/15' : 'bg-background/40')}>
                  <span data-testid="result-name" className="truncate font-bold" title={p.name}>{p.name}</span>
                  <span data-testid="result-status" className="grid place-items-center">
                    {win ? <Trophy aria-label="Winner" className="h-[max(5cqh,22px)] w-[max(5cqh,22px)] text-gold" /> : <span className={p.dropped && !p.wrongShow ? 'text-muted-foreground' : 'text-destructive'}>{p.dropped && !p.wrongShow ? 'Dropped' : 'Lost'}</span>}
                  </span>
                  {p.shown?.length ? (
                    <span className="flex flex-nowrap items-end justify-center gap-x-[1cqw]">
                      {p.shown.map((g, gi) => {
                        const kind = classifyGroup(g, wildRank);
                        return (
                          <span key={gi} data-testid="result-group" data-kind={kind} className="flex flex-col items-stretch">
                            <span className="flex" style={CARDS}>{g.map((c, i) => <PlayingCard key={c.id} card={c} wild={c.rank === wildRank} style={{ marginLeft: i ? 'calc(var(--cw) * -0.5)' : 0 }} />)}</span>
                            <span data-testid="result-bar" className={cn('mt-[0.3cqh] h-[max(1.2cqh,5px)] rounded-sm', kind === 'invalid' ? 'bg-destructive' : 'bg-success')} />
                          </span>
                        );
                      })}
                    </span>
                  ) : <span className="text-[length:max(2.2cqh,12px)] text-muted-foreground">{noShow(p)}</span>}
                  <span data-testid="result-score" className="font-bold">{p.score ?? 0}</span>
                  <span data-testid="result-amount" className={cn('font-bold', typeof amount === 'number' && (amount > 0 ? 'text-success' : amount < 0 ? 'text-destructive' : ''))}>
                    {typeof amount === 'number' ? `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${Math.abs(amount).toLocaleString('en-IN')}` : '—'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        {note && <p className="border-t border-border px-[2cqw] py-[0.8cqh] text-[length:max(2.2cqh,12px)] text-muted-foreground">{note}</p>}
        <div className="flex items-center justify-between gap-[2cqw] border-t border-border px-[2cqw] py-[1.4cqh]">
          <button type="button" data-testid="result-leave" onClick={onLeave} disabled={busy} className="text-[length:max(3cqh,14px)] underline underline-offset-4 disabled:opacity-40">Leave Table</button>
          <p role="status" data-testid="result-countdown" className="text-[length:max(3cqh,14px)] font-semibold">
            {secondsLeft > 0 ? `${continues ? 'Next game starts' : 'Returning to lobby'} in ${secondsLeft} second(s)` : continues ? 'Preparing next game…' : 'Returning to lobby…'}
          </p>
          <button type="button" data-testid="result-continue" onClick={onContinue} disabled={busy} className="min-h-[max(8cqh,38px)] rounded-lg bg-success px-[3cqw] text-[length:max(3cqh,14px)] font-bold text-success-foreground shadow-card active:scale-95 disabled:opacity-40">Continue</button>
        </div>
      </div>
    </div>
  );
}
