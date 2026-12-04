import type { AiLevel, AiStyle } from './ai';
/**
 * Admin settings for the computer opponents (table rummy_ai_config, migration 0045).
 * They are read ONCE when a match starts and copied into the match (Table.ai), so changing them never touches a game that is already running.
 */
export interface AiConfig {
  enabled: boolean;                     // false: no computer players join any new match
  maxAi: number;                        // most computer seats at one table (0-5)
  minHumans: number;                    // people needed before computers may fill seats
  difficulty: AiLevel | 'mixed';
  strategy: AiStyle | 'mixed';
  reactionMinMs: number; reactionMaxMs: number;
  waitSeconds: number;                  // how long an online table waits for people before computers fill it
}
export const DEFAULT_AI_CONFIG: AiConfig = { enabled: true, maxAi: 5, minHumans: 1, difficulty: 'mixed', strategy: 'mixed', reactionMinMs: 2500, reactionMaxMs: 8000, waitSeconds: 20 };
/** What a running match remembers (a copy, so later changes of the settings do not reach it). */
export interface AiRuntime { level: AiLevel | 'mixed'; style: AiStyle | 'mixed'; thinkMin: number; thinkMax: number }
export const aiRuntime = (c: AiConfig): AiRuntime => ({ level: c.difficulty, style: c.strategy, thinkMin: c.reactionMinMs, thinkMax: Math.max(c.reactionMinMs, c.reactionMaxMs) });

const int = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
/** A row of rummy_ai_config (snake_case) to a safe AiConfig; anything missing or out of range falls back to the default. */
export function aiConfigFromRow(row: Record<string, unknown> | null | undefined): AiConfig {
  const d = DEFAULT_AI_CONFIG; if (!row) return d;
  const levels = ['mixed', 'beginner', 'intermediate', 'advanced']; const styles = ['mixed', 'conservative', 'balanced', 'aggressive'];
  const min = int(row['reaction_min_ms'], 500, 20000, d.reactionMinMs);
  return {
    enabled: row['enabled'] === undefined ? d.enabled : row['enabled'] === true,
    maxAi: int(row['max_ai'], 0, 5, d.maxAi), minHumans: int(row['min_humans'], 1, 5, d.minHumans),
    difficulty: (levels.includes(String(row['difficulty'])) ? row['difficulty'] : d.difficulty) as AiConfig['difficulty'],
    strategy: (styles.includes(String(row['strategy'])) ? row['strategy'] : d.strategy) as AiConfig['strategy'],
    reactionMinMs: min, reactionMaxMs: Math.max(min, int(row['reaction_max_ms'], 500, 30000, d.reactionMaxMs)), waitSeconds: int(row['wait_seconds'], 5, 120, d.waitSeconds),
  };
}
/** How many computer seats may be added to a start with `humans` people and `capacity` seats: 0 when computers are off or too few people are there. */
export function aiSeatsAllowed(c: AiConfig, humans: number, capacity: number): number {
  if (!c.enabled || humans < c.minHumans) return 0;
  return Math.max(0, Math.min(c.maxAi, capacity - humans));
}
