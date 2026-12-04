// Server only. The admin settings of the computer opponents (migration 0045); defaults when the migration is not applied yet.
// Read at most once every 10 seconds per server (rooms are polled often); a saved change is also pushed in through setCachedAiConfig.
import type { SupabaseClient } from '@supabase/supabase-js';
import { aiConfigFromRow, DEFAULT_AI_CONFIG, type AiConfig } from '@/game/ai-config';
let cache: { at: number; cfg: AiConfig } | null = null;
export const setCachedAiConfig = (cfg: AiConfig | null) => { cache = cfg ? { at: Date.now(), cfg } : null; };
export async function loadAiConfig(admin: SupabaseClient): Promise<AiConfig> {
  if (cache && Date.now() - cache.at < 10_000) return cache.cfg;
  let cfg = DEFAULT_AI_CONFIG;
  try {
    const r = await admin.from('rummy_ai_config').select('*').eq('id', 1).maybeSingle();
    if (!r.error && r.data) cfg = aiConfigFromRow(r.data as Record<string, unknown>);
  } catch { /* defaults */ }
  cache = { at: Date.now(), cfg };
  return cfg;
}
