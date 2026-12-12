import { useGameHeartbeat } from "@/features/presence/useGameHeartbeat";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { InviteFriends } from "@/components/social/InviteFriends";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Coins,
  Copy,
  Eye,
  Hand,
  Menu,
  Play,
  ScrollText,
  ShieldCheck,
  Trophy,
  UserPlus,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PlayerAvatar } from "@/components/teenpatti/PlayerAvatar";
import { PlayingCard } from "@/components/teenpatti/PlayingCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { formatChips } from "@/features/teenpatti/avatars";
import { useAuthSession } from "@/features/teenpatti/session";
import {
  addBotToTable,
  getTableState,
  joinTable,
  leaveTable,
  performGameAction,
  startRound,
} from "@/features/teenpatti/game.functions";
import { casinoSound } from "@/features/teenpatti/sounds";
import { calculateRequiredBet, type Card } from "@/features/teenpatti/engine";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/teenpatti/table/$tableId")({
  head: () => ({
    meta: [
      { title: "Live Table — JSK TEEN PATTI" },
      { name: "description", content: "Play real-time multiplayer Teen Patti on JSK Royal Felt." },
      { property: "og:title", content: "Live Table — JSK TEEN PATTI" },
      { property: "og:description", content: "Play real-time multiplayer Teen Patti on JSK Royal Felt." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LiveTablePage,
});

// Positions around the oval felt (index 0 is bottom center for current player; 1..5 clockwise)
const SEAT_POSITIONS = [
  "bottom-[64px] left-1/2 -translate-x-1/2",
  "top-[44%] left-[1%]",
  "top-[12%] left-[16%]",
  "top-[7%] left-1/2 -translate-x-1/2",
  "top-[12%] right-[16%]",
  "top-[44%] right-[1%]",
] as const;

function LiveTablePage() {
  const { tableId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, loading: authLoading, refreshAccount } = useAuthSession();
  useGameHeartbeat("teenpatti", tableId, Boolean(user?.id));

  const getStateFn = useServerFn(getTableState);
  const joinFn = useServerFn(joinTable);
  const leaveFn = useServerFn(leaveTable);
  const addBotFn = useServerFn(addBotToTable);
  const startRoundFn = useServerFn(startRound);
  const actionFn = useServerFn(performGameAction);

  const [connected, setConnected] = useState(true);
  const [soundOn, setSoundOn] = useState(casinoSound.enabled);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [howOpen, setHowOpen] = useState(false);
  const lastRoundStatusRef = useRef<string | null>(null);

  const stateQuery = useQuery({
    queryKey: ["table-state", tableId],
    queryFn: () => getStateFn({ data: { tableId } }),
    enabled: Boolean(user?.id),
    refetchInterval: 4000,
  });

  const invalidateTable = () => {
    void queryClient.invalidateQueries({ queryKey: ["table-state", tableId] });
    void refreshAccount();
  };

  // Realtime subscription + presence
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`jsk-table-${tableId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tp_tables", filter: `id=eq.${tableId}` }, invalidateTable)
      .on("postgres_changes", { event: "*", schema: "public", table: "tp_seats", filter: `table_id=eq.${tableId}` }, invalidateTable)
      .on("postgres_changes", { event: "*", schema: "public", table: "tp_rounds", filter: `table_id=eq.${tableId}` }, invalidateTable)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "tp_events", filter: `table_id=eq.${tableId}` }, invalidateTable)
      .subscribe((status) => {
        setConnected(status === "SUBSCRIBED");
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [tableId, user?.id]);

  const joinMutation = useMutation({
    mutationFn: () => joinFn({ data: { tableId } }),
    onSuccess: () => {
      casinoSound.play("chip");
      toast.success("Welcome! Take your seat");
      invalidateTable();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not join table"),
  });

  const leaveMutation = useMutation({
    mutationFn: () => leaveFn({ data: { tableId } }),
    onSuccess: () => {
      void navigate({ to: "/teenpatti" });
    },
  });

  const addBotMutation = useMutation({
    mutationFn: () => addBotFn({ data: { tableId } }),
    onSuccess: (res) => {
      toast.success(`${res.name} joined the table`);
      invalidateTable();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not add player"),
  });

  const startMutation = useMutation({
    mutationFn: () => startRoundFn({ data: { tableId } }),
    onSuccess: () => {
      casinoSound.play("deal");
      invalidateTable();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not deal hand"),
  });

  const actionMutation = useMutation({
    mutationFn: (
      action:
        | "see"
        | "blind"
        | "chaal"
        | "raise"
        | "pack"
        | "side_show_request"
        | "side_show_accept"
        | "side_show_decline"
        | "show"
        | "timeout_check"
        | "bot_turn",
    ) => actionFn({ data: { tableId, action } }),
    onSuccess: (_res, action) => {
      if (action === "see") casinoSound.play("see");
      else if (action === "pack") casinoSound.play("pack");
      else if (action === "side_show_request") casinoSound.play("sideshow");
      else if (action !== "timeout_check" && action !== "bot_turn") casinoSound.play("chip");
      invalidateTable();
    },
    onError: (err, action) => {
      if (action !== "timeout_check" && action !== "bot_turn") {
        toast.error(err instanceof Error ? err.message : "Action failed");
      }
    },
  });

  const state = stateQuery.data;
  const round = state?.round;
  const seats = state?.seats ?? [];
  const mySeatIndex = state?.mySeatIndex ?? null;
  const mySeat = seats.find((s) => s.seat_index === mySeatIndex) ?? null;

  // Celebrate winner sound once per finished round
  useEffect(() => {
    if (round?.status === "finished" && lastRoundStatusRef.current === "playing") {
      casinoSound.play("win");
    }
    lastRoundStatusRef.current = round?.status ?? null;
  }, [round?.status]);

  // Turn countdown timer + timeout auto-pack trigger
  useEffect(() => {
    if (!round || round.status !== "playing" || !round.turn_deadline_at) {
      setSecondsLeft(0);
      return;
    }
    const deadline = new Date(round.turn_deadline_at).getTime();
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 5 && left > 0 && round.current_turn_seat === mySeatIndex) {
        casinoSound.play("tick");
      }
      if (left === 0 && !actionMutation.isPending) {
        actionMutation.mutate("timeout_check");
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [round?.id, round?.status, round?.turn_deadline_at, round?.current_turn_seat]);

  // Auto-start: 5 s countdown between hands (2+ players). Only the first human seat asks the server; it rejects duplicates anyway.
  const [startIn, setStartIn] = useState<number | null>(null);
  const leaderSeat = seats.filter((s) => !s.is_bot).reduce<number | null>((m, s) => (m === null || s.seat_index < m ? s.seat_index : m), null);
  const canAutoStart = Boolean(mySeat) && seats.length >= 2 && round?.status !== "playing";
  useEffect(() => {
    if (!canAutoStart) {
      setStartIn(null);
      return;
    }
    const base = round?.status === "finished" ? 4 : 0; // let the winner banner show first
    const t0 = Date.now() + base * 1000;
    const id = window.setInterval(() => {
      const left = Math.ceil((t0 + 5000 - Date.now()) / 1000);
      if (left > 5) return setStartIn(null);
      setStartIn(Math.max(0, left));
      if (left <= 0) {
        window.clearInterval(id);
        if (mySeatIndex === leaderSeat) void startRoundFn({ data: { tableId } }).then(() => invalidateTable()).catch(() => undefined);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [canAutoStart, round?.id, round?.status]);

  // Observers: people who sit while a hand is running watch until the next hand
  const knownSeatsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!state) return;
    const now = new Set(seats.map((x) => x.id));
    if (knownSeatsRef.current === null) {
      knownSeatsRef.current = now;
      return;
    }
    for (const x of seats) {
      if (knownSeatsRef.current.has(x.id)) continue;
      if (round?.status === "playing" && x.status === "seated") toast(x.seat_index === mySeatIndex ? "You are observing until the next hand" : `${x.displayName} is now observing`);
    }
    knownSeatsRef.current = now;
  }, [seats.map((x) => x.id).join(","), round?.status]);

  // A toast for each new table event (blind / chaal / seen / pack)
  const seenEventsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const evs = state?.events;
    if (!evs) return;
    if (seenEventsRef.current === null) {
      seenEventsRef.current = new Set(evs.map((e) => String(e.id)));
      return;
    }
    for (const ev of [...evs].reverse()) {
      const id = String(ev.id);
      if (seenEventsRef.current.has(id)) continue;
      seenEventsRef.current.add(id);
      const who = ev.actor_name;
      if (ev.event_type === "blind") toast(`${who} played a blind of ${formatChips(ev.amount)}`);
      else if (ev.event_type === "chaal") toast(`${who} played a chaal of ${formatChips(ev.amount)}`);
      else if (ev.event_type === "see_cards") toast(`${who} has Seen cards`);
      else if (ev.event_type === "pack" || ev.event_type === "timeout_pack") toast(`${who} has Packed`);
    }
  }, [state?.events]);

  // Automatically drive server-side bot turn after a natural 1.3s pause
  useEffect(() => {
    if (!round || round.status !== "playing" || !state?.hasPendingAutoTurn) return;

    const timer = window.setTimeout(() => {
      if (!actionMutation.isPending) {
        actionMutation.mutate("bot_turn");
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [round?.id, round?.status, round?.current_turn_seat, round?.side_show_to_seat, round?.pot, state?.hasPendingAutoTurn]);

  // Rotate seats so current player always sits at visual slot 0 (bottom center)
  const rotatedSeats = useMemo(() => {
    const offset = mySeatIndex ?? 0;
    return seats.map((seat) => ({
      seat,
      visualSlot: (seat.seat_index - offset + 6) % 6,
    }));
  }, [seats, mySeatIndex]);

  // Empty chairs (for the "Invite" slots): every seat index of the table that nobody sits on.
  const emptySlots = useMemo(() => {
    const offset = mySeatIndex ?? 0;
    const taken = new Set(seats.map((x) => x.seat_index));
    const max = state?.table.max_players ?? 0;
    return Array.from({ length: max }, (_, i) => i).filter((i) => !taken.has(i)).map((i) => (i - offset + 6) % 6);
  }, [seats, mySeatIndex, state?.table.max_players]);

  if (authLoading) {
    return <div className="min-h-screen bg-background flex items-center justify-center text-sm text-muted-foreground">Loading JSK Table...</div>;
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4 gap-4 text-center">
        <h1 className="font-display text-2xl font-bold text-primary">Sign In to Sit at the Table</h1>
        <Link to="/auth" search={{ next: "/teenpatti", admin: false }} className="jsk-gold-gradient rounded-xl px-6 py-3 font-bold text-primary-foreground">
          Sign In / Create Account
        </Link>
      </div>
    );
  }

  if (stateQuery.isLoading || !state) {
    return <div className="min-h-screen bg-background flex items-center justify-center text-sm text-muted-foreground">Connecting to live royal table...</div>;
  }

  const { table, mode, events, myCards, myHandLabel } = state;
  const activePlayingSeats = seats.filter((s) => s.status === "playing");
  const isMyTurn = Boolean(round && round.status === "playing" && round.current_turn_seat === mySeatIndex && round.side_show_to_seat === null);
  const isChallengedForSideShow = Boolean(round && round.status === "playing" && round.side_show_to_seat === mySeatIndex);
  const jokerCard = (round?.joker_card as Card | null) ?? null;
  const revealedHands = (round?.revealed_hands as Record<string, { cards: Card[]; label: string }> | null) ?? null;

  const normalBet = round
    ? calculateRequiredBet({
        currentStake: round.current_stake,
        isSeen: Boolean(mySeat?.is_seen),
        isRaise: false,
        chaalLimit: table.chaal_limit,
      }).betAmount
    : table.boot_amount;

  const raiseBet = round
    ? calculateRequiredBet({
        currentStake: round.current_stake,
        isSeen: Boolean(mySeat?.is_seen),
        isRaise: true,
        chaalLimit: table.chaal_limit,
      }).betAmount
    : table.boot_amount * 2;

  const canShow = isMyTurn && activePlayingSeats.length === 2;
  const canSideShow = isMyTurn && activePlayingSeats.length >= 3 && Boolean(mySeat?.is_seen);

  const copyRoomCode = () => {
    if (!table.room_code) return;
    void navigator.clipboard.writeText(table.room_code);
    toast.success(`Room code ${table.room_code} copied!`);
  };

  return (
    <div data-testid="tp-stage" className="relative h-dvh overflow-hidden text-foreground bg-[radial-gradient(ellipse_at_50%_40%,#4a1d7a_0%,#2a0f4d_55%,#12061f_100%)]">
      {/* Top Table HUD */}
      <header className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() => {
              if (mySeat) leaveMutation.mutate();
              else void navigate({ to: "/teenpatti" });
            }}
            aria-label="Leave table"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="font-display text-sm font-bold text-primary truncate">{table.name}</h1>
              <span className="rounded bg-emerald-felt/60 px-1.5 py-0.5 text-[10px] font-bold uppercase text-primary">
                {table.mode_id}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Boot {formatChips(table.boot_amount)} • Chaal Limit {formatChips(table.chaal_limit)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {table.room_code && table.is_private && <InviteFriends game="teenpatti" code={table.room_code} compact />}
          {table.room_code && (
            <Button variant="outline" size="sm" onClick={copyRoomCode} className="h-8 px-2 text-xs border-primary/40">
              <Copy className="h-3 w-3 mr-1 text-primary" /> {table.room_code}
            </Button>
          )}
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold",
              connected ? "bg-emerald-deep text-emerald-400" : "bg-crimson/20 text-crimson",
            )}
          >
            {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            <span className="hidden sm:inline">{connected ? "Live" : "Reconnecting"}</span>
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => {
              const next = !soundOn;
              casinoSound.enabled = next;
              setSoundOn(next);
            }}
            aria-label="Toggle sound"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Table menu" data-testid="tp-menu">
                <Menu className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => (mySeat ? leaveMutation.mutate() : void navigate({ to: "/teenpatti" }))}>Exit to lobby</DropdownMenuItem>
              <DropdownMenuItem onClick={() => (mySeat ? leaveMutation.mutate() : void navigate({ to: "/teenpatti" }))}>Switch table</DropdownMenuItem>
              {mySeat && <DropdownMenuItem onClick={() => leaveMutation.mutate()}>Stand up</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => setHowOpen(true)}>How to play</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Audit log">
                <ScrollText className="h-4 w-4" />
              </Button>
            </SheetTrigger>
            <SheetContent className="bg-card border-border w-80 sm:w-96">
              <SheetHeader>
                <SheetTitle className="font-display text-primary flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4" /> Round Audit & Fairness
                </SheetTitle>
              </SheetHeader>
              <div className="mt-4 space-y-3 text-xs">
                {mode && <p className="text-muted-foreground">{mode.description}</p>}
                {round && (
                  <div className="rounded-lg border border-border bg-background/60 p-2.5">
                    <div className="text-[10px] uppercase text-muted-foreground">Server CSPRNG Seed Hash</div>
                    <div className="font-mono text-[11px] break-all text-primary mt-0.5">{round.seed_hash}</div>
                  </div>
                )}
                <div className="space-y-1.5 max-h-[60vh] overflow-y-auto">
                  {events.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between rounded bg-background/50 px-2.5 py-1.5">
                      <span>
                        <strong>{ev.actor_name}</strong> · {ev.event_type.replace(/_/g, " ")}
                      </span>
                      {ev.amount > 0 && <span className="text-primary font-bold">{formatChips(ev.amount)}</span>}
                    </div>
                  ))}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {/* Main Casino Felt Arena */}
      <main className="absolute inset-0">
        <div className="relative h-full w-full">
          {/* Oval Emerald Felt */}
          <div className="jsk-felt-table absolute inset-x-[9%] top-[24%] bottom-[24%] flex flex-col items-center justify-start rounded-[999px] px-4 pb-4 pt-5 text-center">
            <div className="pointer-events-none absolute inset-3 rounded-[999px] border border-primary/25" />

            {/* Center Pot & Joker */}
            <div className="z-10 flex flex-col items-center gap-1.5">
              <span className="font-display text-[11px] uppercase tracking-[0.2em] text-primary/80">
                JSK {table.mode_id.toUpperCase()}
              </span>

              <div className="flex items-center gap-2 rounded-full border border-primary/50 bg-background/75 px-4 py-1.5 shadow-lg">
                <Coins className="h-4 w-4 text-primary" />
                <span className="font-display text-lg sm:text-xl font-bold text-primary">
                  {formatChips(round?.pot ?? 0)}
                </span>
              </div>

              {startIn !== null && (
                <div data-testid="tp-start-countdown" className="rounded-full bg-black/60 px-3 py-1 text-xs font-bold text-white">
                  Game starting in {startIn}
                </div>
              )}

              {round?.status === "playing" && (
                <div className="flex items-center gap-2 text-[11px] text-foreground/85">
                  <span>Stake: {formatChips(round.current_stake)}</span>
                  <span>•</span>
                  <span className={cn("font-bold", secondsLeft <= 6 ? "text-crimson" : "text-primary")}>
                    {secondsLeft}s
                  </span>
                </div>
              )}

              {jokerCard && (
                <div className="mt-1 flex items-center gap-2 rounded-lg bg-background/60 px-2.5 py-1 border border-primary/40">
                  <span className="text-[10px] font-bold uppercase text-primary">Wild Joker</span>
                  <PlayingCard card={jokerCard} size="xs" isJoker />
                </div>
              )}

              {/* Winner Celebration Overlay */}
              {round?.status === "finished" && (
                <div className="jsk-winner-banner mt-1 rounded-xl border border-primary bg-background/90 px-4 py-2 shadow-2xl">
                  <div className="flex items-center justify-center gap-1.5 text-primary font-display font-bold text-sm">
                    <Trophy className="h-4 w-4" />
                    <span>{round.winner_name} Won {formatChips(round.pot)}!</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{round.winner_hand_label}</p>
                </div>
              )}
            </div>
          </div>

          {/* Empty chairs: tap to share the room code (private/room tables) */}
          {mySeat && emptySlots.map((slot) => (
            <button
              key={`empty-${slot}`}
              type="button"
              data-testid="tp-empty-seat"
              disabled={!table.room_code}
              onClick={copyRoomCode}
              aria-label={table.room_code ? `Invite a friend: copy room code ${table.room_code}` : "Open seat"}
              className={cn(
                "absolute z-10 flex flex-col items-center gap-1 text-[11px] font-semibold text-white/70 enabled:hover:text-white",
                SEAT_POSITIONS[slot],
              )}
            >
              <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-dashed border-white/40 bg-white/5 text-2xl leading-none">+</span>
              {table.room_code ? "Invite" : "Open seat"}
            </button>
          ))}

          {/* Positioned Player Seats Around Table */}
          {rotatedSeats.map(({ seat, visualSlot }) => {
            const isTurn = round?.status === "playing" && round.current_turn_seat === seat.seat_index;
            const isDealer = round?.dealer_seat === seat.seat_index;
            const isMe = seat.seat_index === mySeatIndex;
            const isPacked = seat.status === "packed";
            const revealed = revealedHands?.[String(seat.seat_index)];
            const cardsToShow: Card[] | null =
              revealed?.cards ?? (isMe && myCards ? myCards : null);

            return (
              <div
                key={seat.id}
                className={cn(
                  "absolute z-20 flex flex-col items-center gap-1 transition-all",
                  SEAT_POSITIONS[visualSlot],
                  isPacked && "opacity-45 grayscale",
                )}
              >
                {isMe ? (
                  <>
                    {myHandLabel && mySeat?.is_seen && round?.status === "playing" && (
                      <span className="mb-0.5 rounded-md bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground shadow">{myHandLabel}</span>
                    )}
                    {round && seat.status !== "seated" && (
                      <div className="relative flex items-end justify-center">
                        {(cardsToShow ?? [null, null, null]).slice(0, 6).map((card, idx, arr) => (
                          <div
                            key={idx}
                            className="-mx-2"
                            style={{ transform: `rotate(${(idx - (arr.length - 1) / 2) * 7}deg) translateY(${Math.abs(idx - (arr.length - 1) / 2) * 3}px)` }}
                          >
                            {card ? (
                              <PlayingCard
                                card={card}
                                size="md"
                                delayMs={idx * 70}
                                isJoker={
                                  (table.mode_id === "joker" && jokerCard?.rank === card.rank) ||
                                  (table.mode_id === "ak47" && ["A", "K", "4", "7"].includes(card.rank))
                                }
                              />
                            ) : (
                              <PlayingCard faceDown size="md" delayMs={idx * 70} />
                            )}
                          </div>
                        ))}
                        {seat.status === "playing" && !seat.is_seen && (
                          <button
                            type="button"
                            data-testid="tp-see-cards"
                            disabled={actionMutation.isPending}
                            onClick={() => actionMutation.mutate("see")}
                            className="absolute left-1/2 top-1/2 z-30 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-md border border-red-200/50 bg-gradient-to-b from-[#c0152b] to-[#7a0b19] px-3 py-1 text-sm font-bold text-white shadow-lg"
                          >
                            <Eye className="h-4 w-4" aria-hidden /> See
                          </button>
                        )}
                      </div>
                    )}
                    {isTurn && <span className="mt-0.5 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">Your turn</span>}
                  </>
                ) : (
                  <>
                    <div className="max-w-[120px] truncate text-[11px] font-bold text-white drop-shadow">
                      {seat.displayName}{seat.is_bot && <span className="ml-1 rounded border border-primary/60 px-1 text-[9px] font-bold text-primary">AI</span>}
                    </div>
                    <div className="relative">
                      {isTurn && (
                        <svg className="pointer-events-none absolute -inset-1.5 -rotate-90" viewBox="0 0 40 40" data-testid="tp-turn-ring" aria-hidden>
                          <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="2.5" />
                          <circle
                            cx="20" cy="20" r="18" fill="none" strokeLinecap="round" strokeWidth="2.5"
                            stroke={secondsLeft / (table.turn_seconds || 30) > 0.5 ? "#facc15" : secondsLeft / (table.turn_seconds || 30) > 0.25 ? "#fb923c" : "#ef4444"}
                            strokeDasharray={2 * Math.PI * 18}
                            strokeDashoffset={2 * Math.PI * 18 * (1 - Math.max(0, Math.min(1, secondsLeft / (table.turn_seconds || 30))))}
                          />
                        </svg>
                      )}
                      <div className={cn("rounded-full", round?.status === "finished" && round.winner_seat === seat.seat_index && "ring-4 ring-yellow-300 shadow-[0_0_24px_#facc15] animate-pulse")}><PlayerAvatar avatarId={seat.avatarId} photoUserId={seat.is_bot ? null : seat.user_id} size="xl" isActiveTurn={isTurn} isDealer={isDealer} /></div>
                      {(isPacked || (seat.status === "playing" && seat.is_seen)) && (
                        <span className="absolute inset-0 grid place-items-center rounded-full bg-black/55 text-[10px] font-bold text-white">
                          {isPacked ? "Packed" : "Seen"}
                        </span>
                      )}
                      {round && seat.status !== "seated" && (
                        <div
                          className={cn(
                            "absolute top-1/2 flex -translate-y-1/2 items-center -space-x-4",
                            visualSlot >= 4 ? "right-full mr-0.5 flex-row-reverse space-x-reverse" : "left-full ml-0.5",
                          )}
                        >
                          {(cardsToShow ?? [null, null, null]).slice(0, 3).map((card, idx) =>
                            card ? (
                              <PlayingCard key={`${card.rank}-${card.suit}-${idx}`} card={card} size="sm" delayMs={idx * 70} />
                            ) : (
                              <div key={idx} style={{ transform: `rotate(${(idx - 1) * 12}deg)` }}>
                                <PlayingCard faceDown size="sm" delayMs={idx * 70} />
                              </div>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[11px] font-bold text-white">
                      <Coins className="h-3 w-3 text-[#f1c85a]" aria-hidden />
                      {formatChips(seat.chips)}
                    </div>
                    {stateQuery.data?.reconnectingSeats?.includes(seat.seat_index) && (
                      <span data-testid="seat-reconnecting" className="rounded-full border border-primary bg-background/90 px-2 py-0.5 text-[9px] font-semibold uppercase text-primary">Reconnecting</span>
                    )}
                    {seat.last_action && !isPacked && (
                      <span className="rounded-full bg-black/60 px-2 py-0.5 text-[9px] font-semibold uppercase text-white">{seat.last_action}</span>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Side Show Challenge Banner */}
        {isChallengedForSideShow && (
          <div className="absolute left-1/2 top-[40%] z-40 w-[min(28rem,92%)] -translate-x-1/2 rounded-xl border border-primary bg-card p-3 flex items-center justify-between gap-3 shadow-xl">
            <div className="text-xs">
              <p className="font-bold text-primary">Side Show Requested!</p>
              <p className="text-muted-foreground">Accept to compare cards privately. Lower hand packs.</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button
                size="sm"
                onClick={() => actionMutation.mutate("side_show_accept")}
                className="jsk-gold-gradient text-primary-foreground font-bold border-0"
              >
                Accept
              </Button>
              <Button size="sm" variant="outline" onClick={() => actionMutation.mutate("side_show_decline")}>
                Decline
              </Button>
            </div>
          </div>
        )}
      </main>

      <Dialog open={howOpen} onOpenChange={setHowOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>How to play</DialogTitle></DialogHeader>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>Each player pays the boot and gets 3 cards. Best hand wins the pot.</li>
            <li>Blind: play without seeing your cards. Seen: look at your cards first.</li>
            <li>Blind bets the current stake (2x to raise). Chaal bets double (2x to raise).</li>
            <li>Pack to fold. Side Show compares with the player before you. Show ends the hand when two are left.</li>
            <li>Run out of time and you are packed automatically.</li>
          </ul>
        </DialogContent>
      </Dialog>

      {/* Bottom Action Controls */}
      <footer className="absolute inset-x-0 bottom-0 z-30 border-t-2 border-[#8a5a3a] bg-gradient-to-b from-[#3b1d1d] to-[#1f0d0d] px-3 py-2">
        <div className="mx-auto max-w-4xl">
          {!mySeat ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {seats.length}/{table.max_players} seated • Min {formatChips(table.boot_amount * 2)} coins
              </p>
              <Button
                disabled={joinMutation.isPending}
                onClick={() => joinMutation.mutate()}
                className="jsk-gold-gradient text-primary-foreground font-bold border-0 px-6"
              >
                {joinMutation.isPending ? "Sitting..." : "Take a Seat"}
              </Button>
            </div>
          ) : !round || round.status !== "playing" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {seats.length < table.max_players && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={addBotMutation.isPending}
                    onClick={() => addBotMutation.mutate()}
                    className="border-primary/40"
                  >
                    <UserPlus className="h-4 w-4 mr-1.5 text-primary" />
                    Find Player
                  </Button>
                )}
                <span className="text-xs text-muted-foreground">
                  {seats.length < 2 ? "Waiting for players to join..." : `${seats.length} players ready`}
                </span>
              </div>
              <Button
                disabled={seats.length < 2 || startMutation.isPending}
                onClick={() => startMutation.mutate()}
                className="jsk-gold-gradient text-primary-foreground font-bold border-0 px-6"
              >
                <Play className="h-4 w-4 mr-1.5 fill-current" />
                {startMutation.isPending ? "Dealing..." : "Deal New Hand"}
              </Button>
            </div>
          ) : (
            <div data-testid="tp-action-bar" className="flex items-stretch gap-2">
              <Button
                variant="destructive"
                disabled={!isMyTurn || actionMutation.isPending}
                onClick={() => actionMutation.mutate("pack")}
                size="sm"
                className="!h-14 flex-1 border border-red-300/30 bg-gradient-to-b from-[#c0152b] to-[#7a0b19] text-base font-bold"
              >
                Pack
              </Button>

              {activePlayingSeats.length === 2 ? (
                <Button
                  disabled={!canShow || actionMutation.isPending}
                  onClick={() => actionMutation.mutate("show")}
                  size="sm"
                className="!h-14 flex-1 border border-red-300/30 bg-gradient-to-b from-[#c0152b] to-[#7a0b19] text-base font-bold text-white"
                >
                  <Hand className="h-4 w-4 mr-1" /> Show
                </Button>
              ) : (
                <Button
                  disabled={!canSideShow || actionMutation.isPending}
                  onClick={() => actionMutation.mutate("side_show_request")}
                  size="sm"
                className="!h-14 flex-1 border border-red-300/30 bg-gradient-to-b from-[#c0152b] to-[#7a0b19] text-sm font-bold text-white"
                >
                  Side Show
                </Button>
              )}

              <div data-testid="tp-my-balance" className="flex min-w-[6.5rem] flex-[1.3] items-center justify-center gap-1.5 rounded-md border border-border bg-background/60 px-2 text-lg font-extrabold text-[#f1c85a]">
                <Coins className="h-5 w-5 shrink-0" aria-hidden />
                {formatChips(mySeat.chips)}
              </div>

              <Button
                disabled={!isMyTurn || actionMutation.isPending}
                onClick={() => actionMutation.mutate(mySeat.is_seen ? "chaal" : "blind")}
                size="sm"
                className="!h-14 flex-1 flex-col gap-0 border border-red-300/30 bg-gradient-to-b from-[#c0152b] to-[#7a0b19] font-bold leading-tight text-white"
              >
                <span className="text-sm">{mySeat.is_seen ? "Chaal" : "Blind"}</span>
                <span className="text-base">{formatChips(normalBet)}</span>
              </Button>

              <Button
                disabled={!isMyTurn || actionMutation.isPending}
                onClick={() => actionMutation.mutate("raise")}
                size="sm"
                className="!h-14 flex-1 flex-col gap-0 border border-yellow-200/40 bg-gradient-to-b from-[#3fcf4a] to-[#1f8f2c] font-bold leading-tight text-white"
              >
                <span className="text-sm">{mySeat.is_seen ? "Chaal" : "Blind"} 2x</span>
                <span className="text-base">{formatChips(raiseBet)}</span>
              </Button>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}