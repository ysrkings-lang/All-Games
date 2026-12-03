import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CUSTOMER_ID_PATTERN, customerIdOf, isCustomerId, isMissingCustomerIdColumn, normaliseCustomerId, playerSearchFilters } from './customer-id';

describe('customer ID format', () => {
  it('is "YG" + exactly 6 digits', () => {
    for (const ok of ['YG100001', 'YG100023', 'YG999999']) expect(isCustomerId(ok)).toBe(true);
    for (const bad of ['YG10001', 'YG1000011', 'yg100001', 'XG100001', 'YG10000A', ' YG100001', '', null, undefined, 100001]) expect(isCustomerId(bad)).toBe(false);
    expect(CUSTOMER_ID_PATTERN.source).toBe('^YG[0-9]{6}$');
  });
  it('is read from a profile row, and is null when the row has none (migration not applied)', () => {
    expect(customerIdOf({ customer_id: 'YG100023', display_name: 'x' })).toBe('YG100023');
    expect(customerIdOf({ display_name: 'x' })).toBeNull();
    expect(customerIdOf({ customer_id: 'nonsense' })).toBeNull();
    expect(customerIdOf(null)).toBeNull();
  });
});

describe('admin search by customer ID (server-side filters)', () => {
  it('a full ID finds exactly that player: one exact filter, no name matching', () => {
    expect(playerSearchFilters('YG100023', false)).toEqual(['customer_id.eq.YG100023']);
    expect(playerSearchFilters('yg 100023', false)).toEqual(['customer_id.eq.YG100023']); // typed in lower case / with a space
    expect(normaliseCustomerId(' yg100023 ')).toBe('YG100023');
  });
  it('the start of an ID matches IDs that begin with it, next to the name search', () => {
    expect(playerSearchFilters('YG1000', false)).toEqual(['display_name.ilike.*YG1000*', 'customer_id.ilike.YG1000*']);
  });
  it('a name or a uuid searches as before', () => {
    expect(playerSearchFilters('Ravi', false)).toEqual(['display_name.ilike.*Ravi*']);
    const id = '3f2b8c1e-9a4d-4e7b-8c55-1a2b3c4d5e6f';
    expect(playerSearchFilters(id, true)).toEqual([`display_name.ilike.*${id}*`, `id.eq.${id}`]);
  });
  it('recognises the "column does not exist yet" error so search still works before the migration is applied', () => {
    expect(isMissingCustomerIdColumn({ code: '42703', message: 'column profiles.customer_id does not exist' })).toBe(true);
    expect(isMissingCustomerIdColumn({ message: 'column "customer_id" does not exist' })).toBe(true);
    expect(isMissingCustomerIdColumn({ code: '23505', message: 'duplicate key' })).toBe(false);
    expect(isMissingCustomerIdColumn(null)).toBe(false);
  });
});

describe('migration 0018 (needs the migration applied to be live; this checks the file)', () => {
  const sql = readFileSync('drizzle/migrations/0018_customer_ids.sql', 'utf8');
  it('numbers from YG100001 with a 6-digit sequence that cannot wrap', () => {
    expect(sql).toMatch(/CREATE SEQUENCE public\.customer_id_seq[^;]*START WITH 100001[^;]*MAXVALUE 999999 NO CYCLE/);
    expect(sql).toContain("DEFAULT ('YG' || nextval('public.customer_id_seq'))");
  });
  it('makes the column unique, required and format-checked', () => {
    expect(sql).toMatch(/SET NOT NULL/);
    expect(sql).toMatch(/UNIQUE \(customer_id\)/);
    expect(sql).toMatch(/CHECK \(customer_id ~ '\^YG\[0-9\]\{6\}\$'\)/);
  });
  it('backfills existing players in the order they were created, in a loop, and reports only a count', () => {
    expect(sql).toMatch(/FOR r IN SELECT id FROM public\.profiles ORDER BY created_at, id LOOP/);
    expect(sql).toMatch(/RAISE NOTICE 'customer IDs assigned to % existing profiles', n/);
    expect(sql.indexOf('FOR r IN SELECT id')).toBeLessThan(sql.indexOf('SET NOT NULL')); // numbered first, then required
  });
  it('refuses every change to customer_id, for every role', () => {
    expect(sql).toMatch(/NEW\.customer_id IS DISTINCT FROM OLD\.customer_id[\s\S]*RAISE EXCEPTION 'customer_id is permanent/);
    expect(sql).toMatch(/CREATE TRIGGER profiles_customer_id_immutable BEFORE UPDATE ON public\.profiles/);
  });
  it('names new players "Player YG…" and aliases them the same way, without touching existing names or aliases', () => {
    expect(sql).toMatch(/NEW\.display_name := 'Player ' \|\| NEW\.customer_id/);
    expect(sql).toMatch(/BEFORE INSERT ON public\.profiles/);
    expect(sql).toMatch(/NEW\.alias := 'Player ' \|\| cid/);
    expect(sql).toMatch(/BEFORE INSERT ON public\.player_aliases/);
    expect(sql).not.toMatch(/UPDATE public\.(wallets|payment_requests|coin_ledger|player_aliases)/);
    expect(sql).not.toMatch(/UPDATE public\.profiles SET display_name/);
  });
});

describe('the app never makes up or writes an ID', () => {
  const files: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) && !p.includes('integrations')) files.push(p); } };
  walk('src');
  it('no app code builds an ID from a counter or writes customer_id', () => {
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(text, `${f} must not call nextval`).not.toMatch(/nextval/);
      if (f.replace(/\\/g, '/').endsWith('features/customer-id.ts')) continue; // the only file that mentions the format, to recognise it
      expect(text, `${f} must not build an ID`).not.toMatch(/['"`]YG['"`]\s*\+|`YG\$\{/);
      for (const line of text.split('\n')) if (/customer_id/.test(line)) expect(line, `${f}: customer_id must not be written by the app`).not.toMatch(/\.(insert|upsert|update)\(/);
    }
  });
});
