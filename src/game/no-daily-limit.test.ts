import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TABLE_LEVELS } from './coin-policy';

// Migration 0043 removes the daily playtime limit from the Rummy table join (the player's own voluntary break stays). Read as text.
const raw = readFileSync('drizzle/migrations/0043_remove_daily_playtime_limit.sql', 'utf8').replace(/\r/g, '');
const code = raw.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
const old = readFileSync('drizzle/migrations/0040_more_table_levels.sql', 'utf8').replace(/\r/g, '').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
const fnBody = (sql: string) => sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.join_social_table'));

describe('migration 0043: no daily playtime limit for Rummy', () => {
  it('has no daily playtime check and no playtime sum any more', () => {
    expect(code).not.toMatch(/Daily playtime/i);
    expect(code).not.toMatch(/daily_minutes/);
    expect(code).not.toMatch(/player_session_history/);
    expect(code).not.toMatch(/\bplayed\b/);
  });
  it('the version it replaces (0040) did have the check', () => {
    expect(old).toContain('Daily playtime limit reached');
    expect(old).toContain('player_session_history');
  });
  it('keeps the player\'s own voluntary break, the suspension check and the coin checks', () => {
    expect(code).toContain("IF lim.break_until>now() THEN RAISE EXCEPTION 'Your voluntary break is active.'");
    expect(code).toContain("player_restrictions WHERE user_id=uid AND suspended");
    expect(code).toContain("RAISE EXCEPTION 'Need % coins', coins");
    expect(code).toContain("RAISE EXCEPTION 'Room is full'");
    expect(code).toContain("RAISE EXCEPTION 'Game already started'");
  });
  it('lists exactly the same table levels as the code (TABLE_LEVELS)', () => {
    const levels = (/(?<![a-z_])coins NOT IN \(([^)]*)\)/.exec(code)?.[1] ?? '').split(',').map((x) => Number(x.trim()));
    expect(levels).toEqual([...TABLE_LEVELS]);
  });
  it('is the 0040 function with only the playtime lines taken out (nothing else changed)', () => {
    const strip = (s: string) => s.split('\n').filter((l) => !/played|Daily playtime/.test(l)).map((l) => l.replace(/ lim public\.player_session_limits;.*$/, '')).join('\n');
    const normal = (s: string) => fnBody(s).split('\n').filter((l) => !/played|Daily playtime/.test(l) && !l.startsWith('DECLARE')).join('\n');
    expect(normal(code)).toBe(normal(old));
    expect(strip(code)).toContain('CREATE OR REPLACE FUNCTION public.join_social_table');
  });
  it('changes no table, wallet or data', () => {
    expect(code).not.toMatch(/\b(DELETE FROM|TRUNCATE|DROP TABLE|ALTER TABLE)\b/);
    expect(code).not.toMatch(/UPDATE public\.wallets/);
  });
});
