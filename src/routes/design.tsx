import { createFileRoute, notFound } from '@tanstack/react-router';
import { toast } from 'sonner';
import { Gem, Wallet } from 'lucide-react';
import tileRummy from '@/assets/hub/tile-rummy.webp';
import { EmptyState, GameCard, JskBadge, SectionHeader, SkeletonCard, StatCard, GOLD_BUTTON, GHOST_BUTTON } from '@/components/jsk/kit';
import { cn } from '@/lib/utils';

// The token sheet: every colour, type size, radius, shadow and shared component on one page. Development only.
export const Route = createFileRoute('/design')({
  beforeLoad: () => { if (!import.meta.env.DEV) throw notFound(); },
  head: () => ({ meta: [{ title: 'JSK design tokens' }, { name: 'robots', content: 'noindex' }] }),
  component: TokenSheet,
});
const COLORS = ['background', 'card', 'surface', 'secondary', 'muted', 'primary', 'ruby', 'success', 'destructive', 'border'] as const;
const NAVY = ['navy-950', 'navy-900', 'navy-800', 'navy-700'] as const;
function TokenSheet() {
  return (
    <main data-testid="token-sheet" className="min-h-dvh bg-[var(--gradient-hero)] px-4 py-8 text-foreground">
      <div className="mx-auto max-w-5xl space-y-10">
        <header><h1 className="font-display text-[length:var(--text-display)] font-extrabold leading-tight text-gold">JSK design tokens</h1><p className="mt-2 text-muted-foreground">Navy base · gold accent · ruby secondary · Cinzel + Manrope</p></header>
        <section><SectionHeader title="Colour" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[...COLORS, ...NAVY].map((c) => <div key={c} className="rounded-xl border border-white/15 p-2 text-xs"><div className="h-14 rounded-lg border border-white/10" style={{ background: `var(--${c})` }} /><p className="mt-1.5 font-semibold">{c}</p></div>)}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3"><div className="h-12 rounded-xl" style={{ background: 'var(--gradient-gold)' }} /><div className="h-12 rounded-xl" style={{ background: 'var(--gradient-hero)' }} /></div>
        </section>
        <section><SectionHeader title="Type scale" />
          <p className="font-display text-[length:var(--text-display)] font-extrabold leading-none">Display 60</p>
          <p className="mt-2 font-display text-[length:var(--text-title)] font-bold">Title — One Platform. Multiple Games.</p>
          <p className="mt-2 text-lg">Body large 18 — Manrope</p><p className="text-base">Body 16 — The quick brown fox jumps over the lazy dog</p><p className="text-sm text-muted-foreground">Small 14 — secondary text</p><p className="text-xs text-muted-foreground">Caption 12</p>
        </section>
        <section><SectionHeader title="Radius, shadow, motion" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[['radius-md', 'rounded-md', ''], ['radius-lg', 'rounded-lg', ''], ['radius-card', 'rounded-[var(--radius-card)]', ''], ['shadow-md', 'rounded-xl', 'shadow-[var(--shadow-md)]'], ['shadow-lg', 'rounded-xl', 'shadow-[var(--shadow-lg)]'], ['glow-gold', 'rounded-xl', 'shadow-[var(--glow-gold)]']].map(([n, r, sh]) => <div key={n} className={cn('grid h-20 place-items-center border border-gold/30 bg-card text-xs', r, sh)}>{n}</div>)}
            <div className="jsk-fade-in grid h-20 place-items-center rounded-xl border border-gold/30 bg-card text-xs">fade-in 300ms</div>
          </div>
        </section>
        <section><SectionHeader title="Components" action={<button type="button" onClick={() => toast('Welcome to JSK Gaming', { description: 'This is a toast.' })} className={cn('min-h-11 rounded-xl px-4 text-sm', GHOST_BUTTON)}>Show toast</button>} />
          <div className="flex flex-wrap items-center gap-2"><JskBadge tone="gold">Gold</JskBadge><JskBadge tone="ruby">Ruby</JskBadge><JskBadge tone="success">Live</JskBadge><JskBadge>Neutral</JskBadge></div>
          <div className="mt-4 flex flex-wrap gap-3"><button type="button" className={cn('min-h-11 rounded-xl px-6 text-sm', GOLD_BUTTON)}>Play now</button><button type="button" className={cn('min-h-11 rounded-xl px-6 text-sm', GHOST_BUTTON)}>Secondary</button></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3"><StatCard label="Wallet" value="1,250 coins" hint="Shared by all games" icon={<Wallet className="h-4 w-4 text-gold" />} /><StatCard label="Level" value="Gold" icon={<Gem className="h-4 w-4 text-gold" />} /><StatCard label="Games today" value="12" /></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3"><GameCard id="rummy" name="Rummy" tagline="13-card Indian Rummy" art={tileRummy} to="/rummy" online={14} featured /><SkeletonCard /><GameCard id="soon" name="Soon" tagline="Coming soon" art={tileRummy} to={null} /></div>
          <div className="mt-4"><EmptyState title="Nothing here yet">When there is something to show, it appears here.</EmptyState></div>
        </section>
      </div>
    </main>
  );
}
