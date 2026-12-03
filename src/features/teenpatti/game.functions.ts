import {enforceRateLimit} from "@/server/rate-limit";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureTpPlayer } from "./player.server";
import { canAnswerSideShow } from "./side-show";
import { claimRound, debitChips, payPot } from "./round-claim";
import { walletCoins } from "./player.server";
import { canSit } from "./tiers";
import { TP_GRACE_MS, tpTimeoutDecision } from "@/game/liveness";
import { graceUsedFor, logDisconnects, tryGrantGrace, userIsOffline } from "@/features/presence/liveness.server";
import { TEEN_PATTI_OPEN } from "./flag";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import {
  calculateRequiredBet,
  createShuffledDeck,
  evaluateHandForMode,
  type Card,
  type GameModeId,
  type Rank,
} from "@/features/teenpatti/engine";

const ONLINE_PLAYER_POOL = [
  { name: "Aarav Sharma", username: "aarav_99", avatar: "royal-king" },
  { name: "Priya Nair", username: "priya_k", avatar: "emerald-queen" },
  { name: "Kabir Malhotra", username: "kabir_m", avatar: "spade-knight" },
  { name: "Rohan Verma", username: "rohan_v", avatar: "diamond-duke" },
  { name: "Ananya Rao", username: "ananya_r", avatar: "golden-lotus" },
  { name: "Vikram Singh", username: "vikram_s", avatar: "ruby-ace" },
  { name: "Neha Patel", username: "neha_p", avatar: "club-baron" },
  { name: "Siddharth Joshi", username: "sid_joshi", avatar: "imperial-star" },
] as const;

function pickOnlinePlayer(usedNames: Set<string | null>, fallbackIdx: number) {
  const available = ONLINE_PLAYER_POOL.filter((p) => !usedNames.has(p.name));
  if (available.length > 0) {
    const rand = crypto.getRandomValues(new Uint8Array(1))[0]!;
    return available[rand % available.length]!;
  }
  return ONLINE_PLAYER_POOL[fallbackIdx % ONLINE_PLAYER_POOL.length]!;
}

function randomPlayerChips(bootAmount: number): number {
  const rand = crypto.getRandomValues(new Uint16Array(1))[0]! % 220;
  return Math.max(15000, bootAmount * (80 + rand));
}

interface SeatRow {
  id: string;
  table_id: string;
  seat_index: number;
  user_id: string | null;
  is_bot: boolean;
  bot_name: string | null;
  bot_avatar: string | null;
  bot_chips: number;
  status: string;
  is_seen: boolean;
  total_bet: number;
  last_action: string | null;
  last_seen_at: string;
}

function nextActiveSeat(seats: SeatRow[], currentSeat: number): number | null {
  const active = seats.filter((s) => s.status === "playing").sort((a, b) => a.seat_index - b.seat_index);
  if (active.length === 0) return null;
  const after = active.find((s) => s.seat_index > currentSeat);
  return (after ?? active[0])!.seat_index;
}

function prevActiveSeat(seats: SeatRow[], currentSeat: number): SeatRow | null {
  const active = seats.filter((s) => s.status === "playing").sort((a, b) => a.seat_index - b.seat_index);
  if (active.length < 2) return null;
  const idx = active.findIndex((s) => s.seat_index === currentSeat);
  if (idx === -1) return null;
  return active[(idx - 1 + active.length) % active.length] ?? null;
}

export async function settleRound(params: {
  supabaseAdmin: any;
  table: any;
  round: any;
  seats: SeatRow[];
  winnerSeatIndex: number;
  winnerHandLabel: string;
  revealCards: boolean;
  reason: string;
}) {
  const { supabaseAdmin, table, round, seats, winnerSeatIndex, winnerHandLabel, revealCards, reason } = params;
  const { data: hands } = await supabaseAdmin.from("tp_hands").select("*").eq("round_id", round.id);
  const handBySeat = new Map<number, any>();
  for (const h of hands ?? []) handBySeat.set(h.seat_index, h);

  const winnerSeat = seats.find((s) => s.seat_index === winnerSeatIndex);
  let winnerName = winnerSeat?.bot_name ?? "Player";
  if (winnerSeat?.user_id) {
    const { data: prof } = await supabaseAdmin
      .from("tp_players")
      .select("display_name")
      .eq("id", winnerSeat.user_id)
      .single();
    if (prof) {
      winnerName = prof.display_name;
      // Migration 0028: one database call pays the pot once (unique reference) with the player's row locked.
      await payPot(supabaseAdmin, winnerSeat.user_id, round.id, round.pot, `Won pot at ${table.name} (${round.mode_id.toUpperCase()})`);
    }
  } else if (winnerSeat?.is_bot) {
    await supabaseAdmin
      .from("tp_seats")
      .update({ bot_chips: winnerSeat.bot_chips + round.pot })
      .eq("id", winnerSeat.id);
  }

  // Record game_history for every human participant (win/loss counters are added in SQL, once per round, at the end)
  for (const seat of seats) {
    if (!seat.user_id) continue;
    const hand = handBySeat.get(seat.seat_index);
    const isWinner = seat.seat_index === winnerSeatIndex;
    await supabaseAdmin.from("tp_history").insert({
      round_id: round.id,
      table_id: table.id,
      user_id: seat.user_id,
      mode_id: round.mode_id,
      table_name: table.name,
      boot_amount: round.boot_amount,
      result: isWinner ? "win" : seat.status === "packed" ? "pack" : "loss",
      chips_delta: isWinner ? round.pot - seat.total_bet : -seat.total_bet,
      pot_amount: round.pot,
      hand_cards: hand?.cards ?? [],
      hand_label: hand?.hand_rank_label ?? null,
      winner_name: winnerName,
    });
  }

  const revealedHands: Record<string, { cards: Card[]; label: string; score: number }> = {};
  if (revealCards) {
    for (const seat of seats) {
      if (seat.status === "playing") {
        const h = handBySeat.get(seat.seat_index);
        if (h) {
          revealedHands[String(seat.seat_index)] = {
            cards: h.cards as Card[],
            label: h.hand_rank_label ?? "",
            score: Number(h.hand_score ?? 0),
          };
        }
      }
    }
  }

  await supabaseAdmin
    .from("tp_rounds")
    .update({
      status: "finished",
      current_turn_seat: null,
      side_show_from_seat: null,
      side_show_to_seat: null,
      winner_seat: winnerSeatIndex,
      winner_user_id: winnerSeat?.user_id ?? null,
      winner_name: winnerName,
      winner_hand_label: winnerHandLabel,
      revealed_hands: revealCards ? revealedHands : null,
      ended_at: new Date().toISOString(),
    })
    .eq("id", round.id);

  await supabaseAdmin.from("tp_tables").update({ status: "showdown", updated_at: new Date().toISOString() }).eq("id", table.id);

  await supabaseAdmin.from("tp_events").insert({
    round_id: round.id,
    table_id: table.id,
    seat_index: winnerSeatIndex,
    user_id: winnerSeat?.user_id ?? null,
    actor_name: winnerName,
    event_type: "winner",
    amount: round.pot,
    payload: { reason, handLabel: winnerHandLabel },
  });

  // games_played / won / lost +1 for each person dealt in, in SQL, once per round (migration 0029). A failure here never undoes the finished round;
  // the call is safe to repeat.
  try {
    const stats = await supabaseAdmin.rpc("tp_record_round_stats", { p_round: round.id });
    if (stats.error) console.error("tp_record_round_stats failed:", stats.error.message);
  } catch (e) {
    console.error("tp_record_round_stats failed:", e instanceof Error ? e.message : e);
  }
}

