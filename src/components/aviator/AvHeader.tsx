import { Link } from "@tanstack/react-router";
import { ArrowLeft, ShieldCheck, UserRound } from "lucide-react";
import logo from "@/assets/hub/logo-small.webp";
import { useAuth } from "@/features/aviator/session";
import { money } from "@/features/aviator/format";

export function SiteHeader({ balance, currency, children }: { balance?: number | null; currency?: string | null; children?: React.ReactNode }) {
  const { user, ready } = useAuth();
  return (
    <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur-md">
      <div className="mx-auto grid max-w-[1500px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/" aria-label="JSK Gaming" className="grid size-11 place-items-center rounded-lg bg-surface text-muted-foreground"><ArrowLeft className="size-4" /></Link>
          <Link to="/aviator" className="flex min-w-0 items-center gap-2" aria-label="JSK Aviator home">
            <img src={logo} alt="JSK" className="h-10 w-auto shrink-0" />
            <span className="font-display text-base font-bold tracking-wide text-gold">JSK AVIATOR</span>
          </Link>
          <span className="hidden truncate rounded-full border border-gold/40 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-gold uppercase sm:inline">18+ · Provably fair</span>
        </div>
        <nav className="flex shrink-0 items-center gap-1.5">
          {children}
          <Link to="/aviator/fairness" aria-label="Provably fair" className="grid size-11 place-items-center rounded-lg bg-surface text-success sm:flex sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-semibold">
            <ShieldCheck className="size-4" />
            <span className="hidden sm:inline">Provably fair</span>
          </Link>
          {user ? (
            <Link to="/aviator/account" className="flex h-11 items-center gap-1.5 rounded-lg bg-surface px-2.5 text-sm font-semibold tabular-nums" aria-label="My Aviator account">
              <UserRound className="size-4 shrink-0 text-muted-foreground" />
              <span data-testid="balance">{balance != null && currency ? money(balance, currency) : "Account"}</span>
            </Link>
          ) : (
            ready && <Link to="/auth" search={{ next: "/aviator", admin: false }} className="font-display flex h-11 items-center rounded-lg bg-success px-3 text-sm font-bold text-success-foreground uppercase">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
