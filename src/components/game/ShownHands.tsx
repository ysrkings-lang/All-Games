import { PlayingCard } from './PlayingCard';
import { Badge } from '@/components/ui/badge';
import { GROUP_LABEL, classifyGroup } from '@/game/engine';
import type { Player } from '@/game/table';
import { cn } from '@/lib/utils';

// Small cards: the table's card size (see .game-root in styles.css) scaled down, so a whole hand fits in one row.
const TINY = { ['--cw' as string]: 'max(min(calc(min(6.4cqw, 15cqh) * 1.1), 11.5cqh), 34px)', ['--ch' as string]: 'calc(var(--cw) * 1.4)' } as React.CSSProperties;

/** Why a player has no cards to show. */
const noShowText = (p: Player) => (p.wrongShow ? 'Wrong declaration' : p.left ? 'Left the table' : p.eliminated ? 'Out' : p.dropped ? 'Dropped' : 'Cards not shown');

/**
 * Every player's hand in its groups, each group named (Pure sequence / Sequence / Set / Invalid), with points. The winner is highlighted.
 * `only` limits it to one player (used to show the declarer's hand while the others are still arranging theirs).
 * This is display only: nobody can approve or reject anyone's hand.
 */
// Compact: used inside the declaration panel on the table, where the player's own hand must stay visible and usable below it (smaller cards and text, so the panel is short).
const TINY_COMPACT = { ['--cw' as string]: 'max(min(calc(min(6.4cqw, 15cqh) * 0.85), 8.5cqh), 26px)', ['--ch' as string]: 'calc(var(--cw) * 1.4)' } as React.CSSProperties;
export function ShownHands({ players, wildRank, winnerId, only, compact }: { players: Player[]; wildRank: number; winnerId?: string | undefined; only?: string | undefined; compact?: boolean | undefined }) {
  const list = only ? players.filter((p) => p.id === only) : players;
  return (
    <div data-testid="shown-hands" className={cn('grid gap-[1cqh] text-left', list.length >= 4 && 'grid-cols-2 gap-x-[1.2cqw]')}>
      {list.map((p) => {
        const winner = p.id === winnerId;
        return (
          <div key={p.id} data-testid="shown-hand" data-winner={winner ? 'true' : 'false'} className={cn('rounded-lg border px-[1.2cqw] py-[0.8cqh]', winner ? 'border-gold bg-gold/15' : 'border-border bg-background/40')}>
            <div className={cn('flex flex-wrap items-center justify-between gap-x-[1.5cqw]', compact ? 'text-[length:max(2.6cqh,13px)]' : 'text-[length:max(3.2cqh,16px)]')}>
              <span className="font-bold">{p.name}{p.bot && <span className="ml-[0.6cqw] align-middle text-[length:calc(1.2cqh*var(--tx,1))] font-semibold text-gold/70"></span>}{winner && <span className="ml-[0.8cqw] rounded bg-gold px-[0.6cqw] text-[length:max(2.2cqh,12px)] font-extrabold text-primary-foreground">WINNER</span>}</span>
              <span data-testid="shown-points" className={cn(compact ? 'text-[length:max(3.2cqh,15px)]' : 'text-[length:max(4.4cqh,20px)]', 'font-black', winner ? 'text-success' : 'text-gold')}>{p.score ?? 0} pts</span>
            </div>
            {p.shown?.length ? (
              <div className="mt-[0.6cqh] flex flex-wrap items-end gap-x-[1.2cqw] gap-y-[0.6cqh]">
                {p.shown.map((g, gi) => {
                  const kind = classifyGroup(g, wildRank);
                  return (
                    <div key={gi} data-testid="shown-group" data-kind={kind} className="flex flex-col items-center">
                      <div className="flex" style={compact ? TINY_COMPACT : TINY}>
                        {g.map((c, i) => <PlayingCard key={c.id} card={c} wild={c.rank === wildRank} style={{ marginLeft: i ? 'calc(var(--cw) * -0.5)' : 0 }} />)}
                      </div>
                      <span className={cn('mt-[0.3cqh] font-semibold', compact ? 'text-[length:max(2.1cqh,11px)]' : 'text-[length:max(2.6cqh,12px)]', kind === 'invalid' ? 'text-destructive' : kind === 'pure' ? 'text-success' : 'text-muted-foreground')}>{GROUP_LABEL[kind]}</span>
                    </div>
                  );
                })}
              </div>
            ) : <p className="mt-[0.4cqh] text-[length:max(2.1cqh,12px)] text-muted-foreground">{noShowText(p)}</p>}
          </div>
        );
      })}
    </div>
  );
}