async function resolveShowdown(supabaseAdmin: any, table: any, round: any, seats: SeatRow[], reason: string) {
  const activeSeats = seats.filter((s) => s.status === "playing");
  const { data: hands } = await supabaseAdmin.from("tp_hands").select("*").eq("round_id", round.id);
  const modeId = round.mode_id as GameModeId;
  const jokerRank = (round.joker_card as Card | null)?.rank ?? null;

  let bestSeat = activeSeats[0]!.seat_index;
  let bestScore = -Infinity;
  let bestLabel = "High Card";

  for (const seat of activeSeats) {
    const h = (hands ?? []).find((x: any) => x.seat_index === seat.seat_index);
    if (!h) continue;
    const evald = evaluateHandForMode(h.cards as Card[], modeId, jokerRank);
    if (evald.compareScore > bestScore) {
      bestScore = evald.compareScore;
      bestSeat = seat.seat_index;
      bestLabel = evald.label;
    }
  }

  await settleRound({
    supabaseAdmin,
    table,
    round,
    seats,
    winnerSeatIndex: bestSeat,
    winnerHandLabel: bestLabel,
    revealCards: true,
    reason,
  });
}

async function debitSeatChips(
  supabaseAdmin: any,
  seat: SeatRow,
  amount: number,
  tableName: string,
  roundId: string,
  actionLabel: string,
  reference: string = `bet:${roundId}:${seat.seat_index}:${crypto.randomUUID()}`,
): Promise<{ ok: boolean; actorName: string }> {
  if (seat.is_bot) {
    if (seat.bot_chips < amount) return { ok: false, actorName: seat.bot_name ?? "Bot" };
    await supabaseAdmin
      .from("tp_seats")
      .update({
        bot_chips: seat.bot_chips - amount,
        total_bet: seat.total_bet + amount,
        last_action: actionLabel,
      })
      .eq("id", seat.id);
    return { ok: true, actorName: seat.bot_name ?? "Bot" };
  }

  if (!seat.user_id) return { ok: false, actorName: "Player" };
  // The chips move inside the database (migration 0028): row locked, never below 0, one reference once.
  const moved = await debitChips(supabaseAdmin, seat.user_id, amount, `${actionLabel} at ${tableName}`, roundId, reference);
  const who = await supabaseAdmin.from("tp_players").select("display_name").eq("id", seat.user_id).maybeSingle();
  const actorName = (who.data?.display_name as string | undefined) ?? "Player";
  if (!moved.ok) return { ok: false, actorName };
  if (!moved.duplicate) {
    await supabaseAdmin.from("tp_seats").update({ total_bet: seat.total_bet + amount, last_action: actionLabel, last_seen_at: new Date().toISOString() }).eq("id", seat.id);
  }
  return { ok: true, actorName };
}

