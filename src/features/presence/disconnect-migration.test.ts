import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AVIATOR_DEFAULT_AUTO_CASHOUT, AVIATOR_OFFLINE_MS, OFFLINE_MS } from '@/game/liveness';

const read = (f: string) => readFileSync(f, 'utf8').replace(new RegExp(String.fromCharCode(13), 'g'), ''); // the files have Windows line endings: compare without them
const sql = read('drizzle/migrations/0041_disconnect_protection.sql');
const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
const fnOf = (t: string) => t.slice(t.indexOf('CREATE OR REPLACE FUNCTION public.av_engine_tick'), t.indexOf('END $$;', t.indexOf('CREATE OR REPLACE FUNCTION public.av_engine_tick')) + 7);

describe('migration 0041 (not applied, only read as text)', () => {
  it('has the heartbeat table (one row per player and game) and the disconnect log', () => {
    expect(code).toMatch(/CREATE TABLE IF NOT EXISTS public\.player_heartbeats[\s\S]*PRIMARY KEY \(user_id, game\)/);
    expect(code).toMatch(/CREATE TABLE IF NOT EXISTS public\.disconnect_events/);
    expect(code).toContain("kind IN ('grace', 'auto_drop', 'auto_pack', 'auto_cashout')");
  });
  it('a grace can be given only ONCE per game, match/round and player (partial unique index)', () => {
    expect(code).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS disconnect_grace_once ON public\.disconnect_events \(game, ref, user_id\) WHERE kind = 'grace'/);
  });
  it('players cannot read or write either table: admin read only, the server uses the service role', () => {
    expect(code).toMatch(/CREATE POLICY admin_read ON public\.player_heartbeats FOR SELECT TO authenticated USING \(public\.has_role\(auth\.uid\(\), 'admin'\)\)/);
    expect(code).toMatch(/CREATE POLICY admin_read ON public\.disconnect_events FOR SELECT TO authenticated USING \(public\.has_role\(auth\.uid\(\), 'admin'\)\)/);
    expect(code).not.toMatch(/FOR (INSERT|UPDATE|DELETE|ALL) TO authenticated/);
    expect(code).toContain('GRANT ALL ON public.player_heartbeats, public.disconnect_events TO service_role');
  });
  it('has a per-player count view for the fraud rules (admins only through the table policy)', () => {
    expect(code).toContain('disconnect_counts_7d WITH (security_invoker = true)');
    expect(code).toMatch(/interval '7 days'/);
  });
  it('touches no wallet or ledger by itself (the cash-out goes through the existing, audited Aviator payout)', () => {
    expect(code).not.toMatch(/UPDATE public\.wallets|coin_ledger|game_coin_move/i);
  });
});

describe('Aviator offline cash-out (in av_engine_tick)', () => {
  const fn = fnOf(sql);
  it('cashes out a live bet whose owner has been offline for 10 s, at the CURRENT multiplier, kind "offline"', () => {
    expect(AVIATOR_OFFLINE_MS).toBe(OFFLINE_MS); expect(OFFLINE_MS).toBe(10_000);
    expect(fn).toContain("h.last_heartbeat < v_now - interval '10 seconds'");
    expect(fn).toContain("av_engine_pay_bet(b.id, v_cur, 'offline')");
    expect(code).toContain("CHECK (kind IN ('manual', 'auto', 'offline'))");
  });
  it('only people (not computers), only live bets, only on the aviator heartbeat, and never after the crash moment', () => {
    expect(fn).toContain("h.game = 'aviator'"); expect(fn).toContain("bt.status = 'active'"); expect(fn).toContain('NOT bt.is_bot');
    expect(fn).toMatch(/IF v_now < s\.crash_at THEN\s+FOR b IN SELECT bt\.id/);
  });
  it('runs after the normal auto cash-outs and before the crash settles the leftover bets as lost', () => {
    const auto = fn.indexOf("'auto');"); const off = fn.indexOf("'offline')"); const lost = fn.indexOf("SET status = 'lost'");
    expect(auto).toBeGreaterThan(-1); expect(off).toBeGreaterThan(auto); expect(lost).toBeGreaterThan(off);
  });
  it('is logged as an auto_cashout with the bet and the multiplier', () => {
    expect(fn).toContain("INSERT INTO disconnect_events (user_id, game, ref, kind, detail) VALUES (b.user_id, 'aviator', r.id::text, 'auto_cashout'");
  });
  it('is the 0025 engine tick with ONLY that block added', () => {
    const old = fnOf(read('drizzle/migrations/0025_aviator.sql'));
    const block = fn.slice(fn.indexOf('    -- Disconnect protection (0041)'), fn.indexOf("    IF v_now >= s.crash_at THEN\n      UPDATE av_bets SET status = 'lost'"));
    expect(block.length).toBeGreaterThan(200);
    expect(fn.replace(block, '').replace(/\r/g, '')).toBe(old.replace(/\r/g, ''));
  });
  it('pays ONCE and in whole coins rounded down: the shared payout only pays an active bet under a unique reference', () => {
    const pay = read('drizzle/migrations/0032_one_wallet.sql');
    const f = pay.slice(pay.indexOf('CREATE OR REPLACE FUNCTION public.av_engine_pay_bet'), pay.indexOf('CREATE OR REPLACE FUNCTION public.av_cancel_bet'));
    expect(f).toContain("WHERE id = p_bet AND status = 'active' FOR UPDATE");
    expect(f).toContain("'av-win:' || b.id::text");
    expect(f).toContain('trunc(b.amount * p_mult, CASE WHEN b.user_id IS NULL THEN 2 ELSE 0 END)');
  });
});

describe('the pre-filled auto cash-out', () => {
  it('is 1.5x, switched on, and the player can clear it', () => {
    expect(AVIATOR_DEFAULT_AUTO_CASHOUT).toBe(1.5);
    const panel = read('src/components/aviator/BetPanel.tsx');
    expect(panel).toContain('useState(true);');
    expect(panel).toContain('useState(AVIATOR_DEFAULT_AUTO_CASHOUT.toFixed(2))');
    expect(panel).toContain('onChange={(e) => setAutoCash(e.target.checked)}'); // the checkbox is still there
  });
});

describe('Teen Patti timeout path', () => {
  const src = read('src/features/teenpatti/game.functions.ts');
  const block = src.slice(src.indexOf('data.action === "timeout_check"'), src.indexOf('// 4.', src.indexOf('data.action === "timeout_check"')) > 0 ? src.indexOf('// 4.', src.indexOf('data.action === "timeout_check"')) : src.indexOf('data.action === "timeout_check"') + 4000);
  it('gives one +30 s grace to an offline person, then packs; it never bets for anybody', () => {
    expect(block).toContain('tpTimeoutDecision(true, await graceUsedFor(');
    expect(block).toContain('TP_GRACE_MS'); expect(block).toContain('tryGrantGrace');
    expect(block).toContain('kind: "auto_pack"');
    expect(block).not.toMatch(/debitChips|betRef|payPot|chips:/);
  });
});
