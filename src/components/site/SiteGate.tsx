import { Link, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import type { ReactNode } from 'react';
import { Wrench, PauseCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAccountSession } from '@/features/auth';
import { getPublicSettings } from '@/features/admin/settings.functions';

export const DEFAULT_CHIPS = [1, 5, 10, 25, 50, 100];
export function usePublicSettings() {
  const fn = useServerFn(getPublicSettings);
  return useQuery({ queryKey: ['public-settings'], queryFn: () => fn(), staleTime: 30_000, retry: false });
}
/** The Roulette chip values chosen in the admin (falls back to the built-in list). */
export function useRouletteChips(): number[] {
  const s = usePublicSettings();
  const c = s.data?.chips;
  return Array.isArray(c) && c.length >= 3 ? c : DEFAULT_CHIPS;
}
function useIsAdmin() {
  const { user } = useAccountSession();
  const q = useQuery({ queryKey: ['am-admin', user?.id ?? null], enabled: !!user, staleTime: 60_000, queryFn: async () => { const r = await supabase.rpc('has_role', { _user_id: user!.id, _role: 'admin' }); return !r.error && !!r.data; } });
  return { isAdmin: !!q.data, checking: !!user && q.isLoading };
}
const GAME_OF = (p: string): 'rummy' | 'teenpatti' | 'aviator' | 'roulette' | null =>
  p.startsWith('/teenpatti') ? 'teenpatti' : p.startsWith('/aviator') ? 'aviator' : p.startsWith('/roulette') ? 'roulette'
  : /^\/(rummy|play|room|friends|table|tournaments|chip-lobby)(\/|$)/.test(p) ? 'rummy' : null;
const EXEMPT = /^\/(auth|admin-login|reset-password)(\/|$)/;
const NAMES = { rummy: 'Rummy', teenpatti: 'Teen Patti', aviator: 'Aviator', roulette: 'Roulette' } as const;

/** Maintenance mode (players see a notice, admins still enter) and per-game switches (a paused game shows a notice to players, admins still open it). */
export function SiteGate({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const s = usePublicSettings(); const { isAdmin, checking } = useIsAdmin();
  const data = s.data;
  if (data?.maintenance?.on && !EXEMPT.test(path)) {
    if (checking) return null;
    if (!isAdmin) return (
      <main className="grid min-h-dvh place-items-center bg-background px-5 text-center" data-testid="maintenance">
        <div className="max-w-md"><Wrench className="mx-auto h-12 w-12 text-primary" /><h1 className="mt-4 text-2xl font-bold">Under maintenance</h1><p className="mt-2 text-muted-foreground">{data.maintenance.message}</p></div>
      </main>);
  }
  const g = GAME_OF(path);
  if (g && data?.games && data.games[g] === false) {
    if (checking) return null;
    if (!isAdmin) return (
      <main className="grid min-h-dvh place-items-center bg-background px-5 text-center" data-testid="game-paused">
        <div className="max-w-md"><PauseCircle className="mx-auto h-12 w-12 text-primary" /><h1 className="mt-4 text-2xl font-bold">{NAMES[g]} is paused</h1><p className="mt-2 text-muted-foreground">This game is switched off for a little while. Please try again later.</p><Link to="/" className="mt-5 inline-block rounded-md border px-4 py-2 text-sm">Back to JSK Gaming</Link></div>
      </main>);
  }
  return <>{children}</>;
}
/** Active banners and running announcements for the hub. */
export function SiteBanners() {
  const s = usePublicSettings();
  const banners = s.data?.banners ?? []; const notes = s.data?.announcements ?? [];
  if (!banners.length && !notes.length) return null;
  return (
    <div data-testid="site-banners" className="mx-auto max-w-[1240px] space-y-2 px-4 pt-3 lg:px-6">
      {banners.map((b: any) => <div key={b.id} className="rounded-xl border border-[#e8b84a]/50 bg-[#14214f] px-4 py-2 text-sm text-[#f6dc8b]">{b.link ? <a href={b.link} className="underline">{b.text}</a> : b.text}</div>)}
      {notes.map((n: any) => <div key={n.id} className="rounded-xl border border-white/15 bg-black/30 px-4 py-2 text-sm text-white"><strong>{n.title}</strong>{n.body ? ` · ${n.body}` : ''}</div>)}
    </div>
  );
}
