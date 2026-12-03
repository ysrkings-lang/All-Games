import {enforceRateLimit} from "@/server/rate-limit";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureTpPlayer, walletCoins } from "./player.server";
import { TEEN_PATTI_OPEN } from "./flag";
import { TIER_NAMES, canSit } from "./tiers";
import { DAILY_REWARD } from "@/game/coin-policy";
import { DAILY_REWARD_ENABLED, requireDailyRewardEnabled } from "@/game/social-policy";
import { refillState } from "@/features/wallet-refill.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";


export const getLobbyData = createServerFn({ method: "GET" }).handler(async () => {
  // The lobby only reads public table data; the server client is used so it does not depend on the browser key settings.
  const supabase = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
  // Old tables that have become empty are closed (migration 0033; a missing function is ignored).
  try { await supabase.rpc("tp_close_empty_legacy_tables"); } catch { /* not applied yet */ }
  const [modesRes, tablesRes, seatsRes, announcementsRes] = await Promise.all([
    supabase.from("tp_modes").select("*").eq("enabled", true).order("sort_order", { ascending: true }),
    supabase
      .from("tp_tables")
      .select("*")
      .eq("is_private", false)
      .in("name", TIER_NAMES) // the lobby shows only the six tiers
      .neq("status", "closed")
      .order("min_entry_chips", { ascending: true }),
    supabase.from("tp_seats").select("table_id, seat_index, is_bot, status"),
    supabase.from("tp_announcements").select("*").eq("active", true).order("created_at", { ascending: false }).limit(6),
  ]);

  const seatCounts: Record<string, number> = {};
  // Only real people are counted; computer players are not "online players".
  for (const s of seatsRes.data ?? []) {
    if (s.is_bot) continue;
    seatCounts[s.table_id] = (seatCounts[s.table_id] ?? 0) + 1;
  }

  const tables = (tablesRes.data ?? []).map((t) => ({
    ...t,
    playerCount: seatCounts[t.id] ?? 0,
  }));

  return {
    modes: modesRes.data ?? [],
    tables,
    announcements: announcementsRes.data ?? [],
    totalOnlinePlayers: (seatsRes.data ?? []).filter((x: { is_bot: boolean }) => !x.is_bot).length,
  };
});

export const getMyAccountData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const supabase = context.supabase as unknown as SupabaseClient<any>;
    if (!TEEN_PATTI_OPEN) throw new Error("Teen Patti is not open yet.");
    const admin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    await ensureTpPlayer(admin, userId);
    const [profileRes, adminRes, historyRes, txRes, ticketsRes] = await Promise.all([
      supabase.from("tp_players").select("*").eq("id", userId).maybeSingle(),
      supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      supabase.from("tp_history").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(40),
      supabase.from("tp_wallet_transactions").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50),
      supabase.from("tp_support").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(10),
    ]);

    // The balance shown is the ONE wallet (migration 0032), not the legacy tp_players.chips column.
    const myCoins = (await walletCoins(admin, [userId])).get(userId) ?? 0;
    const profile = profileRes.data ? { ...profileRes.data, chips: myCoins } : profileRes.data;
    // The daily reward is the ONE shared reward of all four games (20 coins a day, once per UTC day), whichever game it was claimed in.
    const refill = await refillState(admin, userId);
    const meta = ((await admin.auth.admin.getUserById(userId)).data?.user?.user_metadata ?? {}) as { tp_setup?: boolean };
    return {
      profile,
      needsSetup: !meta.tp_setup,
      isAdmin: Boolean(adminRes.data),
      history: historyRes.data ?? [],
      transactions: txRes.data ?? [],
      supportRequests: ticketsRes.data ?? [],
      dailyReward: {
        enabled: DAILY_REWARD_ENABLED,
        canClaim: refill.canClaimDaily,
        nextClaimAt: refill.nextClaimAt,
        currentDayIndex: 0,
        nextAmount: refill.dailyReward,
        schedule: [refill.dailyReward],
      },
    };
  });