export const getTableState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ tableId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const { data: table, error } = await supabaseAdmin
      .from("tp_tables")
      .select("*")
      .eq("id", data.tableId)
      .maybeSingle();
    if (error || !table) throw new Error("Table not found");

    const [modeRes, seatsRes] = await Promise.all([
      supabaseAdmin.from("tp_modes").select("*").eq("id", table.mode_id).single(),
      supabaseAdmin.from("tp_seats").select("*").eq("table_id", table.id).order("seat_index", { ascending: true }),
    ]);

    const rawSeats = (seatsRes.data ?? []) as SeatRow[];
    const userIds = rawSeats.map((s) => s.user_id).filter(Boolean) as string[];
    const profileMap = new Map<string, { display_name: string; username: string; avatar_id: string; chips: number }>();
    if (userIds.length > 0) {
      const { data: profiles } = await supabaseAdmin
        .from("tp_players")
        .select("id, display_name, username, avatar_id, chips")
        .in("id", userIds);
      const coins = await walletCoins(supabaseAdmin, userIds);
      for (const p of profiles ?? []) profileMap.set(p.id, { ...p, chips: coins.get(p.id) ?? 0 }); // the balance is the one wallet
    }

    const seats = rawSeats.map((s) => {
      const p = s.user_id ? profileMap.get(s.user_id) : undefined;
      const poolMatch = s.is_bot ? ONLINE_PLAYER_POOL.find((op) => op.name === s.bot_name) : undefined;
      return {
        ...s,
        is_bot: s.is_bot, // computers are always shown as AI
        displayName: s.is_bot ? (s.bot_name ?? "Aarav Sharma") : (p?.display_name ?? "Player"),
        username: s.is_bot ? (poolMatch?.username ?? "player_jsk") : (p?.username ?? "player"),
        avatarId: s.is_bot ? (s.bot_avatar ?? "royal-king") : (p?.avatar_id ?? "royal-king"),
        chips: s.is_bot ? s.bot_chips : (p?.chips ?? 0),
      };
    });

    let round: any = null;
    let events: any[] = [];
    let myCards: Card[] | null = null;
    let myHandLabel: string | null = null;

    if (table.current_round_id) {
      const [roundRes, eventsRes] = await Promise.all([
        supabaseAdmin.from("tp_rounds").select("*").eq("id", table.current_round_id).maybeSingle(),
        supabaseAdmin
          .from("tp_events")
          .select("*")
          .eq("round_id", table.current_round_id)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      round = roundRes.data;
      events = (eventsRes.data ?? []).reverse();

      const mySeat = seats.find((s) => s.user_id === context.userId);
      if (mySeat && round && (mySeat.is_seen || round.status === "finished" || round.status === "showdown")) {
        const { data: myHand } = await supabaseAdmin
          .from("tp_hands")
          .select("cards, hand_rank_label")
          .eq("round_id", round.id)
          .eq("seat_index", mySeat.seat_index)
          .maybeSingle();
        if (myHand) {
          myCards = myHand.cards as unknown as Card[];
          myHandLabel = myHand.hand_rank_label;
        }
      }
    }

    const mySeat = seats.find((s) => s.user_id === context.userId) ?? null;
    const activeTurnRawSeat =
      round?.status === "playing" ? rawSeats.find((s) => s.seat_index === round.current_turn_seat) : null;
    const sideShowTargetRawSeat =
      round?.status === "playing" && round.side_show_to_seat !== null
        ? rawSeats.find((s) => s.seat_index === round.side_show_to_seat)
        : null;
    const hasPendingAutoTurn = Boolean(
      sideShowTargetRawSeat?.is_bot || (!sideShowTargetRawSeat && activeTurnRawSeat?.is_bot),
    );

    // seats whose person is inside their +30 s grace right now (shown to the others as Reconnecting…)
    let reconnectingSeats: number[] = [];
    if (round?.status === "playing") {
      try {
        const g = await supabaseAdmin.from("disconnect_events").select("user_id").eq("game", "teenpatti").eq("ref", round.id).eq("kind", "grace").gt("created_at", new Date(Date.now() - TP_GRACE_MS).toISOString());
        if (!g.error) { const who = new Set((g.data ?? []).map((x: { user_id: string }) => x.user_id)); reconnectingSeats = rawSeats.filter((s) => s.user_id && who.has(s.user_id) && s.status === "playing").map((s) => s.seat_index); }
      } catch { /* migration 0041 not applied: nobody is reconnecting */ }
    }
    return {
      table,
      mode: modeRes.data,
      seats,
      round,
      events,
      reconnectingSeats,
      mySeatIndex: mySeat?.seat_index ?? null,
      myCards,
      myHandLabel,
      hasPendingAutoTurn,
      serverNow: new Date().toISOString(),
    };
  });

export const joinTable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ tableId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    enforceRateLimit('tp-join',context.userId,10,60_000);
    if (!TEEN_PATTI_OPEN) throw new Error("Teen Patti is not open yet.");
    await ensureTpPlayer((await import("@/integrations/supabase/client.server")).supabaseAdmin, context.userId);
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const [tableRes, profileRes, seatsRes] = await Promise.all([
      supabaseAdmin.from("tp_tables").select("*").eq("id", data.tableId).single(),
      supabaseAdmin.from("tp_players").select("chips, status").eq("id", context.userId).single(),
      supabaseAdmin.from("tp_seats").select("*").eq("table_id", data.tableId),
    ]);

    const table = tableRes.data;
    const profile = profileRes.data;
    if (!table || table.status === "closed") throw new Error("Table is no longer open");
    if (!profile || profile.status !== "active") throw new Error("Your account is restricted from joining tables");
    const myCoins = (await walletCoins(supabaseAdmin, [context.userId])).get(context.userId) ?? 0;
    // Sit rule (tiers, migration 0033): the balance must cover the table's entry. Older rows without an entry keep the old "2 x boot" minimum.
    const entry = Number(table.min_entry_chips) > 0 ? Number(table.min_entry_chips) : table.boot_amount * 2;
    if (!canSit(myCoins, entry)) {
      throw new Error(`You need ${entry} coins to sit at this table`);
    }

    const seats = (seatsRes.data ?? []) as SeatRow[];
    const existing = seats.find((s) => s.user_id === context.userId);
    if (existing) {
      await supabaseAdmin
        .from("tp_seats")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", existing.id);
      return { seatIndex: existing.seat_index };
    }

    const occupied = new Set(seats.map((s) => s.seat_index));
    let openSeat = -1;
    for (let i = 0; i < table.max_players; i++) {
      if (!occupied.has(i)) {
        openSeat = i;
        break;
      }
    }
    // If table is full, replace an idle simulated seat so real players always get a seat
    if (openSeat === -1) {
      const replaceable = seats.find((s) => s.is_bot && s.status !== "playing");
      if (replaceable) {
        await supabaseAdmin.from("tp_seats").delete().eq("id", replaceable.id);
        openSeat = replaceable.seat_index;
        occupied.delete(openSeat);
      }
    }
    if (openSeat === -1) throw new Error("Table is currently full");

    const { error } = await supabaseAdmin.from("tp_seats").insert({
      table_id: table.id,
      seat_index: openSeat,
      user_id: context.userId,
      is_bot: false,
      status: "seated",
    });
    if (error) throw new Error(error.message);

    // Auto-seat realistic online opponents when no one else is at a public table
    occupied.add(openSeat);
    const usedNames = new Set(seats.map((s) => s.bot_name));
    const targetMinSeats = table.is_private ? 1 : Math.min(3, table.max_players);
    let currentCount = seats.length + 1;
    for (let i = 0; i < table.max_players && currentCount < targetMinSeats; i++) {
      if (occupied.has(i)) continue;
      const player = pickOnlinePlayer(usedNames, i);
      usedNames.add(player.name);
      occupied.add(i);
      currentCount++;
      await supabaseAdmin.from("tp_seats").insert({
        table_id: table.id,
        seat_index: i,
        is_bot: true,
        bot_name: player.name,
        bot_avatar: player.avatar,
        bot_chips: randomPlayerChips(table.boot_amount),
        status: "seated",
      });
    }

    return { seatIndex: openSeat };
  });

