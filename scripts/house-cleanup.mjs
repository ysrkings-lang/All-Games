// Removes the house fee rows that came from TEST matches (every player in the match is a test account, or the match's room was deleted by a test cleanup)
// and takes exactly that many coins off the house balance. Real fee rows are never touched. Prints counts and coins only.
// node scripts/house-cleanup.mjs          -> dry run (changes nothing)        node scripts/house-cleanup.mjs --delete -> does it
import { createClient } from '@supabase/supabase-js';
process.loadEnvFile('.env.local');
const apply = process.argv.includes('--delete');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const state = async () => { const w = await db.from('house_wallet').select('coins').eq('id', 1).single(); const l = await db.from('house_ledger').select('amount'); return { wallet: Number(w.data?.coins ?? 0), rows: (l.data ?? []).length, sum: (l.data ?? []).reduce((n, r) => n + Number(r.amount), 0) }; };
const before = await state();
console.log('BEFORE  house wallet:', before.wallet, 'coins | fee rows:', before.rows, '| sum of rows:', before.sum);
const rows = (await db.from('house_ledger').select('id,amount,room_id,reference')).data ?? [];
const testUser = new Map();
const isTest = async (uid) => { if (!testUser.has(uid)) { const u = await db.auth.admin.getUserById(uid); testUser.set(uid, u.data?.user?.app_metadata?.test_user === true); } return testUser.get(uid); };
const test = [], real = [], unclear = [];
for (const r of rows) {
  if (!r.room_id) { test.push(r); continue; }                                   // the test's room was deleted by its cleanup
  const p = (await db.from('room_players').select('user_id').eq('room_id', r.room_id)).data ?? [];
  if (!p.length) {                                                              // the players were removed: decide by who HOSTED the room
    const room = (await db.from('rooms').select('host_id').eq('id', r.room_id).maybeSingle()).data;
    if (room?.host_id && (await isTest(room.host_id))) test.push(r); else unclear.push(r);
    continue;
  }
  const flags = await Promise.all(p.map((x) => isTest(x.user_id)));
  (flags.every(Boolean) ? test : real).push(r);
}
const sum = (a) => a.reduce((n, r) => n + Number(r.amount), 0);
console.log(`CLASSIFIED  test: ${test.length} rows / ${sum(test)} coins | real: ${real.length} rows / ${sum(real)} coins | unclear (kept): ${unclear.length} rows / ${sum(unclear)} coins`);
if (!apply) { console.log('dry run: nothing changed'); process.exit(0); }
let deleted = 0, coins = 0;
for (const r of test) { const d = await db.from('house_ledger').delete().eq('id', r.id).select('id'); if (!d.error && (d.data ?? []).length) { deleted++; coins += Number(r.amount); } }
const w = await db.from('house_wallet').select('coins').eq('id', 1).single();
await db.from('house_wallet').update({ coins: Math.max(0, Number(w.data.coins) - coins), updated_at: new Date().toISOString() }).eq('id', 1);
const after = await state();
console.log(`DELETED ${deleted} rows / ${coins} coins`);
console.log('AFTER   house wallet:', after.wallet, 'coins | fee rows:', after.rows, '| sum of rows:', after.sum, '| wallet equals the rows:', after.wallet === after.sum);