export const claimDailyReward = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    enforceRateLimit('tp-daily',context.userId,5,60_000);
    const { userId } = context;
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    requireDailyRewardEnabled();
    // One database call (migration 0029): the player row is locked, the 24 hour rule is checked, the reward is paid and the streak moves.
    const claimed = await supabaseAdmin.rpc("tp_claim_daily_reward", { uid: userId, rewards: [DAILY_REWARD] });
    if (claimed.error) throw new Error(claimed.error.message);
    const { reward, newBalance, newStreak } = claimed.data as { reward: number; newBalance: number; newStreak: number };
    return { reward, newBalance, newStreak };
  });

const createTableSchema = z.object({
  name: z.string().trim().min(3, "Table name must be at least 3 characters").max(40),
  modeId: z.enum(["classic", "joker", "muflis", "ak47", "999", "6patti", "private"]),
  bootAmount: z.number().int().min(10).max(50000),
  maxPlayers: z.number().int().min(2).max(6).default(6),
  isPrivate: z.boolean().default(false),
  subMode: z.enum(["classic", "joker", "muflis", "ak47", "999", "6patti"]).optional(),
});

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]!).join("");
}

export const createGameTable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => createTableSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const { data: profile } = await supabaseAdmin.from("tp_players").select("chips, status").eq("id", userId).single();
    if (!profile || profile.status !== "active") throw new Error("Account cannot create tables");

    const effectiveMode = data.modeId === "private" ? (data.subMode ?? "classic") : data.modeId;
    const isPrivate = data.isPrivate || data.modeId === "private";
    const minEntry = data.bootAmount * 10; // the same rule as the tiers: entry = 10 x boot, you sit when your balance covers it
    const myCoins = (await walletCoins(supabaseAdmin, [userId])).get(userId) ?? 0;
    if (!canSit(myCoins, minEntry)) {
      throw new Error(`You need at least ${minEntry} coins for this boot stake`);
    }

    const roomCode = isPrivate ? generateRoomCode() : null;
    const { data: table, error } = await supabaseAdmin
      .from("tp_tables")
      .insert({
        name: data.name,
        mode_id: effectiveMode,
        is_private: isPrivate,
        room_code: roomCode,
        boot_amount: data.bootAmount,
        min_entry_chips: minEntry,
        max_players: data.maxPlayers,
        chaal_limit: data.bootAmount * 32,
        pot_limit: data.bootAmount * 256,
        turn_seconds: effectiveMode === "6patti" ? 30 : 25,
        created_by: userId,
        status: "waiting",
      })
      .select("*")
      .single();

    if (error || !table) throw new Error(error?.message ?? "Failed to create table");
    return table;
  });

export const findTableByCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ roomCode: z.string().trim().min(4).max(12) }).parse(data))
  .handler(async ({ data }) => {
    const supabaseAdmin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const code = data.roomCode.toUpperCase();
    const { data: table, error } = await supabaseAdmin
      .from("tp_tables")
      .select("id, name, mode_id, boot_amount, room_code")
      .eq("room_code", code)
      .neq("status", "closed")
      .maybeSingle();

    if (error || !table) throw new Error("No active private table found with that room code");
    return table;
  });

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(32),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,24}$/, "Username must be 3-24 letters, numbers, or underscores"),
  avatarId: z.string().trim().min(2).max(32),
  soundEnabled: z.boolean(),
});

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => updateProfileSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const supabase = (await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as SupabaseClient<any>;
    const { data: updated, error } = await supabase
      .from("tp_players")
      .update({
        display_name: data.displayName,
        username: data.username,
        avatar_id: data.avatarId,
        sound_enabled: data.soundEnabled,
      })
      .eq("id", userId)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") throw new Error("That username is already taken");
      throw new Error(error.message);
    }
    // Remember that this player has finished the one-time Teen Patti setup.
    await supabase.auth.admin.updateUserById(userId, { user_metadata: { tp_setup: true } });
    return updated;
  });

export const submitSupportTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z.object({ subject: z.string().trim().min(4).max(100), message: z.string().trim().min(10).max(1000) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const supabase = context.supabase as unknown as SupabaseClient<any>;
    const { data: ticket, error } = await supabase
      .from("tp_support")
      .insert({ user_id: userId, subject: data.subject, message: data.message })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return ticket;
  });