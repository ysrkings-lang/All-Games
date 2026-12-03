import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** JSK shared components: GameCard, StatCard, SectionHeader, Badge, Skeleton loaders, EmptyState. The toast is Sonner, restyled in components/ui/sonner.tsx. */

export const GOLD_BUTTON = '[background:var(--gradient-gold)] text-[oklch(0.22_0.04_70)] font-bold shadow-[var(--glow-gold)] transition duration-150 hover:brightness-110 active:scale-[0.97]';
export const GHOST_BUTTON = 'border border-gold/60 text-foreground transition duration-150 hover:bg-white/10';

export function SectionHeader({ title, action, id, children }: { title: string; action?: ReactNode; id?: string; children?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 id={id} className="font-display text-xl font-bold tracking-wide text-gold sm:text-2xl"><span className="text-gold">{title}</span></h2>
        {children && <p className="mt-0.5 text-sm text-muted-foreground">{children}</p>}
      </div>
      {action}
    </div>
  );
}

type Tone = 'gold' | 'ruby' | 'neutral' | 'success';
const TONES: Record<Tone, string> = {
  gold: 'border-gold/50 bg-gold/15 text-gold',
  ruby: 'border-ruby/60 bg-ruby/20 text-[oklch(0.85_0.09_22)]',
  neutral: 'border-white/20 bg-white/10 text-foreground/90',
  success: 'border-success/50 bg-success/15 text-[oklch(0.85_0.14_145)]',
};
export function JskBadge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide', TONES[tone], className)}>{children}</span>;
}

export function StatCard({ label, value, hint, icon, testId, className }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode; testId?: string; className?: string }) {
  return (
    <div data-testid={testId} className={cn('rounded-[var(--radius-card)] border border-gold/25 bg-[var(--gradient-panel)] p-4 shadow-[var(--shadow-sm)]', className)}>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">{icon}<span>{label}</span></div>
      <p className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className="rounded-[var(--radius-card)] border border-dashed border-gold/30 bg-white/[0.03] px-4 py-8 text-center">
      <p className="font-display text-lg text-foreground">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** A placeholder block that shimmers while data loads (static for people who prefer less motion, see styles.css). */
export function SkeletonBlock({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('jsk-shimmer rounded-xl', className)} />;
}
export function SkeletonCard() {
  return <div role="status" aria-label="Loading" className="rounded-[var(--radius-card)] border border-white/10 bg-white/[0.03] p-3"><SkeletonBlock className="aspect-[4/3] w-full" /><SkeletonBlock className="mt-3 h-4 w-2/3" /><SkeletonBlock className="mt-2 h-3 w-1/2" /></div>;
}

export type GameRoute = '/rummy' | '/aviator' | '/roulette' | '/teenpatti';
export interface GameCardProps {
  id: string;
  name: string;
  tagline: string;
  art: string;
  to: GameRoute | null;
  online?: number | null;
  featured?: boolean;
  width?: number;
  height?: number;
}
/** One game: art, tagline, how many are playing (only when known) and a Play button. A game that is not open yet says "Coming soon". */
export function GameCard({ id, name, tagline, art, to, online, featured, width = 400, height = 300 }: GameCardProps) {
  const live = to !== null;
  const body = (
    <>
      <div className="relative aspect-[6/5] w-full shrink-0 overflow-hidden rounded-xl bg-navy-950/60">
        <img src={art} alt={`JSK ${name}`} width={width} height={height} loading="lazy" decoding="async" draggable={false} className={cn('h-full w-full select-none object-cover transition duration-300', live ? 'group-hover:scale-105' : 'opacity-60 saturate-50')} />
        <div className="absolute left-2 top-2 z-10 flex flex-wrap gap-1.5">
          {featured && <JskBadge tone="gold">★ Featured</JskBadge>}
          {typeof online === 'number' && online > 0 && <JskBadge tone="success" className="bg-navy-950/80"><span aria-hidden="true">●</span> {online} playing</JskBadge>}
        </div>
        {!live && <span data-testid="coming-soon" className="absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-full border border-gold/70 bg-navy-950/85 px-3 py-1 text-xs font-bold tracking-[0.18em] text-gold">COMING SOON</span>}
      </div>
      <div className="mt-3 flex-1">
        <h3 className="font-display text-lg font-bold text-foreground">JSK {name}</h3>
        <p data-testid="game-tagline" className="mt-0.5 line-clamp-2 min-h-10 text-sm leading-5 text-muted-foreground">{tagline}</p>
      </div>
    </>
  );
  const shell = 'group flex h-full flex-col rounded-[var(--radius-card)] border border-gold/25 bg-[var(--gradient-panel)] p-3 text-left';
  return (
    <div data-testid={`hub-game-${id}`} className={cn(shell, live && 'jsk-lift', featured && 'border-gold/60')}>
      {live ? <Link to={to} aria-label={`Play JSK ${name}`} className="flex flex-1 flex-col">{body}</Link> : <div aria-disabled="true" className="flex flex-1 flex-col">{body}</div>}
      <div data-testid="game-action" className="mt-auto pt-3">
        {live
          ? <Link to={to} className={cn('flex min-h-11 items-center justify-center rounded-xl px-5 text-sm', GOLD_BUTTON)}>Play now ▸</Link>
          : <span className="flex min-h-11 items-center justify-center rounded-xl border border-white/15 px-5 text-sm text-muted-foreground">Coming soon</span>}
      </div>
    </div>
  );
}
