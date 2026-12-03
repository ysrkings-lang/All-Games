import { useGameHeartbeat } from "@/features/presence/useGameHeartbeat";
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownToLine, ArrowUpFromLine, OctagonX, Volume2, VolumeX, Lock } from "lucide-react";
import { useAuth } from "@/features/aviator/session";
import { BetPanel } from "@/components/aviator/BetPanel";
import { BetsBoard } from "@/components/aviator/BetsBoard";
import { FlightStage } from "@/components/aviator/FlightStage";
import { HistoryStrip } from "@/components/aviator/HistoryStrip";
import { SiteHeader } from "@/components/aviator/AvHeader";
import { useGame, useLive } from "@/features/aviator/use-game";
import { sounds } from "@/features/aviator/sounds";
import { coinsRule } from "@/game/wallet-copy";
import { avdb as supabase } from "@/features/aviator/db";

export const Route = createFileRoute("/_authenticated/aviator/")({
  head: () => ({
    meta: [
      { title: "JSK Aviator — Provably fair crash game" },
      {
        name: "description",
        content:
          "Watch the plane climb, cash out before it flies away. Two bet panels, auto bet and verifiable results. Played with your JSK coins (one wallet for all games).",
      },
      { property: "og:title", content: "JSK Aviator — Provably fair crash game" },
      {
        property: "og:description",
        content: "Cash out before the plane flies away. Provably fair, played with your JSK coins.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const EMPTY: never[] = [];

function Index() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  useGameHeartbeat("aviator", null, Boolean(userId));
  const [setupDone, setSetupDone] = useState(false);
  useEffect(() => { if (!userId) return; void supabase.rpc("av_ensure_player", { p_name: (user?.user_metadata?.["display_name"] as string | undefined) ?? null, p_currency: (user?.user_metadata?.["currency"] as string | undefined) ?? "INR", p_age_confirmed: user?.user_metadata?.["age_confirmed"] === "true" }).then(() => setSetupDone(true)); }, [userId]);
  const game = useGame(setupDone ? userId : null);
  const live = useLive(game);
  const [stopSignal, setStopSignal] = useState(0);
  const [muted, setMuted] = useState(false);
  const lastPhase = useRef(live.phase);

  useEffect(() => {
    const saved = window.localStorage.getItem("jsk-muted") === "1";
    setMuted(saved);
    sounds.setMuted(saved);
    return () => sounds.setMuted(true);
  }, []);

  useEffect(() => {
    const prev = lastPhase.current;
    lastPhase.current = live.phase;
    if (prev === live.phase) return;
    if (live.phase === "running" && prev === "betting") sounds.takeoff();
    if (live.phase === "crashed" && prev === "running") sounds.crash();
  }, [live.phase]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    sounds.setMuted(next);
    if (!next) sounds.unlock();
    window.localStorage.setItem("jsk-muted", next ? "1" : "0");
  };

  const state = game.state;
  const currency = state?.currency ?? "USD";

  return (
    <div className="av-theme min-h-screen bg-background text-foreground">
      <SiteHeader balance={state?.balance ?? null} currency={state?.currency ?? null}>
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? "Turn sound on" : "Turn sound off"}
          aria-pressed={!muted}
          className="grid size-11 place-items-center rounded-lg bg-surface text-muted-foreground"
        >
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
      </SiteHeader>

      <main className="mx-auto grid max-w-[1500px] gap-3 px-3 py-3 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start">
        <h1 className="sr-only">JSK Aviator crash game</h1>
        <div className="min-w-0 space-y-3 lg:col-start-2">
          {userId && (
            <Link to="/aviator/account" className="font-display flex h-11 items-center justify-center rounded-xl border border-gold/50 text-sm font-bold text-gold uppercase">
              My account · coins · limits
            </Link>
          )}
          <HistoryStrip history={state?.history ?? EMPTY} />
          <FlightStage game={game} live={live} />
          <div className="grid gap-3 md:grid-cols-2">
            <BetPanel
              panel={1}
              defaultAmount={10}
              game={game}
              live={live}
              userId={userId}
              currency={currency}
              stopSignal={stopSignal}
            />
            <BetPanel
              panel={2}
              defaultAmount={5}
              game={game}
              live={live}
              userId={userId}
              currency={currency}
              stopSignal={stopSignal}
            />
          </div>
          {userId && (
            <button
              type="button"
              onClick={() => setStopSignal((n) => n + 1)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-primary/50 py-2.5 text-sm font-semibold text-primary"
            >
              <OctagonX className="size-4" />
              Emergency stop — halt all auto bets
            </button>
          )}
          <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
            Aviator is played with your JSK coins. {coinsRule()} 18+ only. Play responsibly.
          </p>
        </div>
        <div className="min-w-0 lg:sticky lg:top-[70px] lg:col-start-1 lg:row-start-1 lg:flex lg:h-[calc(100vh-86px)] lg:flex-col">
          <BetsBoard bets={state?.bets ?? EMPTY} roundId={state?.round?.id ?? null} />
        </div>
      </main>
      <footer className="flex justify-center px-3 pt-1 pb-5">
        
      </footer>
    </div>
  );
}
