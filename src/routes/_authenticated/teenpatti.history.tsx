import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { Trophy } from "lucide-react";
import { useState } from "react";
import { TpShell } from "@/components/teenpatti/TpShell";
import { PlayingCard } from "@/components/teenpatti/PlayingCard";
import { formatChips } from "@/features/teenpatti/avatars";
import { useAuthSession } from "@/features/teenpatti/session";
import type { Card } from "@/features/teenpatti/engine";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/teenpatti/history")({
  head: () => ({
    meta: [
      { title: "Game History — JSK TEEN PATTI" },
      { name: "description", content: "Review your previous Teen Patti hands, stakes, win/loss results, and dealt cards." },
      { property: "og:title", content: "Game History — JSK TEEN PATTI" },
      { property: "og:description", content: "Review your previous Teen Patti hands, stakes, win/loss results, and dealt cards." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HistoryPage,
});

function HistoryPage() {
  const { user, account } = useAuthSession();
  const [filter, setFilter] = useState<"all" | "win" | "loss" | "pack">("all");
  const history = account?.history ?? [];
  const filtered = filter === "all" ? history : history.filter((h) => h.result === filter);

  return (
    <TpShell>
      <div className="mx-auto max-w-4xl px-3 sm:px-6 pt-4 pb-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-primary">Game History</h1>
            <p className="text-xs text-muted-foreground">Verified round results and hand details</p>
          </div>
          <div className="flex gap-1.5">
            {(["all", "win", "loss", "pack"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold capitalize transition",
                  filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
                )}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {!user ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-3">
            <p className="text-sm text-muted-foreground">Sign in to view your Teen Patti match history.</p>
            <Link to="/auth" search={{ next: "/teenpatti", admin: false }} className="inline-block jsk-gold-gradient rounded-xl px-5 py-2.5 text-sm font-bold text-primary-foreground">
              Sign In
            </Link>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-3">
            <Trophy className="mx-auto h-8 w-8 text-primary/60" />
            <p className="text-sm text-muted-foreground">No hands recorded yet for this filter.</p>
            <Link to="/teenpatti" className="inline-block jsk-gold-gradient rounded-xl px-5 py-2.5 text-sm font-bold text-primary-foreground">
              Play a Hand
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((item) => {
              const cards = (Array.isArray(item.hand_cards) ? item.hand_cards : []) as unknown as Card[];
              return (
                <div key={item.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{item.table_name}</span>
                        <span className="rounded bg-emerald-felt/50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-primary">
                          {item.mode_id}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                            item.result === "win"
                              ? "bg-emerald-deep text-emerald-400"
                              : "bg-crimson/20 text-crimson",
                          )}
                        >
                          {item.result}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Boot {formatChips(item.boot_amount)} • Pot {formatChips(item.pot_amount)} •{" "}
                        {format(new Date(item.created_at), "dd MMM yyyy, hh:mm a")}
                      </p>
                    </div>
                    <div
                      className={cn(
                        "font-display text-base font-bold",
                        item.chips_delta >= 0 ? "text-emerald-400" : "text-crimson",
                      )}
                    >
                      {item.chips_delta >= 0 ? `+${formatChips(item.chips_delta)}` : formatChips(item.chips_delta)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
                    <div className="flex items-center gap-1.5">
                      {cards.slice(0, 6).map((card, idx) => (
                        <PlayingCard key={idx} card={card} size="xs" />
                      ))}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {item.hand_label && <span className="text-foreground font-medium">{item.hand_label}</span>}
                      {item.winner_name && <span className="ml-2">• Winner: {item.winner_name}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </TpShell>
  );
}