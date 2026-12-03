// Database access rule: only admins may read game settings. Runs against the project database
// by evaluating its read rules for real accounts.
import { describe, it, expect, afterAll } from 'vitest';
import postgres from 'postgres';

const url = process.env['SUPABASE_DB_URL'];
const sql = url ? postgres(url, { max: 1, prepare: false }) : null;
afterAll(async () => { await sql?.end(); });

// The sandbox cannot switch to the signed-in role, so evaluate each SELECT policy's own condition
// for a real admin and a real non-admin account (any permissive policy that passes grants access).
async function canReadSettings(pick: 'admin' | 'player'): Promise<boolean> {
  const [u] = pick === 'admin'
    ? await sql!`select user_id as id from public.user_roles where role = 'admin' limit 1`
    : await sql!`select p.id from public.profiles p where not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin') limit 1`;
  if (!u) throw new Error(`No ${pick} account found to test with.`);
  const policies = await sql!`select qual, roles from pg_policies where schemaname = 'public' and tablename = 'app_settings' and cmd in ('SELECT','ALL') and permissive = 'PERMISSIVE'`;
  expect(policies.length).toBeGreaterThan(0);
  for (const p of policies) {
    // has_role() is not executable by the sandbox user; expand it to its documented definition.
    const condition = String(p['qual'])
      .replaceAll('auth.uid()', `'${u['id']}'::uuid`)
      .replace(/has_role\(([^,]+), ('[a-z]+'::app_role)\)/g, 'exists (select 1 from public.user_roles where user_id = $1 and role = $2)');
    const [r] = await sql!.unsafe(`select (${condition}) as ok`);
    if (r?.['ok'] === true) return true;
  }
  return false;
}

describe.skipIf(!sql)('game settings access', () => {
  it('a signed-in non-admin player cannot read game settings', async () => {
    expect(await canReadSettings('player')).toBe(false);
  });
  it('an admin can still read game settings', async () => {
    expect(await canReadSettings('admin')).toBe(true);
  });
});
