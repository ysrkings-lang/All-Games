import { ListOrdered } from 'lucide-react';
import { useState } from 'react';
import { handPoints, type Card } from '@/game/engine';
import { cn } from '@/lib/utils';

/** Small dark badge (gold edge, so it never blends with the red group bars) on the left of the hand: what my hand costs right now (it changes as I arrange the cards). */
export function PointsBadge({ groups, wildRank }: { groups: Card[][]; wildRank: number }) {
  return (
    <div data-testid="points-badge" className="pointer-events-none absolute bottom-[13cqh] left-[0.8cqw] z-10 grid w-[6cqw] min-w-[7.5cqh] place-items-center rounded-[1cqh] border-2 border-gold bg-background/90 py-[0.5cqh] text-foreground shadow-card">
      <span className="text-[length:calc(1.2cqh*var(--tx,1))] font-bold uppercase tracking-wide text-gold">Your points</span>
      <span data-testid="points-badge-value" className="text-[length:calc(3.4cqh*var(--tx,1))] font-extrabold leading-none">{handPoints(groups, wildRank)}</span>
    </div>
  );
}

export interface ScoreLine { name: string; bot?: boolean | undefined; score: string; me: boolean; active?: boolean | undefined }

/** "Scores" button for the top bar: opens a small list of everyone's points. Closed by default, so it never covers the seats. */
export function ScoresButton({ lines }: { lines: ScoreLine[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" data-testid="scores-button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-[0.7cqw] rounded-full bg-background/60 px-[max(2.2cqw,12px)] py-[max(1.8cqh,7px)] text-[length:max(3.6cqh,18px)] font-semibold"><ListOrdered className="h-[max(4.2cqh,18px)] w-[max(4.2cqh,18px)]" />Scores</button>
      {open && (
        <div data-testid="scores-list" role="dialog" aria-label="Live scores" className="absolute right-0 top-full z-40 mt-[1cqh] w-[24cqw] min-w-[26cqh] overflow-hidden rounded-[1.2cqh] border border-gold bg-card/95 text-[length:calc(2.1cqh*var(--tx,1))] shadow-gold">
          <div className="bg-secondary px-[1.2cqw] py-[0.8cqh] font-bold uppercase tracking-wide text-[length:calc(1.8cqh*var(--tx,1))]">Live scores</div>
          {lines.map((l) => (
            <div key={l.name} className={cn('flex items-center justify-between gap-[1cqw] px-[1.2cqw] py-[0.8cqh]', l.me && 'bg-success font-bold text-success-foreground')}>
              <span className="truncate">{l.active ? '▶ ' : ''}{l.me ? 'You' : l.name}{l.bot && !l.me && <span className="ml-[0.4cqw] text-[length:calc(1.1cqh*var(--tx,1))] font-semibold text-gold/70">AI</span>}</span>
              <span className="shrink-0">{l.score === '' ? '0 pts' : /pts/.test(l.score) ? l.score : `${l.score} pts`}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