export const addBotToTable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ tableId: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const [tableRes, seatsRes] = await Promise.all([
      supabaseAdmin.from("tp_tables").select("*").eq("id", data.tableId).single(),
      supabaseAdmin.from("tp_seats").select("*").eq("table_id", data.tableId),
    ]);
    const table = tableRes.data;
    if (!table || table.status === "closed") throw new Error("Table is closed");

    const seats = (seatsRes.data ?? []) as SeatRow[];
    const occupied = new Set(seats.map((s) => s.seat_index));
    let openSeat = -1;
    for (let i = 0; i < table.max_players; i++) {
      if (!occupied.has(i)) {
        openSeat = i;
        break;
      }
    }
    if (openSeat === -1) throw new Error("No empty seats available");

    const usedNames = new Set(seats.map((s) => s.bot_name));
    const player = pickOnlinePlayer(usedNames, openSeat);
    await supabaseAdmin.from("tp_seats").insert({
      table_id: table.id,
      seat_index: openSeat,
      is_bot: true,
      bot_name: player.name,
      bot_avatar: player.avatar,
      bot_chips: randomPlayerChips(table.boot_amount),
      status: "seated",
    });
    return { seatIndex: openSeat, name: player.name };
  });

export const leaveTable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ tableId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const [tableRes, seatsRes] = await Promise.all([
      supabaseAdmin.from("tp_tables").select("*").eq("id", data.tableId).maybeSingle(),
      supabaseAdmin.from("tp_seats").select("*").eq("table_id", data.tableId),
    ]);
    const table = tableRes.data;
    const seats = (seatsRes.data ?? []) as SeatRow[];
    const mySeat = seats.find((s) => s.user_id === context.userId);
    if (!mySeat || !table) return { ok: true };

    // If mid-round, pack first and check if round should settle
    if (table.current_round_id && mySeat.status === "playing") {
      const { data: round } = await supabaseAdmin
        .from("tp_rounds")
        .select("*")
        .eq("id", table.current_round_id)
        .maybeSingle();
      if (round && round.status === "playing") {
        mySeat.status = "packed";
        await supabaseAdmin
          .from("tp_seats")
          .update({ status: "packed", last_action: "Left Table" })
          .eq("id", mySeat.id);
        await supabaseAdmin.from("tp_events").insert({
          round_id: round.id,
          table_id: table.id,
          seat_index: mySeat.seat_index,
          user_id: context.userId,
          actor_name: "Player",
          event_type: "disconnect_pack",
          amount: 0,
        });

        const remaining = seats.filter((s) => s.status === "playing");
        if (remaining.length === 1) {
          await settleRound({
            supabaseAdmin,
            table,
            round,
            seats,
            winnerSeatIndex: remaining[0]!.seat_index,
            winnerHandLabel: "Won by Fold",
            revealCards: false,
            reason: "Opponent left table",
          });
        } else if (round.current_turn_seat === mySeat.seat_index) {
          const nextSeat = nextActiveSeat(seats, mySeat.seat_index);
          await supabaseAdmin
            .from("tp_rounds")
            .update({
              current_turn_seat: nextSeat,
              turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
            })
            .eq("id", round.id);
        }
      }
    }

    await supabaseAdmin.from("tp_seats").delete().eq("id", mySeat.id);
    return { ok: true };
  });

export const startRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ tableId: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const [tableRes, modeRes, seatsRes] = await Promise.all([
      supabaseAdmin.from("tp_tables").select("*").eq("id", data.tableId).single(),
      supabaseAdmin.from("tp_modes").select("*"),
      supabaseAdmin.from("tp_seats").select("*").eq("table_id", data.tableId).order("seat_index", { ascending: true }),
    ]);
    const table = tableRes.data;
    if (!table) throw new Error("Table not found");
    const mode = (modeRes.data ?? []).find((m: any) => m.id === table.mode_id);
    const seats = (seatsRes.data ?? []) as SeatRow[];
    if (seats.length < 2) throw new Error("At least 2 players are needed to deal a hand");

    // Prevent starting over an already active playing round
    if (table.current_round_id) {
      const { data: activeRound } = await supabaseAdmin
        .from("tp_rounds")
        .select("status")
        .eq("id", table.current_round_id)
        .maybeSingle();
      if (activeRound?.status === "playing") {
        throw new Error("A round is already in progress");
      }
    }

    const { deck, seedHash } = await createShuffledDeck();
    const cardsPerPlayer = mode?.cards_per_player ?? 3;
    const roundNumber = (table.round_number ?? 0) + 1;
    const jokerCard: Card | null = table.mode_id === "joker" ? deck.pop()! : null;

    const seatIndices = seats.map((s) => s.seat_index).sort((a, b) => a - b);
    const nextDealer = seatIndices.find((idx) => idx > table.dealer_seat) ?? seatIndices[0]!;
    const firstTurn = seatIndices.find((idx) => idx > nextDealer) ?? seatIndices[0]!;

    const { data: round, error: roundErr } = await supabaseAdmin
      .from("tp_rounds")
      .insert({
        table_id: table.id,
        mode_id: table.mode_id,
        round_number: roundNumber,
        boot_amount: table.boot_amount,
        current_stake: table.boot_amount,
        pot: 0,
        joker_card: jokerCard as unknown as Json,
        dealer_seat: nextDealer,
        current_turn_seat: firstTurn,
        turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
        status: "playing",
        seed_hash: seedHash,
      })
      .select("*")
      .single();
    if (roundErr || !round) throw new Error(roundErr?.message ?? "Could not start round");

    let pot = 0;
    const activeParticipantSeats: number[] = [];

    for (const seat of seats) {
      // Reset seat bet first
      seat.total_bet = 0;
      const debited = await debitSeatChips(
        supabaseAdmin,
        seat,
        table.boot_amount,
        table.name,
        round.id,
        `Boot ${table.boot_amount}`,
        `boot:${round.id}:${seat.seat_index}`,
      );
      if (!debited.ok) {
        await supabaseAdmin
          .from("tp_seats")
          .update({ status: "packed", is_seen: false, total_bet: 0, last_action: "Low Chips" })
          .eq("id", seat.id);
        continue;
      }

      pot += table.boot_amount;
      activeParticipantSeats.push(seat.seat_index);
      const dealtCards = deck.splice(0, cardsPerPlayer);
      const evald = evaluateHandForMode(dealtCards, table.mode_id as GameModeId, jokerCard?.rank ?? null);

      await supabaseAdmin
        .from("tp_seats")
        .update({
          status: "playing",
          is_seen: false,
          total_bet: table.boot_amount,
          last_action: "Boot",
        })
        .eq("id", seat.id);

      await supabaseAdmin.from("tp_hands").insert({
        round_id: round.id,
        table_id: table.id,
        seat_index: seat.seat_index,
        user_id: seat.user_id,
        cards: dealtCards as unknown as Json,
        selected_cards: evald.bestCards as unknown as Json,
        hand_rank_label: evald.label,
        hand_score: evald.compareScore,
      });
    }

    if (activeParticipantSeats.length < 2) {
      await supabaseAdmin.from("tp_rounds").update({ status: "cancelled" }).eq("id", round.id);
      throw new Error("Not enough players with sufficient chips to start");
    }

    const validFirstTurn = activeParticipantSeats.includes(firstTurn) ? firstTurn : activeParticipantSeats[0]!;
    await supabaseAdmin
      .from("tp_rounds")
      .update({ pot, current_turn_seat: validFirstTurn })
      .eq("id", round.id);

    await supabaseAdmin
      .from("tp_tables")
      .update({
        status: "playing",
        current_round_id: round.id,
        round_number: roundNumber,
        dealer_seat: nextDealer,
        joker_rank: jokerCard?.rank ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", table.id);

    await supabaseAdmin.from("tp_events").insert({
      round_id: round.id,
      table_id: table.id,
      actor_name: "Dealer",
      event_type: "round_start",
      amount: pot,
      payload: {
        roundNumber,
        bootAmount: table.boot_amount,
        joker: jokerCard as unknown as Json,
        seedHash: seedHash.slice(0, 16),
      },
    });

    return { roundId: round.id, pot };
  });

