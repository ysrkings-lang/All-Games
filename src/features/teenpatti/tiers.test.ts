import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGACY_TABLE_NAMES, TIER_NAMES, TP_TIERS, canSit, tierNumbers } from './tiers';

const EXPECTED = [
  ['Beginner', 100, 10, 320, 2_560],
  ['Regular', 500, 50, 1_600, 12_800],
  ['Silver', 1_000, 100, 3_200, 25_600],
  ['Gold', 2_500, 250, 8_000, 64_000],
  ['Diamond', 5_000, 500, 16_000, 128_000],
  ['VIP', 10_000, 1_000, 32_000, 256_000],
] as const;

describe('Teen Patti tiers (option B)', () => {
  it('are exactly the six, in order', () => expect(TIER_NAMES).toEqual(['Beginner', 'Regular', 'Silver', 'Gold', 'Diamond', 'VIP']));
  for (const [name, entry, boot, chaal, pot] of EXPECTED) {
    describe(name, () => {
      it('numbers: boot = entry / 10, chaal limit 32 x boot, pot limit 256 x boot', () => {
        expect(TP_TIERS.find((t) => t.name === name)?.entry).toBe(entry);
        expect(tierNumbers(entry)).toEqual({ entry, boot, chaalLimit: chaal, potLimit: pot });
      });
      it(`sit rule: ${entry} coins sit, ${entry - 1} do not, more sit`, () => {
        expect(canSit(entry, entry)).toBe(true);
        expect(canSit(entry - 1, entry)).toBe(false);
        expect(canSit(entry * 3, entry)).toBe(true);
        expect(canSit(0, entry)).toBe(false);
      });
    });
  }
  it('a new player with the 100-coin welcome can sit at Beginner only', () => {
    const sits = TP_TIERS.filter((t) => canSit(100, t.entry)).map((t) => t.name);
    expect(sits).toEqual(['Beginner']);
  });
  it('bad input never sits', () => {
    expect(canSit(Number.NaN, 100)).toBe(false); expect(canSit(100, 0)).toBe(false); expect(canSit(-5, 100)).toBe(false);
  });
});

describe('migration 0033 (not applied; read as text)', () => {
  const sql = readFileSync('drizzle/migrations/0033_teenpatti_tiers.sql', 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  it('lists the same six tiers and entries as the code', () => {
    for (const t of TP_TIERS) expect(sql).toContain(`('${t.name}', ${t.entry})`);
    expect(sql).toContain('boot_amount = t.entry / 10, min_entry_chips = t.entry, chaal_limit = (t.entry / 10) * 32, pot_limit = (t.entry / 10) * 256');
  });
  it('updates or inserts by name and deletes nothing', () => {
    expect(sql).toContain('IF NOT FOUND THEN');
    expect(sql).not.toMatch(/\bDELETE\b/i);
  });
  it('closes only the seven old tables, and only when no person is seated', () => {
    for (const n of LEGACY_TABLE_NAMES) expect(sql).toContain(`'${n}'`);
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM public.tp_seats s WHERE s.table_id = t.id AND s.user_id IS NOT NULL)');
    expect(sql).toContain("t.status <> 'closed' AND t.status <> 'playing'");
  });
});
