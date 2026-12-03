import './env';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { forfeit } from '../src/game/table';
import { matchOver, settleMatch, type Match } from '../src/game/match';

// A whole tournament, end to end (needs migration 0020: run with E2E_MIGRATION_0020=1 after applying it).
//  - a temporary ADMIN creates an 8-player tournament through the admin Tournaments tab, starting in about a minute, prize 5,000 coins;
//  - two temporary PLAYERS register; at the start time the SERVER fills the other 6 places with computers, shuffles and seats everybody;
//  - the computers' tables are played by the server; the first player "wins" each of their tables (the loser(s) are made to forfeit with the
//    game's own rules) and the second player is simply away (missed turns, then out);
//  - the bracket advances round by round to the final, and the prize is paid ONCE to the champion.
// The tournament and its computer-only tables are deleted at the end. Finished games with people in them leave permanent game records that the
// database refuses to delete (by design), so the three test accounts are FIXED and re-used: disabled and without the admin role between runs,
// with a fresh random password every run. Secrets are never printed.
const HAVE = process.env['E2E_MIGRATION_0020'] === '1';
test.skip(!HAVE, 'needs migration 0020 (set E2E_MIGRATION_0020=1 after applying it)');
const loose = supabaseAdmin as any;
const stamp = Date.now();
const PRIZE = 5000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Temp { id: string; email: string; password: string; page?: Page }
const made: Temp[] = [];
async function makeUser(label: string, admin = false): Promise<Temp> {
  const email = `e2e_fixture_${label}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const list = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  let id = list.data.users.find((u) => u.email === email)?.id;
  if (id) {
    const upd = await supabaseAdmin.auth.admin.updateUserById(id, { password, ban_duration: 'none' }); // fresh password, enabled for this run
    if (upd.error) throw new Error('could not prepare the test account');
  } else {
    const r = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_test_fixture_${label}` } });
    if (r.error || !r.data.user) throw new Error('could not create a test account');
    id = r.data.user.id;
  }
  await supabaseAdmin.from('wallets').update({ coins: 100 }).eq('user_id', id); // a known starting balance
  if (admin) { const g = await loose.from('user_roles').upsert({ user_id: id, role: 'admin' }); if (g.error) throw new Error('could not make the test admin'); }
  const u = { id, email, password };
  made.push(u);
  return u;
}
async function signIn(browser: Browser, u: Temp): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/auth');
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(u.email); await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'));
  u.page = page;
  return page;
}
const localInput = (d: Date) => { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

test('admin creates an 8-player tournament; 2 people register; computers fill the rest; it runs to the final; the prize is paid once', async ({ browser }) => {
  test.setTimeout(900_000);
  const admin = await makeUser('admin', true), p1 = await makeUser('one'), p2 = await makeUser('two');
  let tid = '';
  try {
    const before = (await supabaseAdmin.from('wallets').select('coins').eq('user_id', p1.id).single()).data!.coins;

    // 1) The admin creates it in the admin Tournaments tab: 8 players, 2 seats, starting at the next whole minute that is at least 45 s away.
    const ap = await signIn(browser, admin);
    await ap.goto('/admin/legacy');
    await ap.getByRole('tab', { name: 'Tournaments' }).click();
    await expect(ap.getByTestId('admin-tournaments')).toBeVisible({ timeout: 30_000 });
    const start = new Date(Date.now() + 45_000); start.setSeconds(0, 0); start.setMinutes(start.getMinutes() + 1);
    const title = `e2e_test_${stamp} cup`;
    await ap.getByLabel('Name', { exact: true }).fill(title);
    await ap.getByLabel('Start time').fill(localInput(start));
    await ap.getByLabel(/Prize for the champion/).fill(String(PRIZE));
    await expect(ap.getByLabel(/entry fee/i)).toHaveCount(0); // there is no entry fee field at all
    await ap.getByTestId('save-tournament').click();
    await expect(ap.getByRole('status')).toContainText('created', { timeout: 30_000 });
    const t = await loose.from('social_tournaments').select('*').eq('title', title).single();
    tid = t.data.id;
    expect(t.data).toMatchObject({ v2: true, capacity: 8, seats_per_table: 2, prize_coins: PRIZE, status: 'registration', fill_with_computers: true });
    expect((await loose.from('admin_audit').select('action').eq('admin_id', admin.id).eq('action', 'tournament_create').eq('details->>id', tid)).data).toHaveLength(1); // the audit log is permanent, so look only at THIS tournament's entry

    // 2) Two players register in the lobby page (and one can leave and come back).
    for (const u of [p1, p2]) {
      const page = await signIn(browser, u);
      await page.goto('/tournaments');
      const card = page.getByTestId('tournament-card').filter({ hasText: title });
      await expect(card).toContainText('Free to enter', { timeout: 30_000 });
      await expect(card).toContainText(`${PRIZE.toLocaleString()}`);
      await card.getByTestId('register').click();
      await expect(card.getByTestId('registered-badge')).toBeVisible({ timeout: 30_000 });
    }
    await p2.page!.getByTestId('tournament-card').filter({ hasText: title }).getByTestId('unregister').click();
    await expect(p2.page!.getByTestId('tournament-card').filter({ hasText: title }).getByTestId('register')).toBeVisible({ timeout: 30_000 });
    await p2.page!.getByTestId('tournament-card').filter({ hasText: title }).getByTestId('register').click();
    await expect(p2.page!.getByTestId('tournament-card').filter({ hasText: title }).getByTestId('registered-badge')).toBeVisible({ timeout: 30_000 });
    expect((await loose.from('tournament_entries').select('id', { count: 'exact', head: true }).eq('tournament_id', tid).not('user_id', 'is', null)).count).toBe(2);

    // 3) The server starts it at the start time (the open page keeps asking, which runs the scheduler). 6 computers are added.
    const deadline = Date.now() + 240_000;
    let status = 'registration';
    while (Date.now() < deadline && status === 'registration') { await sleep(3000); status = (await loose.from('social_tournaments').select('status').eq('id', tid).single()).data.status; }
    expect(status).toBe('playing');
    const entries = (await loose.from('tournament_entries').select('id,user_id,alias,bot_name').eq('tournament_id', tid)).data as any[];
    expect(entries).toHaveLength(8);
    expect(entries.filter((e) => e.user_id === null)).toHaveLength(6);
    expect(new Set(entries.map((e) => e.alias)).size).toBe(8);
    const round1 = (await loose.from('tournament_matches').select('slot,entries,room_id').eq('tournament_id', tid).eq('round', 1)).data as any[];
    expect(round1).toHaveLength(4); // 8 players, 2 seats
    for (const u of [p1, p2]) { // seated by the server: no click needed
      const seated = await loose.from('room_players').select('room_id').eq('user_id', u.id).in('room_id', round1.map((m) => m.room_id));
      expect(seated.data).toHaveLength(1);
    }

    // 4) Run it to the final. Player one wins every table they sit at; player two is away; the server plays all computer tables.
    const entryOf = (userId: string) => entries.find((e) => e.user_id === userId).id as string;
    const finishDeadline = Date.now() + 600_000;
    let finished = false;
    while (Date.now() < finishDeadline && !finished) {
      const tour = (await loose.from('social_tournaments').select('status').eq('id', tid).single()).data;
      if (tour.status === 'finished') { finished = true; break; }
      const open = (await loose.from('tournament_matches').select('round,slot,room_id,entries').eq('tournament_id', tid).is('winner_entry', null).not('entries', 'is', null)).data as any[];
      for (const m of open) {
        const gs = await loose.from('game_state').select('state').eq('room_id', m.room_id).maybeSingle();
        if (!gs.data) continue;
        const match = gs.data.state as Match;
        if (matchOver(match)) continue;
        const room = (await loose.from('rooms').select('version').eq('id', m.room_id).single()).data;
        if (m.entries.includes(entryOf(p1.id))) {
          // Player one wins this table: every other player forfeits (the game's own rule), then the match is settled and saved.
          const mine = `p${m.entries.indexOf(entryOf(p1.id))}`;
          let table = match.table; const out: string[] = [];
          for (const p of table.players) if (p.id !== mine && !(match.left ?? []).includes(p.id)) { table = forfeit(table, p.id); out.push(p.id); }
          const done = settleMatch({ ...match, table, left: [...(match.left ?? []), ...out] });
          await loose.rpc('commit_rummy_state', { rid: m.room_id, expected: room.version, payload: JSON.parse(JSON.stringify(done)), room_status: 'finished' });
        } else if (m.entries.includes(entryOf(p2.id))) {
          // Player two is away: make their turn timer run out (the server plays their turn; after 3 missed turns they are out).
          await loose.from('game_state').update({ state: { ...match, deadline: 0 } }).eq('room_id', m.room_id);
        }
      }
      await p1.page!.reload(); // loading the page runs the scheduler once
      await sleep(1500);
    }
    expect(finished).toBe(true);

    // 5) Results: player one is champion; player two is out; the prize was paid exactly once.
    const done = (await loose.from('social_tournaments').select('*').eq('id', tid).single()).data;
    expect(done).toMatchObject({ status: 'finished', winner_id: p1.id });
    expect(done.winner_name).toBeTruthy();
    const rounds = (await loose.from('tournament_matches').select('round').eq('tournament_id', tid)).data as any[];
    expect(Math.max(...rounds.map((r) => r.round))).toBe(3); // 4 tables, 2 tables, the final
    const status2 = (await loose.from('tournament_entries').select('status').eq('id', entryOf(p2.id)).single()).data.status;
    expect(status2).toBe('Eliminated');
    const ledger = await loose.from('coin_ledger').select('amount,reason,user_id').eq('reference', `tournament-prize:${tid}`);
    expect(ledger.data).toEqual([{ amount: PRIZE, reason: 'tournament prize', user_id: p1.id }]);
    expect((await supabaseAdmin.from('wallets').select('coins').eq('user_id', p1.id).single()).data!.coins).toBe(before + PRIZE);
    expect((await loose.from('admin_audit').select('action').eq('action', 'tournament_prize').eq('details->>tournament', tid)).data).toHaveLength(1);
    // Recording the final again pays nothing more.
    const finalMatch = (await loose.from('tournament_matches').select('round,slot,winner_entry').eq('tournament_id', tid).eq('round', 3)).data[0];
    const again = await loose.rpc('tournament_record_winner', { tid, rnd: 3, slot_no: finalMatch.slot, winner: finalMatch.winner_entry });
    expect(again.error).toBeNull();
    expect((await loose.from('coin_ledger').select('id', { count: 'exact', head: true }).eq('reference', `tournament-prize:${tid}`)).count).toBe(1);
    expect((await supabaseAdmin.from('wallets').select('coins').eq('user_id', p1.id).single()).data!.coins).toBe(before + PRIZE);

    // Winners history shows the champion and the prize.
    await p1.page!.goto('/tournaments');
    const past = p1.page!.getByTestId('past-tournament').filter({ hasText: title });
    await expect(past).toContainText(done.winner_name, { timeout: 30_000 });
    await expect(past).toContainText(`${PRIZE.toLocaleString()} coins`);
  } finally {
    for (const u of made) await u.page?.context().close();
    const ids = made.map((u) => u.id);
    if (!tid) { // the test stopped early: find the tournament it made by its name
      const found = await loose.from('social_tournaments').select('id').like('title', `e2e_test_${stamp}%`);
      tid = found.data?.[0]?.id ?? '';
    }
    if (tid) {
      const rooms = await loose.from('tournament_matches').select('room_id').eq('tournament_id', tid);
      await loose.from('tournament_matches').delete().eq('tournament_id', tid);
      await loose.from('tournament_entries').delete().eq('tournament_id', tid);
      await loose.from('social_tournaments').delete().eq('id', tid);
      // Tables with only computers can be deleted; tables where a person finished a game keep their permanent game records (and so their room).
      for (const r of rooms.data ?? []) { await supabaseAdmin.from('player_session_history').delete().eq('room_id', r.room_id); await supabaseAdmin.from('rooms').delete().eq('id', r.room_id); }
    }
    // The fixed test accounts are switched off again and lose the admin role.
    await loose.from('user_roles').delete().in('user_id', ids);
    for (const id of ids) await supabaseAdmin.auth.admin.updateUserById(id, { ban_duration: '876000h' });
    console.log(`[cleanup] tournament removed; ${ids.length} test accounts disabled, admin role removed`);
  }
});
