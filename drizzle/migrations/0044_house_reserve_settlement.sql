-- 0044: Rummy coin matches against computer opponents are settled with the HOUSE RESERVE. NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor.
--   Replaces settle_rummy_coins (0038). Owner's rule (replaces "computers neither pay nor win"):
--     * A computer seat is backed by the house: it stakes the table level like any seat, paid from the house reserve (house_wallet).
--     * Every seat stakes the table level. Losing people pay it (never more than their balance, a drop pays a flat 20); losing computers pay it from the reserve.
--     * Fee, shares and ties are unchanged: fee = 10% of the total stakes (people + computers), winners share the rest, a tie splits it, rounding dust stays with the house.
--     * A winning computer's share goes back to the house. If only computers win, the people's payments simply go to the house.
--     * house net of the match = what the people paid - what the winning people received (it can be NEGATIVE: a person beat the computers).
--   Nothing is paid out that the reserve cannot cover: if house_wallet.coins + house net would go below 0, NOTHING moves, the match is parked in rummy_held (the admin sees it
--   in Admin > Wallet, tops up the reserve, and house_reserve_topup() settles the parked matches). Players are not charged until then.
--   Once only: a match with a rummy_settlements 'house' row is settled; calling again returns the same result and changes nothing (unique(room_id, who) + the unique ledger references).
--   One transaction: any error rolls back every wallet, ledger and reserve change of that call.
--   Locks always in this order: room, house_wallet, player wallets (sorted), so simultaneous matches cannot deadlock.
--   A table with NO computers behaves exactly as in 0038.
-- New tables: rummy_settlements (one row per person per match + one 'house' row: transaction id, game id, WIN/LOSS, signed coins), rummy_held (parked matches).
-- Rollback: re-run settle_rummy_coins from 0038; DROP FUNCTION house_reserve_topup, retry_held_rummy_settlements; the two new tables can stay.

