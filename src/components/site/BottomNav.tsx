import { Link, useRouterState } from '@tanstack/react-router';
import { useEffect, useLayoutEffect } from 'react';
import { Gamepad2, Home, User, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';

/** "table": the card tables (no nav, they use the whole screen). "game": the dense Aviator/Roulette screens (keep their own compact controls). */
export function surfaceOf(path: string): 'table' | 'game' | null {
  if (/^\/(room|table|play)(\/|$)/.test(path) || /^\/teenpatti\/table(\/|$)/.test(path)) return 'table';
  if (/^\/(aviator|roulette)(\/|$)/.test(path) && !/\/(fairness|history|account)(\/|$)/.test(path)) return 'game';
  return null;
}
// Teen Patti has its own bottom tabs (TpShell), so it never gets a second bar.
const HIDE = /^\/(auth|admin|admin-login|reset-password|design|invite|teenpatti)(\/|$|-)/;
/** The bottom bar shows on phone-sized screens of the ordinary pages, never on tables, game screens, sign-in or admin. */
export function showsBottomNav(path: string): boolean { return !HIDE.test(path) && surfaceOf(path) === null && !/^\/(chip-lobby)(\/|$)/.test(path); }

const ITEMS = [
  { to: '/', label: 'Home', icon: Home, match: (p: string) => p === '/' },
  { to: '/', hash: 'games', label: 'Games', icon: Gamepad2, match: (p: string) => /^\/(rummy|teenpatti|tournaments)(\/|$)/.test(p) },
  { to: '/wallet', label: 'Wallet', icon: Wallet, match: (p: string) => /^\/(wallet|coins|deposit|withdraw|transactions|coin-statements)(\/|$)/.test(p) },
  { to: '/profile', label: 'Profile', icon: User, match: (p: string) => /^\/(profile|dashboard|referrals|history|help|social|friends|clubs)(\/|$)/.test(p) },
] as const;

// Set before the first paint (layout effect) so the phone rules do not flash on and off on the game screens.
const useBeforePaint = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function BottomNav() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  useBeforePaint(() => { const s = surfaceOf(path); const d = document.documentElement.dataset; if (s) d['surface'] = s; else delete d['surface']; if (showsBottomNav(path)) d['bottomnav'] = '1'; else delete d['bottomnav']; }, [path]);
  if (!showsBottomNav(path)) return null;
  return (
    <nav aria-label="Bottom" data-testid="bottom-nav" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-gold/30 bg-navy-950/95 px-2 pb-[var(--safe-bottom)] pt-1 backdrop-blur md:hidden">
      {ITEMS.map((n) => {
        const active = n.match(path);
        const cls = cn('flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-medium', active ? 'bg-gold/15 text-gold' : 'text-foreground/80');
        const inner = <><n.icon className="h-6 w-6 text-gold" aria-hidden="true" />{n.label}</>;
        return 'hash' in n ? <Link key={n.label} to={n.to} hash={n.hash} className={cls} aria-current={active ? 'page' : undefined}>{inner}</Link> : <Link key={n.label} to={n.to} className={cls} aria-current={active ? 'page' : undefined}>{inner}</Link>;
      })}
    </nav>
  );
}
