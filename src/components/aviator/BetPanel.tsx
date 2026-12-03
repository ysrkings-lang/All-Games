import { AVIATOR_DEFAULT_AUTO_CASHOUT } from "@/game/liveness";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Minus, Plus } from "lucide-react";
import { avdb as supabase } from "@/features/aviator/db";
import type { GameApi, Live } from "@/features/aviator/use-game";
import { errorMessage, money, plain } from "@/features/aviator/format";
import { sounds } from "@/features/aviator/sounds";
import { NotEnoughCoins } from "@/components/wallet/NotEnoughCoins";
import { cn } from "@/lib/utils";

const QUICK = [1, 5, 10, 25]; // a new player has 100 coins in the one wallet

interface AutoRun {
  running: boolean;
  paused: boolean;
  roundsLeft: number;
  net: number;
}

interface Props {
  panel: 1 | 2;
  defaultAmount: number;
  game: GameApi;
  live: Live;
  userId: string | null;
  currency: string;
  stopSignal: number;
}

function num(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function BetPanel({ panel, defaultAmount, game, live, userId, currency, stopSignal }: Props) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(String(defaultAmount));
  const [mode, setMode] = useState<"manual" | "auto">("manual");
  // Disconnect protection: a new bet starts with an auto cash-out at 1.5x already filled in and switched on. The player can untick it or change the number.
  const [autoCash, setAutoCash] = useState(true);
  const [autoCashAt, setAutoCashAt] = useState(AVIATOR_DEFAULT_AUTO_CASHOUT.toFixed(2));
  const [queued, setQueued] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rounds, setRounds] = useState("10");
  const [stopLoss, setStopLoss] = useState("");
  const [stopProfit, setStopProfit] = useState("");
  const [auto, setAuto] = useState<AutoRun | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const attemptRef = useRef<number | null>(null);
  const settledRef = useRef<number | null>(null);

  const round = game.state?.round ?? null;
  const myBet = game.state?.my_bets.find((b) => b.panel === panel) ?? null;
  const activeBet = myBet?.status === "active" ? myBet : null;
  const autoActive = auto?.running === true;
  const locked = Boolean(activeBet) || queued || autoActive || busy;
  const amountValue = Math.floor(num(amount) * 100) / 100;

  const history = useQuery({
    queryKey: ["panel-history", panel, userId],
    enabled: Boolean(userId) && showHistory,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bets")
        .select("id, round_id, amount, status, cashout_multiplier, payout")
        .eq("panel", panel)
        .neq("status", "cancelled")
        .order("created_at", { ascending: false })
        .limit(8);
      if (error) throw error;
      return data;
    },
  });

  const place = async () => {
    if (!round) return;
    const cashAt = Math.floor(num(autoCashAt) * 100) / 100;
    const useAutoCash = mode === "auto" || autoCash;
    if (amountValue <= 0) {
      toast.error("Enter a bet amount.");
      setQueued(false);
      return;
    }
    if (useAutoCash && (cashAt < 1.01 || cashAt > 1000)) {
      toast.error("Auto cashout must be between 1.01x and 1000x.");
      setQueued(false);
      setAuto((a) => (a ? { ...a, running: false } : a));
      return;
    }
    attemptRef.current = round.id;
    setBusy(true);
    const base = { p_panel: panel, p_amount: amountValue };
    const { error } = await supabase.rpc(
      "av_place_bet",
      useAutoCash ? { ...base, p_auto_cashout: cashAt } : base,
    );
    setBusy(false);
    if (error) {
      const closed = error.message.includes("closed");
      if (!closed) {
        toast.error(error.message);
        setQueued(false);
        setAuto((a) => (a ? { ...a, running: false } : a));
      }
    } else {
      sounds.bet();
      setQueued(false);
    }
    await game.refresh();
  };

  // Place queued and automatic bets as soon as a betting window opens.
  useEffect(() => {
    if (!userId || !round || live.phase !== "betting" || myBet || busy) return;
    if (!(queued || (auto?.running && !auto.paused))) return;
    if (attemptRef.current === round.id) return;
    void place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, round?.id, live.phase, myBet, busy, queued, auto]);

  // When a round ends, update automatic betting totals and its stop rules.
  useEffect(() => {
    if (!round || round.status !== "crashed" || !myBet) return;
    if (settledRef.current === round.id) return;
    settledRef.current = round.id;
    void queryClient.invalidateQueries({ queryKey: ["panel-history", panel] });
    if (!auto?.running) return;
    const delta =
      myBet.status === "cashed_out" ? (myBet.payout ?? 0) - myBet.amount : -myBet.amount;
    const net = auto.net + delta;
    const roundsLeft = auto.roundsLeft - 1;
    const lossLimit = num(stopLoss);
    const profitLimit = num(stopProfit);
    let reason: string | null = null;
    if (lossLimit > 0 && net <= -lossLimit) reason = "your loss limit was reached";
    else if (profitLimit > 0 && net >= profitLimit) reason = "your win target was reached";
    else if (roundsLeft <= 0) reason = "all rounds were played";
    if (reason) toast.info(`Auto bet on panel ${panel} stopped: ${reason}.`);
    setAuto({ ...auto, net, roundsLeft, running: reason === null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round?.id, round?.status, myBet?.status]);

  const cancel = async () => {
    if (!activeBet) return;
    setBusy(true);
    const { error } = await supabase.rpc("av_cancel_bet", { p_bet: activeBet.id });
    setBusy(false);
    if (error) toast.error(error.message);
    await game.refresh();
  };

  // Emergency stop from the page: halt automation and pull back any bet that has not flown yet.
  useEffect(() => {
    if (stopSignal === 0) return;
    setQueued(false);
    setAuto((a) => (a ? { ...a, running: false } : a));
    if (activeBet && live.phase === "betting") void cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopSignal]);

  const cashOut = async () => {
    if (!activeBet) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("av_cash_out", { p_bet: activeBet.id });
    setBusy(false);
    if (error) {
      toast.error(errorMessage(error));
    } else {
      const res = data as unknown as { multiplier: number; payout: number };
      sounds.cashout();
      toast.success(`Cashed out at ${res.multiplier.toFixed(2)}x — won ${money(res.payout, currency)}`);
    }
    await game.refresh();
  };

  const onBet = () => {
    sounds.unlock();
    if (live.phase === "betting" && !myBet) void place();
    else setQueued(true);
  };

  const startAuto = () => {
    sounds.unlock();
    const n = Math.floor(num(rounds));
    if (n < 1 || n > 500) {
      toast.error("Choose between 1 and 500 rounds.");
      return;
    }
    setAuto({ running: true, paused: false, roundsLeft: n, net: 0 });
  };

  const step = (dir: 1 | -1) => {
    const by = amountValue >= 100 ? 100 : amountValue >= 10 ? 5 : 1;
    setAmount(String(Math.max(1, Math.round((amountValue + dir * by) * 100) / 100)));
  };

  const inputClass =
    "h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm tabular-nums outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
  const bigButton =
    "font-display flex min-h-[72px] w-full flex-col items-center justify-center rounded-xl px-3 text-lg font-bold tracking-wide uppercase transition-transform active:scale-[0.98] disabled:opacity-60";

  let action;
  if (!userId) {
    action = (
      <Link to="/auth" search={{ next: "/aviator", admin: false }}
        className={cn(bigButton, "bg-success text-center text-sm leading-tight text-success-foreground")}
      >
        Sign in to bet
      </Link>
    );
  } else if (activeBet && live.phase === "running") {
    action = (
      <button
        type="button"
        onClick={() => void cashOut()}
        disabled={busy}
        className={cn(bigButton, "bg-gold text-gold-foreground")}
      >
        <span>Cash out</span>
        <span className="text-base tabular-nums">
          {money(Math.floor(activeBet.amount * live.multiplier * 100) / 100, currency)}
        </span>
      </button>
    );
  } else if (activeBet) {
    action = (
      <button
        type="button"
        onClick={() => void cancel()}
        disabled={busy || live.phase !== "betting"}
        className={cn(bigButton, "bg-primary text-primary-foreground")}
      >
        <span>Cancel</span>
        <span className="text-xs font-medium normal-case opacity-90">
          {money(activeBet.amount, currency)} waiting for take-off
        </span>
      </button>
    );
  } else if (queued) {
    action = (
      <button
        type="button"
        onClick={() => setQueued(false)}
        className={cn(bigButton, "bg-primary text-primary-foreground")}
      >
        <span>Cancel</span>
        <span className="text-xs font-medium normal-case opacity-90">Waiting for next round</span>
      </button>
    );
  } else if (mode === "auto") {
    action = autoActive ? (
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setAuto((a) => (a ? { ...a, paused: !a.paused } : a))}
          className={cn(bigButton, "min-h-14 bg-secondary text-base text-secondary-foreground")}
        >
          {auto.paused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          onClick={() => setAuto((a) => (a ? { ...a, running: false } : a))}
          className={cn(bigButton, "min-h-14 bg-primary text-base text-primary-foreground")}
        >
          Stop
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={startAuto}
        className={cn(bigButton, "bg-success text-success-foreground")}
      >
        <span>Start auto bet</span>
        <span className="text-base tabular-nums">{money(amountValue, currency)} per round</span>
      </button>
    );
  } else {
    action = (
      <button
        type="button"
        onClick={onBet}
        disabled={busy}
        className={cn(bigButton, "bg-success text-success-foreground")}
      >
        <span>Bet</span>
        <span className="text-base tabular-nums">{money(amountValue, currency)}</span>
      </button>
    );
  }

  return (
    <section
      className="rounded-2xl border bg-card p-3"
      aria-label={`Bet panel ${panel}`}
      data-testid={`bet-panel-${panel}`}
    >
      {userId && game.state?.balance != null && game.state.balance < Math.max(1, amountValue) && !myBet && <NotEnoughCoins need={Math.max(1, amountValue)} className="mb-2" />}
      <div className="mx-auto mb-3 grid w-full max-w-56 grid-cols-2 gap-1 rounded-full bg-background p-1">
        {(["manual", "auto"] as const).map((m) => (
          <button
            key={m}
            type="button"
            disabled={locked}
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              "font-display rounded-full px-3 py-1.5 text-xs font-semibold tracking-wide uppercase",
              mode === m ? "bg-surface text-foreground" : "text-muted-foreground",
            )}
          >
            {m === "manual" ? "Bet" : "Auto"}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <div className="flex items-center gap-1 rounded-xl bg-background p-1">
            <button
              type="button"
              aria-label="Decrease bet"
              disabled={locked}
              onClick={() => step(-1)}
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface disabled:opacity-50"
            >
              <Minus className="size-4" />
            </button>
            <input
              aria-label={`Bet amount, panel ${panel}`}
              inputMode="numeric"
              value={amount}
              disabled={locked}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").slice(0, 9))} // whole coins only
              className="font-display h-9 w-full min-w-0 bg-transparent text-center text-lg font-bold tabular-nums outline-hidden disabled:opacity-60"
            />
            <button
              type="button"
              aria-label="Increase bet"
              disabled={locked}
              onClick={() => step(1)}
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface disabled:opacity-50"
            >
              <Plus className="size-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                disabled={locked}
                onClick={() => setAmount(String(q))}
                className="rounded-lg bg-surface py-1.5 text-xs font-semibold tabular-nums disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
        <div>{action}</div>
      </div>

      {mode === "manual" && (
        <div className="mt-3 flex items-center gap-2 text-xs">
          <label className="flex min-w-0 items-center gap-2">
            <input
              type="checkbox"
              checked={autoCash}
              disabled={locked}
              onChange={(e) => setAutoCash(e.target.checked)}
              className="size-4 accent-(--success)"
            />
            <span className="truncate">Auto cashout at</span>
          </label>
          <input
            aria-label={`Auto cashout multiplier, panel ${panel}`}
            inputMode="decimal"
            value={autoCashAt}
            disabled={locked || !autoCash}
            onChange={(e) => setAutoCashAt(e.target.value.replace(/[^0-9.]/g, "").slice(0, 7))}
            className={cn(inputClass, "h-8 w-20 text-center")}
          />
          <span className="text-muted-foreground">x</span>
        </div>
      )}

      {mode === "auto" && (
        <div className="mt-3 space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-muted-foreground">Cash out at (x)</span>
              <input
                inputMode="decimal"
                value={autoCashAt}
                disabled={locked}
                onChange={(e) => setAutoCashAt(e.target.value.replace(/[^0-9.]/g, "").slice(0, 7))}
                className={inputClass}
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Number of rounds</span>
              <input
                inputMode="numeric"
                value={rounds}
                disabled={locked}
                onChange={(e) => setRounds(e.target.value.replace(/\D/g, "").slice(0, 3))}
                className={inputClass}
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Stop if I lose</span>
              <input
                inputMode="decimal"
                placeholder="No limit"
                value={stopLoss}
                disabled={locked}
                onChange={(e) => setStopLoss(e.target.value.replace(/[^0-9.]/g, "").slice(0, 9))}
                className={inputClass}
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Stop if I win</span>
              <input
                inputMode="decimal"
                placeholder="No limit"
                value={stopProfit}
                disabled={locked}
                onChange={(e) => setStopProfit(e.target.value.replace(/[^0-9.]/g, "").slice(0, 9))}
                className={inputClass}
              />
            </label>
          </div>
          {auto && (
            <p className="rounded-lg bg-background px-3 py-2 tabular-nums" role="status">
              {auto.running ? (auto.paused ? "Paused" : "Running") : "Stopped"} · {auto.roundsLeft}{" "}
              rounds left · net{" "}
              <span className={auto.net >= 0 ? "text-success" : "text-primary"}>
                {auto.net >= 0 ? "+" : ""}
                {plain(auto.net)}
              </span>
            </p>
          )}
        </div>
      )}

      {myBet && myBet.status !== "active" && (
        <p
          className={cn(
            "mt-3 rounded-lg px-3 py-2 text-xs font-medium tabular-nums",
            myBet.status === "cashed_out"
              ? "bg-success/10 text-success"
              : "bg-primary/10 text-primary",
          )}
          role="status"
        >
          {myBet.status === "cashed_out"
            ? `Won ${money(myBet.payout ?? 0, currency)} at ${(myBet.multiplier ?? 1).toFixed(2)}x`
            : `Lost ${money(myBet.amount, currency)} this round`}
        </p>
      )}

      {userId && (
        <div className="mt-3 border-t pt-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {showHistory ? "Hide" : "Show"} panel {panel} bet history
          </button>
          {showHistory && (
            <ul className="mt-2 space-y-1 text-xs tabular-nums">
              {history.isPending && <li className="text-muted-foreground">Loading…</li>}
              {history.data?.length === 0 && (
                <li className="text-muted-foreground">No bets on this panel yet.</li>
              )}
              {history.data?.map((h) => (
                <li
                  key={h.id}
                  className="grid grid-cols-[auto_1fr_auto] gap-3 rounded-md bg-background px-2 py-1"
                >
                  <span className="text-muted-foreground">#{h.round_id}</span>
                  <span>{plain(h.amount)}</span>
                  <span
                    className={
                      h.status === "cashed_out"
                        ? "text-success"
                        : h.status === "lost"
                          ? "text-primary"
                          : "text-muted-foreground"
                    }
                  >
                    {h.status === "cashed_out"
                      ? `+${plain(h.payout ?? 0)} (${(h.cashout_multiplier ?? 1).toFixed(2)}x)`
                      : h.status === "lost"
                        ? "Lost"
                        : "In play"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
