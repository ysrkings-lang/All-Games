import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ArrowLeft, History, ShieldCheck } from "lucide-react";
import logo from "@/assets/hub/logo-small.webp";

/** Page frame for the Roulette screens: back to JSK Gaming, the three Roulette pages, and a reminder that Roulette is played with your JSK coins. */
export function RlShell({ children }: { children: ReactNode }) {
  return (
    <div className="rl-theme min-h-screen bg-background text-foreground" data-testid="rl-shell">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2">
          <Link to="/" aria-label="JSK Gaming" className="grid size-11 place-items-center rounded-lg border border-border text-muted-foreground"><ArrowLeft className="size-4" /></Link>
          <Link to="/roulette" className="flex min-h-11 items-center gap-2"><img src={logo} alt="JSK" className="h-10 w-auto" /><span className="truncate font-display text-base font-bold tracking-wide text-primary">JSK ROULETTE</span></Link>
          <span className="hidden rounded-full border border-primary/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary sm:inline">JSK coins · 18+</span>
          <nav className="ml-auto flex items-center gap-1 text-sm">
            <Link to="/roulette/history" aria-label="Numbers" className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-muted-foreground hover:text-foreground"><History className="size-4" /><span className="hidden sm:inline">Numbers</span></Link>
            <Link to="/roulette/fairness" aria-label="Fairness" className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-muted-foreground hover:text-foreground"><ShieldCheck className="size-4" /><span className="hidden sm:inline">Fairness</span></Link>
          </nav>
        </div>
      </header>
      {children}
    </div>
  );
}
