import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { aiConfigFromRow, DEFAULT_AI_CONFIG, type AiConfig } from '@/game/ai-config';
import { setCachedAiConfig } from '@/features/ai-config.server';
import { adminDb, requireAdmin, writeAudit } from './guard.server';
import { aggregateComputers, type AiLedgerRow, type ComputerRow } from './rummy-computers';

/** The computer-opponent settings (migration 0045). `ready` is false until the migration is applied. */
export const adminAiConfigGet = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<{ ready: boolean; config: AiConfig }> => {
  await requireAdmin(context);
  const a = await adminDb();
  const r = await a.from('rummy_ai_config').select('*').eq('id', 1).maybeSingle();
  if (r.error || !r.data) return { ready: false, config: DEFAULT_AI_CONFIG };
  return { ready: true, config: aiConfigFromRow(r.data) };
});

const cfgSchema = z.object({
  enabled: z.boolean(), maxAi: z.number().int().min(0).max(5), minHumans: z.number().int().min(1).max(5),
  difficulty: z.enum(['mixed', 'beginner', 'intermediate', 'advanced']), strategy: z.enum(['mixed', 'conservative', 'balanced', 'aggressive']),
  reactionMinMs: z.number().int().min(500).max(20000), reactionMaxMs: z.number().int().min(500).max(30000), waitSeconds: z.number().int().min(5).max(120),
}).refine((c) => c.reactionMinMs <= c.reactionMaxMs, { message: 'The shortest reaction time cannot be longer than the longest.' });

/** Saves the settings. Matches that are already running keep the settings they started with. Audited. */
export const adminAiConfigSet = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => cfgSchema.parse(v)).handler(async ({ context, data }): Promise<AiConfig> => {
  await requireAdmin(context);
  const a = await adminDb();
  const before = await a.from('rummy_ai_config').select('*').eq('id', 1).maybeSingle();
  const r = await a.from('rummy_ai_config').update({
    enabled: data.enabled, max_ai: data.maxAi, min_humans: data.minHumans, difficulty: data.difficulty, strategy: data.strategy,
    reaction_min_ms: data.reactionMinMs, reaction_max_ms: data.reactionMaxMs, wait_seconds: data.waitSeconds, updated_at: new Date().toISOString(), updated_by: context.userId,
  }).eq('id', 1).select('*').maybeSingle();
  if (r.error || !r.data) throw new Error(r.error?.message ?? 'Settings need migration 0045 (not applied yet).');
  setCachedAiConfig(null);
  await writeAudit(a, context.userId, 'rummy_ai_config', { before: before.data ?? null, after: r.data });
  return aiConfigFromRow(r.data);
});

/** Admin > Wallet: one row per computer player (from the AI ledger, migration 0045). Empty until the migration is applied or a computer has played. */
export const adminRummyComputers = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<ComputerRow[]> => {
  await requireAdmin(context);
  const a = await adminDb();
  const r = await a.from('rummy_ai_settlements').select('ai_name,result,amount').order('created_at', { ascending: false }).limit(20000);
  if (r.error) return [];
  return aggregateComputers((r.data ?? []) as AiLedgerRow[]);
});

export type RummyDashboard = {
  totals: { humanPlayers: number; games: number; humanWins: number; humanLosses: number; humanCredits: number; humanDebits: number; reserveNet: number; fees: number };
  ai: { opponents: number; wins: number; losses: number; won: number; lost: number };
  reports: Record<'day' | 'week' | 'month', { period: string; games: number; humanCredits: number; humanDebits: number; reserveNet: number; fees: number; aiWon: number; aiLost: number }[]>;
  matches: { at: string; gameId: string; txId: string; reserveNet: number; fee: number; humans: { userId: string; name: string; txId: string; result: 'WIN' | 'LOSS'; amount: number }[]; ai: { name: string; seat: number; txId: string; result: 'WIN' | 'LOSS'; amount: number }[] }[];
};
/** Admin > Wallet: totals, daily / weekly / monthly reports and the match-by-match history (migration 0045). null until the migration is applied. */
export const adminRummyDashboard = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<RummyDashboard | null> => {
  await requireAdmin(context);
  const a = await adminDb();
  const r = await a.rpc('rummy_dashboard', { p_matches: 50 });
  if (r.error) return null;
  return r.data as RummyDashboard;
});
