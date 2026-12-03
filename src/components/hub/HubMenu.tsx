import { Link } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import { LogOut } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { GHOST_BUTTON, GOLD_BUTTON } from '@/components/jsk/kit';
import { cn } from '@/lib/utils';

export type MenuNavItem = { to: string; label: string; icon: LucideIcon } | { href: string; label: string; icon: LucideIcon };
export interface MenuGame { id: string; name: string; to: string | null }

/** The phone menu. Loaded only when somebody opens it (keeps the dialog code out of the first load of the home page). */
export default function HubMenu({ open, onOpenChange, nav, games, signedIn, onLogout }: { open: boolean; onOpenChange: (o: boolean) => void; nav: readonly MenuNavItem[]; games: readonly MenuGame[]; signedIn: boolean; onLogout: () => void }) {
  const close = () => onOpenChange(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[85vw] max-w-sm border-gold/40 bg-navy-950 text-foreground">
        <SheetHeader><SheetTitle className="font-display text-gold">JSK GAMING</SheetTitle></SheetHeader>
        <nav aria-label="Menu" className="my-4 grid gap-2">
          {nav.map((n) => 'href' in n ? <a key={n.label} href={n.href} onClick={close} className="flex min-h-11 items-center gap-3 rounded-xl border border-gold/30 px-4 py-3 font-semibold"><n.icon className="h-5 w-5 text-gold" />{n.label}</a> : <Link key={n.label} to={n.to as '/'} onClick={close} className="flex min-h-11 items-center gap-3 rounded-xl border border-gold/30 px-4 py-3 font-semibold"><n.icon className="h-5 w-5 text-gold" />{n.label}</Link>)}
          <p className="mt-3 text-xs tracking-widest text-muted-foreground">GAMES</p>
          {games.map((g) => g.to ? <Link key={g.id} to={g.to as '/'} onClick={close} className="flex min-h-11 items-center rounded-xl border border-gold/30 px-4 py-3 font-semibold">JSK {g.name}</Link> : <span key={g.id} aria-disabled="true" className="flex min-h-11 items-center justify-between rounded-xl border border-white/10 px-4 py-3 text-white/45">JSK {g.name}<span className="text-xs">Coming soon</span></span>)}
        </nav>
        {signedIn ? <button type="button" onClick={() => { close(); onLogout(); }} className={cn('mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-3', GHOST_BUTTON)}><LogOut className="h-5 w-5" />Sign out</button> : <Link to="/auth" search={{ next: '/', admin: false }} onClick={close} className={cn('mt-2 flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-3', GOLD_BUTTON)}>Login / Register</Link>}
      </SheetContent>
    </Sheet>
  );
}