CREATE TABLE IF NOT EXISTS public.rummy_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),            -- the transaction id
  room_id uuid NOT NULL,                                      -- the game id
  who text NOT NULL,                                          -- the user id as text, or 'house'
  user_id uuid,
  result text NOT NULL CHECK (result IN ('WIN', 'LOSS', 'HOUSE')),
  amount integer NOT NULL,                                    -- signed: a person's gain or loss; for the house row the signed change of the reserve
  fee integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, who)
);
CREATE INDEX IF NOT EXISTS rummy_settlements_created ON public.rummy_settlements (created_at DESC);
CREATE INDEX IF NOT EXISTS rummy_settlements_user ON public.rummy_settlements (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.rummy_held (
  room_id uuid PRIMARY KEY,
  winner_seats integer[] NOT NULL,
  seat_count integer NOT NULL,
  dropped_seats integer[] NOT NULL DEFAULT '{}',
  needed integer NOT NULL,                                    -- coins the reserve was short of when the match was parked
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rummy_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rummy_held ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.rummy_settlements, public.rummy_held TO service_role;
DROP POLICY IF EXISTS admin_read ON public.rummy_settlements;
DROP POLICY IF EXISTS admin_read ON public.rummy_held;
CREATE POLICY admin_read ON public.rummy_settlements FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY admin_read ON public.rummy_held FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
GRANT SELECT ON public.rummy_settlements, public.rummy_held TO authenticated;

CREATE OR REPLACE FUNCTION public.settle_rummy_coins(rid uuid, winner_seats integer[], seat_count integer, dropped_seats integer[] DEFAULT '{}')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  fee_pct constant integer := 10;                 -- the platform fee, percent of the total stakes (HOUSE_FEE_PERCENT in coin-policy.ts)
  lvl integer; humans integer; comps integer; human_winners integer; comp_winners integer; human_losers integer; comp_losers integer;
  losers_total integer; winners_total integer; human_paid integer := 0; pot integer; fee integer; gain integer; share integer; payout integer; house_net integer;
  rec record; bal integer; paid integer; ins uuid; reserve integer; short integer;
  pay jsonb := '{}'::jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT match_coins INTO lvl FROM public.rooms WHERE id = rid FOR UPDATE;      -- one settlement at a time per room
  IF lvl IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_matches WHERE room_id = rid) OR EXISTS (SELECT 1 FROM public.virtual_sessions WHERE room_id = rid) THEN
    RETURN '{}'::jsonb;
  END IF;
  IF coalesce(array_length(winner_seats, 1), 0) = 0 OR seat_count < 2 OR coalesce(array_length(winner_seats, 1), 0) >= seat_count THEN RETURN '{}'::jsonb; END IF;
  SELECT coins INTO reserve FROM public.house_wallet WHERE id = 1 FOR UPDATE;   -- the reserve is locked right after the room, before any wallet

  -- already settled: the same answer, nothing changes
  IF EXISTS (SELECT 1 FROM public.rummy_settlements WHERE room_id = rid AND who = 'house') THEN
    RETURN coalesce((SELECT jsonb_object_agg(user_id::text, amount) FROM public.rummy_settlements WHERE room_id = rid AND user_id IS NOT NULL), '{}'::jsonb);
  END IF;

  SELECT count(*) INTO humans FROM public.room_players p WHERE p.room_id = rid;
  comps := greatest(seat_count - humans, 0);
  SELECT count(*) INTO human_winners FROM public.room_players p WHERE p.room_id = rid AND p.seat = ANY (winner_seats);
  SELECT count(DISTINCT s) INTO comp_winners FROM unnest(winner_seats) s WHERE s >= 0 AND s < seat_count AND NOT EXISTS (SELECT 1 FROM public.room_players p WHERE p.room_id = rid AND p.seat = s);
  human_losers := humans - human_winners; comp_losers := comps - comp_winners;
  IF humans = 0 THEN RETURN '{}'::jsonb; END IF;                                   -- computers only: nothing to settle
  losers_total := human_losers + comp_losers; winners_total := human_winners + comp_winners;
  IF losers_total = 0 OR winners_total = 0 THEN RETURN '{}'::jsonb; END IF;

  -- what the losing people can pay (their wallets are locked in a stable order)
  FOR rec IN SELECT p.user_id, p.seat FROM public.room_players p WHERE p.room_id = rid AND NOT (p.seat = ANY (winner_seats)) ORDER BY p.user_id LOOP
    SELECT coins INTO bal FROM public.wallets WHERE user_id = rec.user_id FOR UPDATE;
    paid := least(CASE WHEN rec.seat = ANY (dropped_seats) THEN least(20, lvl) ELSE lvl END, coalesce(bal, 0));
    human_paid := human_paid + paid;
  END LOOP;
  -- losing computers stake the level from the reserve, but only when a person is paid by it
  pot := human_paid + CASE WHEN human_winners > 0 THEN comp_losers * lvl ELSE 0 END;
  IF human_winners > 0 AND pot > 0 THEN
    fee := least(pot, (pot * (losers_total + winners_total) * fee_pct) / (losers_total * 100));
    gain := pot - fee; share := gain / winners_total;
  ELSE
    fee := 0; gain := 0; share := 0;
  END IF;
  payout := share * human_winners;
  house_net := human_paid - payout;                                                 -- the reserve's change for this match (negative = a person beat the computers)

  -- the reserve cannot pay more than it holds: park the match, change nothing
  IF reserve + house_net < 0 THEN
    short := -(reserve + house_net);
    INSERT INTO public.rummy_held (room_id, winner_seats, seat_count, dropped_seats, needed)
      VALUES (rid, winner_seats, seat_count, coalesce(dropped_seats, '{}'), short)
      ON CONFLICT (room_id) DO UPDATE SET needed = excluded.needed;
    RETURN jsonb_build_object('_held', short);
  END IF;

  -- the people pay
  FOR rec IN SELECT p.user_id, p.seat FROM public.room_players p WHERE p.room_id = rid AND NOT (p.seat = ANY (winner_seats)) ORDER BY p.user_id LOOP
    SELECT coins INTO bal FROM public.wallets WHERE user_id = rec.user_id;
    paid := least(CASE WHEN rec.seat = ANY (dropped_seats) THEN least(20, lvl) ELSE lvl END, coalesce(bal, 0));
    IF paid > 0 THEN
      ins := NULL;
      INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
        VALUES (rec.user_id, -paid, 'rummy loss', 'rummy-loss:' || rid::text || ':' || rec.user_id::text)
        ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
      IF ins IS NOT NULL THEN
        UPDATE public.wallets SET coins = coins - paid WHERE user_id = rec.user_id;
        INSERT INTO public.rummy_settlements (room_id, who, user_id, result, amount) VALUES (rid, rec.user_id::text, rec.user_id, 'LOSS', -paid) ON CONFLICT (room_id, who) DO NOTHING;
      END IF;
    END IF;
  END LOOP;
  -- the winning people are paid their share
  IF share > 0 THEN
    FOR rec IN SELECT p.user_id FROM public.room_players p WHERE p.room_id = rid AND p.seat = ANY (winner_seats) ORDER BY p.user_id LOOP
      PERFORM 1 FROM public.wallets WHERE user_id = rec.user_id FOR UPDATE;
      ins := NULL;
      INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
        VALUES (rec.user_id, share, 'rummy win', 'rummy-win:' || rid::text || ':' || rec.user_id::text)
        ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
      IF ins IS NOT NULL THEN
        UPDATE public.wallets SET coins = coins + share WHERE user_id = rec.user_id;
        INSERT INTO public.rummy_settlements (room_id, who, user_id, result, amount, fee) VALUES (rid, rec.user_id::text, rec.user_id, 'WIN', share, fee) ON CONFLICT (room_id, who) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  -- the reserve: ONE row per match marks it as settled; the reserve changes only when that row is new
  ins := NULL;
  INSERT INTO public.rummy_settlements (room_id, who, user_id, result, amount, fee) VALUES (rid, 'house', NULL, 'HOUSE', house_net, fee)
    ON CONFLICT (room_id, who) DO NOTHING RETURNING id INTO ins;
  IF ins IS NOT NULL THEN
    UPDATE public.house_wallet SET coins = coins + house_net, updated_at = now() WHERE id = 1;
    IF house_net > 0 THEN
      INSERT INTO public.house_ledger (amount, game, room_id, reason, reference) VALUES (house_net, 'rummy', rid, 'rummy platform fee', 'rummy-fee:' || rid::text) ON CONFLICT (reference) DO NOTHING;
    END IF;
    DELETE FROM public.rummy_held WHERE room_id = rid;
  END IF;

  RETURN coalesce((SELECT jsonb_object_agg(user_id::text, amount) FROM public.rummy_settlements WHERE room_id = rid AND user_id IS NOT NULL), '{}'::jsonb);
END $function$;

-- Settles every parked match the reserve can now cover (oldest first). Returns how many were settled.
CREATE OR REPLACE FUNCTION public.retry_held_rummy_settlements()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE h record; n integer := 0;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  FOR h IN SELECT * FROM public.rummy_held ORDER BY created_at LOOP
    PERFORM public.settle_rummy_coins(h.room_id, h.winner_seats, h.seat_count, h.dropped_seats);
    IF NOT EXISTS (SELECT 1 FROM public.rummy_held WHERE room_id = h.room_id) THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $function$;

-- Admin adds coins to the reserve (the caller writes the audit row), then the parked matches are retried.
CREATE OR REPLACE FUNCTION public.house_reserve_topup(p_amount integer, p_note text DEFAULT 'reserve top-up')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE bal bigint; settled integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'The amount must be above 0'; END IF;
  UPDATE public.house_wallet SET coins = coins + p_amount, updated_at = now() WHERE id = 1 RETURNING coins INTO bal;
  INSERT INTO public.house_ledger (amount, game, reason, reference) VALUES (p_amount, 'admin', left(coalesce(p_note, 'reserve top-up'), 120), 'topup:' || gen_random_uuid()::text);
  settled := public.retry_held_rummy_settlements();
  RETURN jsonb_build_object('balance', (SELECT coins FROM public.house_wallet WHERE id = 1), 'settledHeld', settled);
END $function$;

REVOKE ALL ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[]) TO service_role;
REVOKE ALL ON FUNCTION public.retry_held_rummy_settlements() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retry_held_rummy_settlements() TO service_role;
REVOKE ALL ON FUNCTION public.house_reserve_topup(integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.house_reserve_topup(integer, text) TO service_role;

-- Totals for Admin > Wallet (one query, exact, however many matches there are).
CREATE OR REPLACE FUNCTION public.rummy_settlement_totals()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'wins',   coalesce(sum(amount) FILTER (WHERE result = 'WIN'), 0),
    'losses', coalesce(-sum(amount) FILTER (WHERE result = 'LOSS'), 0),
    'winCount',  count(*) FILTER (WHERE result = 'WIN'),
    'lossCount', count(*) FILTER (WHERE result = 'LOSS'),
    'houseNet', coalesce(sum(amount) FILTER (WHERE result = 'HOUSE'), 0),
    'fees', coalesce(sum(fee) FILTER (WHERE result = 'HOUSE'), 0))
  FROM public.rummy_settlements;
$function$;
REVOKE ALL ON FUNCTION public.rummy_settlement_totals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rummy_settlement_totals() TO service_role;