const actionSchema = z.object({
  tableId: z.string().uuid(),
  action: z.enum([
    "see",
    "blind",
    "chaal",
    "raise",
    "pack",
    "side_show_request",
    "side_show_accept",
    "side_show_decline",
    "show",
    "timeout_check",
    "bot_turn",
  ]),
});

// Actions at one table run one after another (the app runs as a single server process), so a double click, two tabs or two
// players triggering the same bot move / timeout can never act on the same stale state twice.
const tableQueues = new Map<string, Promise<unknown>>();
async function withTableLock<T>(tableId: string, work: () => Promise<T>): Promise<T> {
  const previous = tableQueues.get(tableId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(work);
  const tail = run.catch(() => undefined);
  tableQueues.set(tableId, tail);
  try { return await run; } finally { if (tableQueues.get(tableId) === tail) tableQueues.delete(tableId); }
}

/** The turn-timer check for the person whose turn it is, run by the background worker (through /api/tp-timeouts). The person's own seat is the "actor", as in the browser's timeout check. */
export function runTimeoutCheck(tableId: string, userId: string) {
  return withTableLock(tableId, () => runGameAction({ tableId, action: "timeout_check" } as z.infer<typeof actionSchema>, { userId }));
}

export const performGameAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => actionSchema.parse(data))
  .handler(({ data, context }) => {
    enforceRateLimit("tp-action", context.userId, 10, 1_000);
    return withTableLock(data.tableId, () => runGameAction(data, context));
  });

