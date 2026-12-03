import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { forfeit } from '../src/game/table';
import { matchOver, settleMatch, type Match } from '../src/game/match';

// Chip wallets and chip tables, end to end against the real database (needs migration 0021).
//  fund the Game Wallet -> enter a chip table (entry reserved) -> cancel (entry back) -> enter again -> computers fill the seats after 20 s,
//  the table opens -> the computers forfeit (the game's own rule) so the person wins -> the prize is paid ONCE, the 10% allocation is kept,
//  statements show before/after, reconciliation has no mismatch -> a second table is force-closed by an admin and the entry comes back.
// Finished games leave permanent records, so the two test accounts are FIXED and re-used (disabled between runs, new random password each run).
const loose = supabaseAdmin as any;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Temp { id: string; email: string; password: string }
async function makeUser(label: string, admin = false): Promise<Temp> {
  const email = `e2e_fixture_${label}@example.com`; const password = randomBytes(18).toString('base64url');
  const list = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  let id = list.data.users.find((u) => u.email === email)?.id;
  if (id) { const u = await supabaseAdmin.auth.admin.updateUserById(id, { password, ban_duration: 'none' }); if (u.error) throw new Error('could not prepare the test account'); }
  else { const r = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_test_fixture_${label}` } }); if (r.error || !r.data.user) throw new Error('could not create a test account'); id = r.data.user.id; }
  await supabaseAdmin.from('wallets').update({ coins: 1000 }).eq('user_id', id);
  if (admin) { const g = await loose.from('user_roles').upsert({ user_id: id, role: 'admin' }); if (g.error) throw new Error('could not make the test admin'); }
  return { id, email, password };
}
async function signIn(page: Page, u: Temp) {
  await page.goto('/auth');
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(u.email); await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'));
}
const vw = async (id: string) => (await loose.from('virtual_wallets').select('*').eq('user_id', id).maybeSingle()).data ?? { game_coins: 0, bonus_coins: 0, reserved_coins: 0 };
const main = async (id: string) => (await supabaseAdmin.from('wallets').select('coins').eq('user_id', id).single()).data!.coins as number;

test('chip wallets and chip tables: fund, reserve, cancel, play, settle once, force-close refunds', async ({ browser }) => {
  test.setTimeout(300_000);
  const tiers = await loose.from('virtual_entry_tiers').select('chips');
  test.skip(!!tiers.error, 'needs migration 0021');
  const player = await makeUser('chip'), admin = await makeUser('chipadmin', true);
  const ids = [player.id, admin.id];
  try {
    // clean slate: release anything a previous run left, zero the chip wallets
    for (const id of ids) {
      const open = (await loose.from('virtual_reservations').select('room_id').eq('user_id', id).eq('status', 'reserved')).data ?? [];
      for (const r of open) await loose.rpc('admin_release_virtual_session', { actor: admin.id, rid: r.room_id });
      await loose.from('virtual_wallets').upsert({ user_id: id, game_coins: 0, bonus_coins: 0, reserved_coins: 0 });
    }
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    await signIn(page, player);

    // 1) fund the Game Wallet from the wallet page: main 1000 -> 900, game 0 -> 100
    await page.goto('/wallet');
    await expect(page.getByText('Chip session wallets')).toBeVisible({ timeout: 30_000 });
    await page.locator('#wallet-amount').fill('100');
    await page.getByRole('button', { name: 'Fund Game Wallet' }).click();
    await expect(page.getByText('Wallet movement recorded.')).toBeVisible();
    expect(await main(player.id)).toBe(900); expect((await vw(player.id)).game_coins).toBe(100);
    // an over-the-balance fund is refused by the button itself
    await page.locator('#wallet-amount').fill('5000');
    await expect(page.getByRole('button', { name: 'Fund Game Wallet' })).toBeDisabled();

    // 2) enter a 20-chip 2-player Points table: 20 are reserved; cancelling gives them back
    await page.goto('/chip-lobby');
    await page.getByTestId('chip-play-1-2').click();
    await expect(page.getByTestId('chip-waiting')).toBeVisible({ timeout: 30_000 });
    let w = await vw(player.id); expect([w.game_coins, w.reserved_coins]).toEqual([80, 20]);
    await page.getByTestId('chip-cancel').click();
    await page.waitForURL(/\/wallet/);
    w = await vw(player.id); expect([w.game_coins, w.reserved_coins]).toEqual([100, 0]);

    // 3) enter again; after ~20 s the computers fill the seats and the table opens with the prize box
    await page.goto('/chip-lobby');
    await page.getByTestId('chip-play-1-2').click();
    await expect(page.getByTestId('chip-waiting')).toBeVisible({ timeout: 30_000 });
    const roomId = page.url().split('/room/')[1]!.split(/[?#]/)[0]!;
    await expect(page.getByTestId('chip-prize')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('chip-prize')).toContainText('PRIZE · 18'); // pool 20 (only the person paid), 10% = 2, prize 18
    expect((await loose.from('virtual_sessions').select('status').eq('room_id', roomId).single()).data.status).toMatch(/reserved|playing/);

    // 4) the person wins: every computer forfeits by the game's own rule, the match is settled and saved
    const gs = (await loose.from('game_state').select('state').eq('room_id', roomId).single()).data; const match = gs.state as Match;
    const room = (await loose.from('rooms').select('version').eq('id', roomId).single()).data;
    const me = (await loose.from('room_players').select('seat').eq('room_id', roomId).eq('user_id', player.id).single()).data;
    let table = match.table; const out: string[] = [];
    for (const p of table.players) if (p.id !== `p${me.seat}` && !(match.left ?? []).includes(p.id)) { table = forfeit(table, p.id); out.push(p.id); }
    const done = settleMatch({ ...match, table, left: [...(match.left ?? []), ...out] });
    expect(matchOver(done)).toBe(true);
    const c = await loose.rpc('commit_rummy_state', { rid: roomId, expected: room.version, payload: JSON.parse(JSON.stringify(done)), room_status: 'finished' });
    expect(c.error).toBeNull();
    await expect.poll(async () => (await loose.from('virtual_sessions').select('status').eq('room_id', roomId).single()).data.status, { timeout: 30_000 }).toBe('settled');

    // 5) settled exactly once: 18 to the person's Main Wallet, 2 allocation, nothing left reserved
    const s = (await loose.from('virtual_sessions').select('*').eq('room_id', roomId).single()).data;
    expect([s.pool, s.allocation, s.human_prize, s.computer_prize]).toEqual([20, 2, 18, 0]);
    w = await vw(player.id); expect([w.game_coins, w.reserved_coins]).toEqual([80, 0]);
    expect(await main(player.id)).toBe(918);
    const again = await loose.rpc('settle_virtual_session', { rid: roomId }); expect(again.error).toBeNull(); // a repeat pays nothing
    expect(await main(player.id)).toBe(918);
    const prizeRows = (await supabaseAdmin.from('coin_ledger').select('amount').eq('reference', `virtual-prize:${roomId}:${player.id}`)).data!;
    expect(prizeRows.length).toBe(1);

    // 6) the statement page shows the before/after movements
    await page.goto('/coin-statements');
    await expect(page.getByText('Winner credit').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Entry settled').first()).toBeVisible();

    // 7) a second table, force-closed by an admin: the entry comes back and the session is cancelled
    await page.goto('/chip-lobby');
    await page.getByTestId('chip-play-1-2').click();
    await expect(page.getByTestId('chip-waiting')).toBeVisible({ timeout: 30_000 });
    const room2 = page.url().split('/room/')[1]!.split(/[?#]/)[0]!;
    w = await vw(player.id); expect([w.game_coins, w.reserved_coins]).toEqual([60, 20]);
    const rel = await loose.rpc('admin_release_virtual_session', { actor: admin.id, rid: room2 });
    expect(rel.error).toBeNull(); expect(rel.data).toBe(1);
    w = await vw(player.id); expect([w.game_coins, w.reserved_coins]).toEqual([80, 0]);
    expect((await loose.from('virtual_sessions').select('status').eq('room_id', room2).single()).data.status).toBe('cancelled');
    await loose.from('rooms').update({ status: 'finished' }).eq('id', room2);

    // 8) the money always adds up
    const rec = await loose.rpc('virtual_reconciliation', { actor: admin.id });
    expect(rec.error).toBeNull();
    expect(rec.data.settlement_mismatches).toBe(0); expect(rec.data.reservation_mismatches).toBe(0); expect(rec.data.allocation_mismatches).toBe(0);
    await ctx.close();
  } finally {
    for (const id of ids) {
      const open = (await loose.from('virtual_reservations').select('room_id').eq('user_id', id).eq('status', 'reserved')).data ?? [];
      for (const r of open) { await loose.rpc('admin_release_virtual_session', { actor: admin.id, rid: r.room_id }); await loose.from('rooms').update({ status: 'finished' }).eq('id', r.room_id); }
      await supabaseAdmin.auth.admin.updateUserById(id, { ban_duration: '876000h' });
    }
    await loose.from('user_roles').delete().eq('user_id', admin.id).eq('role', 'admin');
  }
});
