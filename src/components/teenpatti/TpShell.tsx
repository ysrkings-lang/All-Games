import { Link, useRouterState } from "@tanstack/react-router";
import { Coins, Gamepad2, History, Home, Lock, ShieldCheck, User, Volume2, VolumeX, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import jskLogoUrl from "@/assets/jsk-logo.png";
import { formatChips } from "@/features/teenpatti/avatars";
import { casinoSound } from "@/features/teenpatti/sounds";
import { useAuthSession } from "@/features/teenpatti/session";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { TpSetupDialog } from "@/components/teenpatti/TpSetupDialog";

const NAV_ITEMS = [
  { to: "/", label: "JSK Gaming", icon: Home },
  { to: "/teenpatti", label: "Lobby", icon: Gamepad2 },
  { to: "/teenpatti/history", label: "History", icon: History },
  { to: "/teenpatti/wallet", label: "Wallet", icon: Wallet },
  { to: "/profile", label: "Profile", icon: User },
] as const;

export function TpShell({ children, hideChrome = false }: { children: ReactNode; hideChrome?: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, profile, isAdmin } = useAuthSession();
  const [soundOn, setSoundOn] = useState(casinoSound.enabled);

  const toggleSound = () => {
    const next = !soundOn;
    casinoSound.enabled = next;
    setSoundOn(next);
  };

  if (hideChrome) return <>{children}</>;


  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <TpSetupDialog />
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-3 sm:px-6">
          <Link to="/teenpatti" className="flex items-center gap-2 min-w-0">
            <img src={jskLogoUrl} alt="" aria-hidden="true" className="h-9 w-9 rounded-lg object-contain" />
            <div className="leading-tight truncate">
              <span className="font-display text-sm sm:text-base font-bold tracking-wider text-primary block">
                JSK TEEN PATTI
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "px-3 py-1.5 rounded-md text-sm font-medium transition-colors",
                    active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
            {isAdmin && (
              <Link
                to="/admin"
                className={cn(
                  "px-3 py-1.5 rounded-md text-sm font-medium inline-flex items-center gap-1.5 transition-colors",
                  pathname.startsWith("/admin")
                    ? "bg-crimson/20 text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ShieldCheck className="h-4 w-4 text-primary" />
                Admin
              </Link>
            )}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundOn ? "Mute sounds" : "Enable sounds"}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-primary transition-colors"
            >
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            {user && profile ? (
              <Link
                to="/teenpatti/wallet"
                className="flex items-center gap-1.5 rounded-full border border-primary/40 bg-card px-2.5 py-1 text-xs sm:text-sm font-semibold text-primary hover:bg-primary/10 transition-colors"
              >
                <Coins className="h-3.5 w-3.5 text-primary" />
                <span>{formatChips(profile.chips)}</span>
              </Link>
            ) : (
              <Link
                to="/auth"
                search={{ next: "/teenpatti", admin: false }}
                className="jsk-gold-gradient rounded-full px-3.5 py-1.5 text-xs sm:text-sm font-bold text-primary-foreground shadow"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 pb-20 md:pb-8">{children}</main>

      {!user && (
        <div className="flex justify-center pb-20 md:pb-5 pt-1">
          <Link
            to="/admin"
            aria-label="Admin login"
            title="Admin"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground/45 hover:text-primary transition-colors"
          >
            <Lock className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/95 backdrop-blur-md md:hidden">
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className={cn("h-5 w-5", active && "drop-shadow-[0_0_6px_rgba(234,179,8,0.5)]")} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}