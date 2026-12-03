import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { betInputSchema } from "./roulette-validation";
import { ROULETTE_OPEN } from "./flag";

// The Roulette tables and functions (migration 0026) are newer than the generated database types, so the client is used untyped here.
const loose = (c: unknown) => c as SupabaseClient<any>;
const need = () => { if (!ROULETTE_OPEN) throw new Error("Roulette is not open yet."); };

/** Public information: table settings and the latest completed rounds (their seeds are public once a round is done, for verification). */
export const getRoulettePublic = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  need();
  const sb = loose(context.supabase);
  const [config, rounds] = await Promise.all([
    sb.from("rl_config").select("*").eq("id", 1).single(),
    sb.from("rl_rounds").select("*").eq("status", "completed").order("created_at", { ascending: false }).limit(100),
  ]);
  if (config.error || rounds.error) throw new Error("Roulette information could not be loaded. Please try again.");
  return { config: config.data, rounds: (rounds.data ?? []) as any[] };
});

/** The player's own state. Sets the player up on first use (their balance is the ONE wallet, wallets.coins) and settles any finished spin. */
export const getRouletteState = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  need();
  const sb = loose(context.supabase);
  const ensured = await sb.rpc("rl_ensure_player");
  if (ensured.error) throw new Error(ensured.error.message);
  const settle = await sb.rpc("rl_settle_due");
  if (settle.error) throw new Error(settle.error.message);
  const [wallet, stats, limits, settlements, tx, coins] = await Promise.all([
    sb.from("rl_wallets").select("*").eq("user_id", context.userId).single(),
    sb.from("rl_stats").select("*").eq("user_id", context.userId).maybeSingle(),
    sb.from("rl_limits").select("*").eq("user_id", context.userId).single(),
    sb.from("rl_settlements").select("*, rl_rounds(round_number,winning_number,winning_color)").eq("user_id", context.userId).order("created_at", { ascending: false }).limit(50),
    sb.from("rl_transactions").select("*").eq("user_id", context.userId).order("created_at", { ascending: false }).limit(50),
    sb.from("wallets").select("coins").eq("user_id", context.userId).single(),
  ]);
  for (const r of [wallet, stats, limits, settlements, tx, coins]) if (r.error) throw new Error("Your account information could not be loaded. Please try again.");
  return { wallet: { ...wallet.data, available_coins: Number(coins.data?.coins ?? 0), reserved_coins: 0 }, statistics: stats.data, responsiblePlay: limits.data, settlements: (settlements.data ?? []) as any[], transactions: (tx.data ?? []) as any[] };
});

export const openBettingSession = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  need();
  const { data, error } = await loose(context.supabase).rpc("rl_open_session");
  if (error) throw new Error(error.message);
  return z.object({ id: z.string(), closesAt: z.string(), serverTime: z.string(), seedHash: z.string() }).parse(data);
});

export const placeAndSpinRound = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ sessionId: z.string().uuid(), bets: z.array(betInputSchema).min(1).max(40), clientSeed: z.string().trim().min(1).max(64), idempotencyKey: z.string().min(8).max(100) }).parse(input))
  .handler(async ({ data, context }) => {
    need();
    const result = await loose(context.supabase).rpc("rl_lock_spin", { p_session: data.sessionId, p_bets: data.bets, p_client: data.clientSeed, p_key: data.idempotencyKey });
    if (result.error) throw new Error(result.error.message);
    return z.object({
      round: z.object({ id: z.string(), round_number: z.number(), server_seed_hash: z.string(), spin_ends_at: z.string(), winning_number: z.number(), status: z.string() }),
      winningNumber: z.number().int().min(0).max(36), winningColor: z.enum(["green", "red", "black"]),
      totalStake: z.number(), totalPayout: z.number(), netResult: z.number(), newBalance: z.number(),
    }).parse(result.data);
  });

export const settlePlayerRounds = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  need();
  const { error } = await loose(context.supabase).rpc("rl_settle_due");
  if (error) throw new Error(error.message);
  return { ok: true };
});