async function runGameAction(data: z.infer<typeof actionSchema>, context: { userId: string }) {
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const { data: table } = await supabaseAdmin.from("tp_tables").select("*").eq("id", data.tableId).single();
    if (!table || !table.current_round_id) throw new Error("No active round at this table");

    const [roundRes, seatsRes] = await Promise.all([
      supabaseAdmin.from("tp_rounds").select("*").eq("id", table.current_round_id).single(),
      supabaseAdmin.from("tp_seats").select("*").eq("table_id", table.id).order("seat_index", { ascending: true }),
    ]);
    const round = roundRes.data;
    const seats = (seatsRes.data ?? []) as SeatRow[];
    if (!round || round.status !== "playing") return { settled: true };

    const mySeat = seats.find((s) => s.user_id === context.userId);
    // Only someone seated at this table may act on it (this also covers Side Show answers for computer seats, bot turns and timeouts).
    if (!mySeat) throw new Error("You are not seated at this table");
    // Migration 0028: an action that changes the round first claims it (version N -> N+1). If another action got there first: retry.
    let claimed = false;
    const claim = async () => {
      if (claimed) return;
      if (!(await claimRound(supabaseAdmin, round.id, round.version ?? 0))) throw new Error("Table changed, retry");
      claimed = true; round.version = (round.version ?? 0) + 1;
    };
    let betSeq = 0;
    const betRef = (s: SeatRow) => `bet:${round.id}:${s.seat_index}:${round.version ?? 0}:${betSeq++}`;
    const currentSeat = seats.find((s) => s.seat_index === round.current_turn_seat);

    // 1. SEE CARDS (allowed anytime during round for the seated playing user)
    if (data.action === "see") {
      if (!mySeat || mySeat.status !== "playing") throw new Error("You are not active in this round");
      if (!mySeat.is_seen) {
        await supabaseAdmin.from("tp_seats").update({ is_seen: true, last_action: "Seen" }).eq("id", mySeat.id);
        await supabaseAdmin.from("tp_events").insert({
          round_id: round.id,
          table_id: table.id,
          seat_index: mySeat.seat_index,
          user_id: context.userId,
          actor_name: "Player",
          event_type: "see_cards",
          amount: 0,
        });
      }
      return { ok: true };
    }

    // 2. SIDE SHOW ACCEPT / DECLINE
    if (data.action === "side_show_accept" || data.action === "side_show_decline") {
      if (round.side_show_to_seat === null || round.side_show_from_seat === null) {
        throw new Error("No pending Side Show request");
      }
      const targetSeat = seats.find((s) => s.seat_index === round.side_show_to_seat);
      const fromSeat = seats.find((s) => s.seat_index === round.side_show_from_seat);
      if (!targetSeat || !fromSeat) throw new Error("Invalid Side Show seats");
      if (!canAnswerSideShow(mySeat, targetSeat)) {
        throw new Error("Only a player seated and playing at this table can respond to Side Show (for a person, only the challenged player)");
      }
      await claim();

      if (data.action === "side_show_decline") {
        const nextTurn = nextActiveSeat(seats, fromSeat.seat_index);
        await supabaseAdmin
          .from("tp_rounds")
          .update({
            side_show_from_seat: null,
            side_show_to_seat: null,
            current_turn_seat: nextTurn,
            turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
          })
          .eq("id", round.id);
        await supabaseAdmin.from("tp_events").insert({
          round_id: round.id,
          table_id: table.id,
          seat_index: targetSeat.seat_index,
          user_id: targetSeat.user_id,
          actor_name: targetSeat.bot_name ?? "Player",
          event_type: "side_show_decline",
          amount: 0,
        });
        return { ok: true };
      }

      // Side Show Accepted — compare hands server-side; loser is packed!
      const { data: twoHands } = await supabaseAdmin
        .from("tp_hands")
        .select("*")
        .eq("round_id", round.id)
        .in("seat_index", [fromSeat.seat_index, targetSeat.seat_index]);
      const fromHand = (twoHands ?? []).find((h: any) => h.seat_index === fromSeat.seat_index);
      const targetHand = (twoHands ?? []).find((h: any) => h.seat_index === targetSeat.seat_index);
      if (!fromHand || !targetHand) throw new Error("Hands not found for Side Show");
      const jokerRank = (round.joker_card as Card | null)?.rank ?? null;
      const fromEval = evaluateHandForMode(fromHand.cards as unknown as Card[], round.mode_id as GameModeId, jokerRank);
      const targetEval = evaluateHandForMode(targetHand.cards as unknown as Card[], round.mode_id as GameModeId, jokerRank);
      // On tie, requester loses per standard Teen Patti rules
      const loserSeat = fromEval.compareScore > targetEval.compareScore ? targetSeat : fromSeat;
      loserSeat.status = "packed";
      await supabaseAdmin
        .from("tp_seats")
        .update({ status: "packed", last_action: "Lost Side Show" })
        .eq("id", loserSeat.id);
      await supabaseAdmin.from("tp_events").insert({
        round_id: round.id,
        table_id: table.id,
        seat_index: loserSeat.seat_index,
        user_id: loserSeat.user_id,
        actor_name: loserSeat.bot_name ?? "Player",
        event_type: "side_show_accept",
        amount: 0,
        payload: { loserSeat: loserSeat.seat_index },
      });

      const remaining = seats.filter((s) => s.status === "playing");
      if (remaining.length === 1) {
        await settleRound({
          supabaseAdmin,
          table,
          round,
          seats,
          winnerSeatIndex: remaining[0]!.seat_index,
          winnerHandLabel: "Won Side Show",
          revealCards: false,
          reason: "Side Show victory",
        });
        return { settled: true };
      }

      const nextTurn = nextActiveSeat(seats, fromSeat.seat_index);
      await supabaseAdmin
        .from("tp_rounds")
        .update({
          side_show_from_seat: null,
          side_show_to_seat: null,
          current_turn_seat: nextTurn,
          turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
        })
        .eq("id", round.id);
      return { ok: true };
    }

    // 3. TIMEOUT CHECK (auto-pack if turn deadline elapsed)
    if (data.action === "timeout_check") {
      if (!currentSeat || !round.turn_deadline_at) return { ok: true };
      if (Date.now() < new Date(round.turn_deadline_at).getTime()) return { ok: true };
      // Disconnect protection (migration 0041): a person whose browser has gone quiet (no heartbeat for 10 s) gets ONE +30 s grace per round,
      // then is packed. Nothing here ever bets for anybody. A person who is online but idle is packed at the deadline, as before.
      const timedUser = currentSeat.is_bot ? null : currentSeat.user_id;
      let offlinePack = false;
      if (timedUser && (await userIsOffline(timedUser, "teenpatti"))) {
        if (tpTimeoutDecision(true, await graceUsedFor(timedUser, "teenpatti", round.id)) === "grace") {
          await claim();
          if (await tryGrantGrace(timedUser, "teenpatti", round.id)) {
            await supabaseAdmin.from("tp_rounds").update({ turn_deadline_at: new Date(Date.now() + TP_GRACE_MS).toISOString() }).eq("id", round.id);
            return { ok: true, grace: true };
          }
        }
        offlinePack = true;
      }
      await claim();
      if (offlinePack && timedUser) await logDisconnects([{ user_id: timedUser, game: "teenpatti", ref: round.id, kind: "auto_pack" }]);

      currentSeat.status = "packed";
      await supabaseAdmin
        .from("tp_seats")
        .update({ status: "packed", last_action: "Timed Out" })
        .eq("id", currentSeat.id);
      await supabaseAdmin.from("tp_events").insert({
        round_id: round.id,
        table_id: table.id,
        seat_index: currentSeat.seat_index,
        user_id: currentSeat.user_id,
        actor_name: currentSeat.bot_name ?? "Player",
        event_type: "timeout_pack",
        amount: 0,
      });
      const remaining = seats.filter((s) => s.status === "playing");
      if (remaining.length === 1) {
        await settleRound({
          supabaseAdmin,
          table,
          round,
          seats,
          winnerSeatIndex: remaining[0]!.seat_index,
          winnerHandLabel: "Won by Timeout",
          revealCards: false,
          reason: "Opponent timed out",
        });
        return { settled: true };
      }
      const nextTurn = nextActiveSeat(seats, currentSeat.seat_index);
      await supabaseAdmin
        .from("tp_rounds")
        .update({
          current_turn_seat: nextTurn,
          side_show_from_seat: null,
          side_show_to_seat: null,
          turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
        })
        .eq("id", round.id);
      return { ok: true };
    }

    // 4. BOT TURN (server-driven AI decision when active turn belongs to a bot)
    if (data.action === "bot_turn") {
      // Handle bot responding to a pending side show
      if (round.side_show_to_seat !== null) {
        const targetSeat = seats.find((s) => s.seat_index === round.side_show_to_seat);
        if (targetSeat?.is_bot) {
          await claim();
          // Bot accepts 65% of side shows
          const roll = crypto.getRandomValues(new Uint8Array(1))[0]! % 100;
          const chosen = roll < 65 ? "side_show_accept" : "side_show_decline";
          // Recursive delegation via helper logic inline:
          if (chosen === "side_show_decline") {
            const nextTurn = nextActiveSeat(seats, round.side_show_from_seat!);
            await supabaseAdmin
              .from("tp_rounds")
              .update({
                side_show_from_seat: null,
                side_show_to_seat: null,
                current_turn_seat: nextTurn,
                turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
              })
              .eq("id", round.id);
            return { ok: true };
          } else {
            const fromSeat = seats.find((s) => s.seat_index === round.side_show_from_seat)!;
            const { data: twoHands } = await supabaseAdmin
              .from("tp_hands")
              .select("*")
              .eq("round_id", round.id)
              .in("seat_index", [fromSeat.seat_index, targetSeat.seat_index]);
            const fromHand = (twoHands ?? []).find((h: any) => h.seat_index === fromSeat.seat_index);
            const targetHand = (twoHands ?? []).find((h: any) => h.seat_index === targetSeat.seat_index);
            if (!fromHand || !targetHand) return { ok: true };
            const jokerRank = (round.joker_card as Card | null)?.rank ?? null;
            const fromEval = evaluateHandForMode(fromHand.cards as unknown as Card[], round.mode_id as GameModeId, jokerRank);
            const targetEval = evaluateHandForMode(targetHand.cards as unknown as Card[], round.mode_id as GameModeId, jokerRank);
            const loserSeat = fromEval.compareScore > targetEval.compareScore ? targetSeat : fromSeat;
            loserSeat.status = "packed";
            await supabaseAdmin
              .from("tp_seats")
              .update({ status: "packed", last_action: "Lost Side Show" })
              .eq("id", loserSeat.id);
            const remaining = seats.filter((s) => s.status === "playing");
            if (remaining.length === 1) {
              await settleRound({
                supabaseAdmin,
                table,
                round,
                seats,
                winnerSeatIndex: remaining[0]!.seat_index,
                winnerHandLabel: "Won Side Show",
                revealCards: false,
                reason: "Side Show victory",
              });
              return { settled: true };
            }
            const nextTurn = nextActiveSeat(seats, fromSeat.seat_index);
            await supabaseAdmin
              .from("tp_rounds")
              .update({
                side_show_from_seat: null,
                side_show_to_seat: null,
                current_turn_seat: nextTurn,
                turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
              })
              .eq("id", round.id);
            return { ok: true };
          }
        }
        return { ok: true };
      }

      if (!currentSeat || !currentSeat.is_bot) return { ok: true };
      await claim();
      const { data: botHand } = await supabaseAdmin
        .from("tp_hands")
        .select("*")
        .eq("round_id", round.id)
        .eq("seat_index", currentSeat.seat_index)
        .single();

      const activeSeats = seats.filter((s) => s.status === "playing");
      const roll = crypto.getRandomValues(new Uint8Array(1))[0]! % 100;
      const score = Number(botHand?.hand_score ?? 1_000_000);

      // Decide bot action based on hand strength & pot size
      if (!currentSeat.is_seen && roll < 45) {
        currentSeat.is_seen = true;
        await supabaseAdmin.from("tp_seats").update({ is_seen: true }).eq("id", currentSeat.id);
      }

      const { betAmount, nextBaseStake } = calculateRequiredBet({
        currentStake: round.current_stake,
        isSeen: currentSeat.is_seen,
        isRaise: score > 2_500_000 && roll > 72,
        chaalLimit: table.chaal_limit,
      });

      // Pack if weak hand and pot grew large, or insufficient chips
      if (currentSeat.bot_chips < betAmount || (currentSeat.is_seen && score < 1_800_000 && round.pot > table.boot_amount * 10 && roll < 40)) {
        currentSeat.status = "packed";
        await supabaseAdmin
          .from("tp_seats")
          .update({ status: "packed", last_action: "Pack" })
          .eq("id", currentSeat.id);
        await supabaseAdmin.from("tp_events").insert({
          round_id: round.id,
          table_id: table.id,
          seat_index: currentSeat.seat_index,
          actor_name: currentSeat.bot_name ?? "Bot",
          event_type: "pack",
          amount: 0,
        });
        const remaining = seats.filter((s) => s.status === "playing");
        if (remaining.length === 1) {
          await settleRound({
            supabaseAdmin,
            table,
            round,
            seats,
            winnerSeatIndex: remaining[0]!.seat_index,
            winnerHandLabel: "Won by Fold",
            revealCards: false,
            reason: "Opponents packed",
          });
          return { settled: true };
        }
        const nextTurn = nextActiveSeat(seats, currentSeat.seat_index);
        await supabaseAdmin
          .from("tp_rounds")
          .update({
            current_turn_seat: nextTurn,
            turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
          })
          .eq("id", round.id);
        return { ok: true };
      }

      // If 2 players remain and pot is substantial, bot triggers Show
      if (activeSeats.length === 2 && round.pot >= table.boot_amount * 8 && roll < 38) {
        const showBet = calculateRequiredBet({
          currentStake: round.current_stake,
          isSeen: currentSeat.is_seen,
          isRaise: false,
          chaalLimit: table.chaal_limit,
        }).betAmount;
        await debitSeatChips(supabaseAdmin, currentSeat, showBet, table.name, round.id, `Show ${showBet}`);
        round.pot += showBet;
        await supabaseAdmin.from("tp_rounds").update({ pot: round.pot }).eq("id", round.id);
        await supabaseAdmin.from("tp_events").insert({
          round_id: round.id,
          table_id: table.id,
          seat_index: currentSeat.seat_index,
          actor_name: currentSeat.bot_name ?? "Bot",
          event_type: "show",
          amount: showBet,
        });
        await resolveShowdown(supabaseAdmin, table, round, seats, "Showdown");
        return { settled: true };
      }

      // Normal Blind / Chaal bet
      const label = currentSeat.is_seen ? `Chaal ${betAmount}` : `Blind ${betAmount}`;
      await debitSeatChips(supabaseAdmin, currentSeat, betAmount, table.name, round.id, label);
      const newPot = round.pot + betAmount;
      round.pot = newPot;
      await supabaseAdmin.from("tp_events").insert({
        round_id: round.id,
        table_id: table.id,
        seat_index: currentSeat.seat_index,
        actor_name: currentSeat.bot_name ?? "Bot",
        event_type: currentSeat.is_seen ? "chaal" : "blind",
        amount: betAmount,
      });

      if (newPot >= table.pot_limit) {
        await supabaseAdmin.from("tp_rounds").update({ pot: newPot }).eq("id", round.id);
        await resolveShowdown(supabaseAdmin, table, round, seats, "Pot limit reached");
        return { settled: true };
      }

      const nextTurn = nextActiveSeat(seats, currentSeat.seat_index);
      await supabaseAdmin
        .from("tp_rounds")
        .update({
          pot: newPot,
          current_stake: nextBaseStake,
          current_turn_seat: nextTurn,
          turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
        })
        .eq("id", round.id);
      return { ok: true };
    }

    // 5. HUMAN TURN ACTIONS — strictly enforce turn ownership
    if (!mySeat || !currentSeat || mySeat.seat_index !== currentSeat.seat_index) {
      throw new Error("It is not your turn");
    }
    if (round.side_show_to_seat !== null) {
      throw new Error("Waiting for Side Show response");
    }
    await claim();

    if (data.action === "pack") {
      mySeat.status = "packed";
      await supabaseAdmin.from("tp_seats").update({ status: "packed", last_action: "Pack" }).eq("id", mySeat.id);
      await supabaseAdmin.from("tp_events").insert({
        round_id: round.id,
        table_id: table.id,
        seat_index: mySeat.seat_index,
        user_id: context.userId,
        actor_name: "Player",
        event_type: "pack",
        amount: 0,
      });
      const remaining = seats.filter((s) => s.status === "playing");
      if (remaining.length === 1) {
        await settleRound({
          supabaseAdmin,
          table,
          round,
          seats,
          winnerSeatIndex: remaining[0]!.seat_index,
          winnerHandLabel: "Won by Fold",
          revealCards: false,
          reason: "Opponent packed",
        });
        return { settled: true };
      }
      const nextTurn = nextActiveSeat(seats, mySeat.seat_index);
      await supabaseAdmin
        .from("tp_rounds")
        .update({
          current_turn_seat: nextTurn,
          turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
        })
        .eq("id", round.id);
      return { ok: true };
    }

    if (data.action === "side_show_request") {
      const activeSeats = seats.filter((s) => s.status === "playing");
      if (activeSeats.length < 3) throw new Error("Side Show requires at least 3 active players; use Show instead");
      if (!mySeat.is_seen) throw new Error("You must see your cards before requesting a Side Show");
      const target = prevActiveSeat(seats, mySeat.seat_index);
      if (!target || !target.is_seen) throw new Error("Previous player must also be Seen to request a Side Show");

      const { betAmount } = calculateRequiredBet({
        currentStake: round.current_stake,
        isSeen: true,
        isRaise: false,
        chaalLimit: table.chaal_limit,
      });
      const debited = await debitSeatChips(supabaseAdmin, mySeat, betAmount, table.name, round.id, `Side Show ${betAmount}`, betRef(mySeat));
      if (!debited.ok) throw new Error("Insufficient chips for Side Show");

      await supabaseAdmin
        .from("tp_rounds")
        .update({
          pot: round.pot + betAmount,
          side_show_from_seat: mySeat.seat_index,
          side_show_to_seat: target.seat_index,
          turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
        })
        .eq("id", round.id);
      await supabaseAdmin.from("tp_events").insert({
        round_id: round.id,
        table_id: table.id,
        seat_index: mySeat.seat_index,
        user_id: context.userId,
        actor_name: debited.actorName,
        event_type: "side_show_request",
        amount: betAmount,
        payload: { targetSeat: target.seat_index },
      });
      return { ok: true };
    }

    if (data.action === "show") {
      const activeSeats = seats.filter((s) => s.status === "playing");
      if (activeSeats.length !== 2) throw new Error("Show is only available when 2 players remain");
      const { betAmount } = calculateRequiredBet({
        currentStake: round.current_stake,
        isSeen: mySeat.is_seen,
        isRaise: false,
        chaalLimit: table.chaal_limit,
      });
      const debited = await debitSeatChips(supabaseAdmin, mySeat, betAmount, table.name, round.id, `Show ${betAmount}`, betRef(mySeat));
      if (!debited.ok) throw new Error("Insufficient chips for Show");
      round.pot += betAmount;
      await supabaseAdmin.from("tp_rounds").update({ pot: round.pot }).eq("id", round.id);
      await supabaseAdmin.from("tp_events").insert({
        round_id: round.id,
        table_id: table.id,
        seat_index: mySeat.seat_index,
        user_id: context.userId,
        actor_name: debited.actorName,
        event_type: "show",
        amount: betAmount,
      });
      await resolveShowdown(supabaseAdmin, table, round, seats, "Showdown");
      return { settled: true };
    }

    // BLIND / CHAAL / RAISE
    const isRaise = data.action === "raise";
    if (data.action === "blind" && mySeat.is_seen) throw new Error("Seen players must play Chaal");
    if (data.action === "chaal" && !mySeat.is_seen) throw new Error("Blind players must play Blind or See cards first");

    const { betAmount, nextBaseStake } = calculateRequiredBet({
      currentStake: round.current_stake,
      isSeen: mySeat.is_seen,
      isRaise,
      chaalLimit: table.chaal_limit,
    });
    const actionLabel = isRaise
      ? `Raise ${betAmount}`
      : mySeat.is_seen
        ? `Chaal ${betAmount}`
        : `Blind ${betAmount}`;
    const debited = await debitSeatChips(supabaseAdmin, mySeat, betAmount, table.name, round.id, actionLabel, betRef(mySeat));
    if (!debited.ok) throw new Error("Insufficient chips for this bet");

    const newPot = round.pot + betAmount;
    round.pot = newPot;
    await supabaseAdmin.from("tp_events").insert({
      round_id: round.id,
      table_id: table.id,
      seat_index: mySeat.seat_index,
      user_id: context.userId,
      actor_name: debited.actorName,
      event_type: mySeat.is_seen ? "chaal" : "blind",
      amount: betAmount,
      payload: { isRaise },
    });

    if (newPot >= table.pot_limit) {
      await supabaseAdmin.from("tp_rounds").update({ pot: newPot }).eq("id", round.id);
      await resolveShowdown(supabaseAdmin, table, round, seats, "Pot limit reached");
      return { settled: true };
    }

    const nextTurn = nextActiveSeat(seats, mySeat.seat_index);
    await supabaseAdmin
      .from("tp_rounds")
      .update({
        pot: newPot,
        current_stake: nextBaseStake,
        current_turn_seat: nextTurn,
        turn_deadline_at: new Date(Date.now() + table.turn_seconds * 1000).toISOString(),
      })
      .eq("id", round.id);
    return { ok: true };
}