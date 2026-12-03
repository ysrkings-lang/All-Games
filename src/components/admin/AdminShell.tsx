import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Activity, BarChart3, BookOpen, ChevronRight, Coins, Gamepad2, LifeBuoy, Landmark, Menu, ScrollText, Settings, ShieldAlert, Trophy, Users, Wallet, X, ArrowDownToLine } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { InAdminShell } from '@/features/AccountShell';
import { cn } from '@/lib/utils';

type Item = { to: string; label: string; icon: any; sub?: { to: string; label: string }[] };
export const ADMIN_NAV: Item[] = [
  { to: '/admin', label: 'Overview', icon: Activity },
  { to: '/admin/players', label: 'Players', icon: Users },
  { to: '/admin/games/rummy', label: 'Games', icon: Gamepad2, sub: [
    { to: '/admin/games/rummy', label: 'Rummy' }, { to: '/admin/games/teenpatti', label: 'Teen Patti' },
    { to: '/admin/games/aviator', label: 'Aviator' }, { to: '/admin/games/roulette', label: 'Roulette' } ] },
  { to: '/admin/wallet', label: 'Wallet', icon: Wallet },
  { to: '/admin/deposits', label: 'Payments', icon: ArrowDownToLine },
  { to: '/admin/cashouts', label: 'Withdrawals', icon: Landmark },
  { to: '/admin/tournaments', label: 'Tournaments', icon: Trophy },
  { to: '/admin/support', label: 'Support', icon: LifeBuoy },
  { to: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/admin/fraud', label: 'Fraud', icon: ShieldAlert },
  { to: '/admin/health', label: 'Health', icon: Activity },
  { to: '/admin/errors', label: 'Errors', icon: ShieldAlert },
  { to: '/admin/social', label: 'Social', icon: Users },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
  { to: '/admin/audit', label: 'Audit log', icon: ScrollText },
  { to: '/admin/legacy', label: 'More tools', icon: BookOpen },
];

/** Admin layout: sidebar (a drawer on phones), a 403 for anybody who is not an admin, and the page. Every admin server function checks the role again on the server. */
export function AdminShell() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [state, setState] = useState<'checking' | 'admin' | 'denied'>('checking');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { if (live) setState('denied'); return; }
      const r = await supabase.rpc('has_role', { _user_id: data.user.id, _role: 'admin' });
      if (live) setState(!r.error && r.data ? 'admin' : 'denied');
    })();
    return () => { live = false; };
  }, []);
  useEffect(() => setOpen(false), [path]);

  if (state === 'checking') return <main className="grid min-h-dvh place-items-center bg-background text-sm text-muted-foreground">Checking access…</main>;
  if (state === 'denied') return (
    <main className="grid min-h-dvh place-items-center bg-background px-5 text-center" data-testid="admin-403">
      <div><ShieldAlert className="mx-auto h-12 w-12 text-destructive" /><h1 className="mt-4 text-3xl font-bold">403 · Forbidden</h1><p className="mt-2 text-sm text-muted-foreground">This area is for administrators only.</p><Link to="/" className="mt-5 inline-block rounded-md border px-4 py-2 text-sm">Back to JSK Gaming</Link></div>
    </main>
  );
  const active = (to: string, exact = false) => (exact ? path === to : path === to || path.startsWith(to + '/'));
  const nav = (
    <nav aria-label="Admin" className="space-y-1 p-3 text-sm">
      {ADMIN_NAV.map((it) => {
        const on = it.to === '/admin' ? path === '/admin' : it.sub ? path.startsWith('/admin/games') : active(it.to);
        return (
          <div key={it.label}>
            <Link to={it.to as any} data-testid={`nav-${it.label.toLowerCase().replace(/\s+/g, '-')}`} className={cn('flex items-center gap-2 rounded-md px-3 py-2 font-medium hover:bg-accent', on && 'bg-accent text-primary')}>
              <it.icon className="h-4 w-4" />{it.label}{it.sub && <ChevronRight className="ml-auto h-4 w-4" />}
            </Link>
            {it.sub && path.startsWith('/admin/games') && (
              <div className="ml-7 mt-1 space-y-1 border-l pl-2">
                {it.sub.map((s) => <Link key={s.to} to={s.to as any} data-testid={`nav-${s.label.toLowerCase().replace(/\s+/g, '-')}`} className={cn('block rounded-md px-2 py-1.5 text-[13px] hover:bg-accent', active(s.to) && 'bg-accent text-primary')}>{s.label}</Link>)}
              </div>
            )}
          </div>
        );
      })}
      <Link to="/" className="mt-3 flex items-center gap-2 rounded-md px-3 py-2 text-xs text-muted-foreground hover:bg-accent"><Coins className="h-4 w-4" />Back to the games</Link>
    </nav>
  );
  return (
    <div className="min-h-dvh bg-background text-foreground lg:flex" data-testid="admin-shell">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b bg-background/95 px-4 py-3 lg:hidden">
        <button type="button" aria-label="Open admin menu" data-testid="admin-menu-button" onClick={() => setOpen(true)} className="rounded-md border p-2"><Menu className="h-5 w-5" /></button>
        <strong>JSK Admin</strong>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" data-testid="admin-drawer">
          <button type="button" aria-label="Close admin menu" className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto border-r bg-background">
            <div className="flex items-center justify-between border-b px-4 py-3"><strong>JSK Admin</strong><button type="button" aria-label="Close admin menu" onClick={() => setOpen(false)} className="rounded-md border p-1.5"><X className="h-4 w-4" /></button></div>
            {nav}
          </aside>
        </div>
      )}
      <aside className="hidden w-64 shrink-0 border-r lg:block"><div className="sticky top-0 max-h-dvh overflow-y-auto"><div className="border-b px-5 py-4 text-lg font-bold text-primary">JSK Admin</div>{nav}</div></aside>
      <main data-testid="admin-content" className="min-w-0 flex-1 px-4 py-6 lg:px-8">
        <InAdminShell.Provider value={true}><Outlet /></InAdminShell.Provider>
      </main>
    </div>
  );
}
