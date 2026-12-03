import { memo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { avdb as supabase } from "@/features/aviator/db";
import type { BoardBet } from "@/features/aviator/use-game";
import { avatarHue, boardStats } from "@/features/aviator/board";
import { plain } from "@/features/aviator/format";
import { cn } from "@/lib/utils";

type Tab = "all" | "previous" | "top";

interface BoardData {
  round_id: number | null;
  crash_point: number | null;
  bets: BoardBet[];
}

const COLS = "grid grid-cols-[minmax(0,1.9fr)_minmax(0,0.85fr)_2.6rem_minmax(0,0.9fr)] gap-1.5";

type Period = "top_day" | "top_week" | "top_month";
const PERIODS: { id: Period; label: string }[] = [
  { id: "top_day", label: "24 hours" },
  { id: "top_week", label: "7 days" },
  { id: "top_month", label: "30 days" },
];

function Avatar({ bet, className }: { bet: BoardBet; className?: string }) {
  const hue = avatarHue(bet.label);
  return (
    <span
      aria-hidden="true"
      style={{
        background: `linear-gradient(135deg, oklch(0.62 0.17 ${hue}), oklch(0.38 0.13 ${(hue + 50) % 360}))`,
      }}
      className={cn(
        "font-display grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold text-foreground uppercase shadow-inner",
        className,
      )}
    >
      {bet.label.charAt(0)}
    </span>
  );
}

const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All Bets" },
  { id: "previous", label: "Previous" },
  { id: "top", label: "Top" },
];

export const BetsBoard = memo(function BetsBoard({
  bets,
  roundId,
}: {
  bets: BoardBet[];
  roundId: number | null;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const [period, setPeriod] = useState<Period>("top_day");
  const kind = tab === "top" ? period : tab;
  const board = useQuery({
    queryKey: ["board", kind, roundId],
    enabled: tab !== "all",
    queryFn: async (): Promise<BoardData> => {
      const { data, error } = await supabase.rpc("av_get_board", { p_kind: kind });
      if (error) throw error;
      return data as unknown as BoardData;
    },
  });

  // Real players always sit above simulated ones.
  const source = tab === "all" ? bets : (board.data?.bets ?? []);
  const rows = [...source].sort((x, y) => Number(x.is_bot) - Number(y.is_bot));
  const stats = boardStats(rows);
  const hasBots = rows.some((b) => b.is_bot);

  return (
    <section className="flex min-h-0 flex-col rounded-2xl border bg-card" aria-label="Live bets">
      <div className="m-1.5 grid grid-cols-3 gap-1 rounded-full bg-background/70 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={cn(
              "rounded-full px-2 py-2 text-sm transition-colors",
              tab === t.id
                ? "bg-surface text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mx-1.5 rounded-xl bg-background/70 px-3 py-2.5 ring-1 ring-border">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex -space-x-2">
              {rows.slice(0, 3).map((b) => (
                <Avatar key={b.id} bet={b} className="size-7 ring-2 ring-success" />
              ))}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              <span
                className="font-display text-base font-bold text-foreground tabular-nums"
                data-testid="bets-progress"
              >
                {stats.completed}/{stats.total}
              </span>{" "}
              Bets
            </p>
          </div>
          <div className="min-w-0 text-right">
            <p
              className="font-display truncate text-xl font-bold text-success tabular-nums"
              data-testid="total-win"
            >
              {plain(stats.totalWin)}
            </p>
            <p className="text-xs text-muted-foreground">Total win</p>
          </div>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface">
          <div
            className="h-full rounded-full bg-success shadow-glow-green transition-[width] duration-300"
            style={{ width: `${stats.total ? (stats.completed / stats.total) * 100 : 0}%` }}
          />
        </div>
        <dl className="mt-2 grid grid-cols-3 gap-1.5 text-center">
          {(
            [
              ["Total bets", stats.total, "total-players"],
              ["Completed", stats.completed, "completed-bets"],
              ["Pending", stats.pending, "pending-bets"],
            ] as const
          ).map(([label, value, id]) => (
            <div key={id} className="rounded-lg bg-surface/70 px-1 py-1">
              <dt className="text-[10px] tracking-wide text-muted-foreground uppercase">{label}</dt>
              <dd className="font-display text-sm font-semibold tabular-nums" data-testid={id}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {tab === "previous" && board.data?.crash_point != null && (
        <p className="px-3 pt-2 text-xs text-muted-foreground">
          Round {board.data.round_id} flew away at{" "}
          <span className="font-semibold text-primary">{board.data.crash_point.toFixed(2)}x</span>
        </p>
      )}
      {tab === "top" && (
        <div className="flex items-center justify-between gap-2 px-3 pt-2">
          <p className="min-w-0 truncate text-xs text-muted-foreground">Biggest wins</p>
          <div className="flex shrink-0 gap-1" role="group" aria-label="Top wins period">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                aria-pressed={period === p.id}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  period === p.id
                    ? "bg-gold text-gold-foreground"
                    : "bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={cn(COLS, "px-4 pt-3 pb-1 text-[11px] text-muted-foreground")}>
        <span>Player</span>
        <span className="text-right">Bet</span>
        <span className="text-right">X</span>
        <span className="text-right">Win</span>
      </div>
      <ul className="max-h-[420px] min-h-24 flex-1 space-y-1 overflow-x-hidden overflow-y-auto scroll-smooth px-1.5 pb-2 lg:max-h-none">
        {tab !== "all" && board.isPending && (
          <li className="px-2 py-4 text-center text-xs text-muted-foreground">Loading…</li>
        )}
        {tab !== "all" && board.isError && (
          <li className="px-2 py-4 text-center text-xs text-muted-foreground">
            Could not load this list. Try again in a moment.
          </li>
        )}
        {rows.length === 0 && !(tab !== "all" && (board.isPending || board.isError)) && (
          <li className="px-2 py-4 text-center text-xs text-muted-foreground">No bets yet.</li>
        )}
        {rows.map((b) => (
          <li
            key={b.id}
            data-status={b.status}
            className={cn(
              COLS,
              "items-center rounded-full py-1 pr-3 pl-1 text-xs tabular-nums ring-1 transition-colors duration-300",
              b.status === "cashed_out" && "bg-success/15 shadow-[0_0_14px_-8px_var(--success)] ring-success/40",
              b.status === "lost" && "bg-primary/5 ring-primary/15",
              b.status === "active" && "bg-background/70 ring-border",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Avatar bet={b} />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-xs font-bold text-foreground">
                  {b.label}
                </span>
                {b.is_bot ? (
                  <span className="inline-block rounded bg-gold/15 px-1 text-[9px] font-bold tracking-wide text-gold uppercase">
                    Demo bot
                  </span>
                ) : (
                  <span className="inline-block rounded bg-success/15 px-1 text-[9px] font-bold tracking-wide text-success uppercase">
                    Player
                  </span>
                )}
              </span>
            </span>
            <span className="truncate text-right text-foreground">{plain(b.amount)}</span>
            <span className="text-right font-bold text-gold">
              {b.multiplier != null ? `${b.multiplier.toFixed(2)}x` : ""}
            </span>
            <span
              className={cn(
                "truncate text-right font-semibold",
                b.status === "cashed_out" ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {b.payout != null ? plain(b.payout) : b.status === "lost" ? "—" : ""}
            </span>
          </li>
        ))}
      </ul>
      {hasBots && (
        <p className="border-t px-3 py-2 text-[10px] leading-snug text-muted-foreground">
          Players tagged “DEMO BOT” are simulated test accounts with made-up usernames, not real customers.
        </p>
      )}
    </section>
  );
});
