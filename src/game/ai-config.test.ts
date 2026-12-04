import { describe, expect, it } from 'vitest';
import { aiConfigFromRow, aiRuntime, aiSeatsAllowed, DEFAULT_AI_CONFIG } from './ai-config';
import { profileForSeat } from './ai';
import { botThinkMs, deal } from './table';
import { planStart } from './friends-room';

describe('computer opponent settings (admin)', () => {
  it('a missing or broken row gives the safe defaults; values are clamped', () => {
    expect(aiConfigFromRow(null)).toEqual(DEFAULT_AI_CONFIG);
    const c = aiConfigFromRow({ enabled: true, max_ai: 99, min_humans: 0, difficulty: 'nope', strategy: 'aggressive', reaction_min_ms: 9000, reaction_max_ms: 1000, wait_seconds: 1 });
    expect(c).toMatchObject({ maxAi: 5, minHumans: 1, difficulty: 'mixed', strategy: 'aggressive', waitSeconds: 5 });
    expect(c.reactionMaxMs).toBeGreaterThanOrEqual(c.reactionMinMs);
  });
  it('how many computers may join: off = 0, too few people = 0, limited by the seats and by the admin maximum', () => {
    const on = { ...DEFAULT_AI_CONFIG, maxAi: 2, minHumans: 2 };
    expect(aiSeatsAllowed({ ...on, enabled: false }, 3, 6)).toBe(0);
    expect(aiSeatsAllowed(on, 1, 6)).toBe(0);
    expect(aiSeatsAllowed(on, 2, 6)).toBe(2);
    expect(aiSeatsAllowed(on, 5, 6)).toBe(1);
    expect(aiSeatsAllowed(on, 6, 6)).toBe(0);
  });
  it('a friends room starts with at most the allowed number of computers', () => {
    const plan = planStart(['A'], 6, true, () => 0.3, 2);
    expect(plan.bots.filter(Boolean).length).toBe(2); expect(plan.names.length).toBe(3);
  });
  it('a fixed difficulty and style apply to every seat; mixed keeps each seat different', () => {
    expect(profileForSeat(3, { level: 'advanced', style: 'aggressive' })).toEqual({ level: 'advanced', style: 'aggressive' });
    expect(profileForSeat(1, { level: 'mixed', style: 'mixed' })).toEqual(profileForSeat(1));
    expect(new Set([0, 1, 2].map((s) => profileForSeat(s).level)).size).toBe(3);
  });
  it('the reaction time stays inside the admin range, and a game keeps the range it started with', () => {
    const t = deal(['A', 'B']); t.ai = aiRuntime({ ...DEFAULT_AI_CONFIG, reactionMinMs: 1000, reactionMaxMs: 1500 });
    for (let i = 0; i < 200; i++) { const ms = botThinkMs({ ...t, lastActionId: i, turn: i % 4 }); expect(ms).toBeGreaterThanOrEqual(1000); expect(ms).toBeLessThanOrEqual(1500); }
    const copy = JSON.parse(JSON.stringify(t)); t.ai = aiRuntime({ ...DEFAULT_AI_CONFIG, reactionMinMs: 9000, reactionMaxMs: 9500 });
    expect(botThinkMs({ ...copy, lastActionId: 5 })).toBeLessThanOrEqual(1500);      // the running game (the copy) is not changed by a later setting
  });
});
