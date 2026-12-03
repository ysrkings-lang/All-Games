-- 0038: platform fee on Rummy coin matches. NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor. Replaces settle_rummy_coins (0034).
--   Owner's rule: two players put in 5 coins each = a pot of 10. The winner gets 9, the house (admin) account gets 1.
--   So the fee is 10% of the TOTAL stakes, and every real person at the table counts, the winner's own stake included:
--     * losing people pay as before (the table level; a drop pays a flat 20; never more than their balance);
--     * fee = 10% of (what the losers paid + the winners' own stakes), rounded DOWN to a whole coin, never more than the losers paid;
--       the winners' own stake is taken as the average stake of the losers, so a drop (flat 20) is charged 10% of 20-coin stakes, not of the table level;
--     * the winner(s) split what is left, as a GAIN on top of their own stake (2 players at 25: loser -25, winner +20, house +5);
--     * a coin lost to rounding goes to the house too, so  losers' payments = winners' gains + house take, exactly;
--     * a computer neither pays nor wins; if the winner is a computer, or nobody lost who is a person, NOTHING moves and there is no fee;
--     * tournaments and chip-session tables are untouched (they already return early).
--   The fee is written ONCE per room: house_ledger.reference = 'rummy-fee:<room>' is unique, so a repeat call changes nothing.
--   The percent lives in fee_pct below and in HOUSE_FEE_PERCENT (src/game/coin-policy.ts); a test fails if they differ.
-- New tables: house_wallet (one row, the house balance) and house_ledger (one row per fee). Admins read them in Admin > Wallet. Players cannot read them.
-- Rollback: re-run the settle_rummy_coins function from 0034; the two house tables can stay (they only hold the fees collected so far).

CREATE TABLE IF NOT EXISTS public.house_wallet (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  coins bigint NOT NULL DEFAULT 0 CHECK (coins >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.house_wallet (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.house_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amount integer NOT NULL CHECK (amount > 0),
  game text NOT NULL,
  room_id uuid REFERENCES public.rooms(id) ON DELETE SET NULL,
  reason text NOT NULL,
  reference text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS house_ledger_created ON public.house_ledger (created_at DESC);

ALTER TABLE public.house_wallet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.house_ledger ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.house_wallet, public.house_ledger TO authenticated;
GRANT ALL ON public.house_wallet, public.house_ledger TO service_role;
DROP POLICY IF EXISTS admin_read ON public.house_wallet;
DROP POLICY IF EXISTS admin_read ON public.house_ledger;
CREATE POLICY admin_read ON public.house_wallet FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY admin_read ON public.house_ledger FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.settle_rummy_coins(rid uuid, winner_seats integer[], seat_count integer, dropped_seats integer[] DEFAULT '{}')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  fee_pct constant integer := 10;                 -- the platform fee, percent of the total stakes (HOUSE_FEE_PERCENT in coin-policy.ts)
  lvl integer; human_winners integer; human_losers integer; pot integer; fee integer; gain integer; share integer; house_take integer;
  rec record; bal integer; paid integer; ins uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT match_coins INTO lvl FROM public.rooms WHERE id = rid FOR UPDATE;      -- one settlement at a time per room
  IF lvl IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_matches WHERE room_id = rid) OR EXISTS (SELECT 1 FROM public.virtual_sessions WHERE room_id = rid) THEN
    RETURN '{}'::jsonb;
  END IF;
  IF coalesce(array_length(winner_seats, 1), 0) = 0 OR seat_count < 2 OR coalesce(array_length(winner_seats, 1), 0) >= seat_count THEN RETURN '{}'::jsonb; END IF;

  -- real winners only: when the winner is a computer nobody is charged
  SELECT count(*) INTO human_winners FROM public.room_players p WHERE p.room_id = rid AND p.seat = ANY (winner_seats);
  IF human_winners = 0 THEN RETURN '{}'::jsonb; END IF;
  SELECT count(*) INTO human_losers FROM public.room_players p WHERE p.room_id = rid AND NOT (p.seat = ANY (winner_seats));

  -- every losing person pays the level (stable order, wallet locked, never below 0)
  FOR rec IN SELECT p.user_id, p.seat FROM public.room_players p WHERE p.room_id = rid AND NOT (p.seat = ANY (winner_seats)) ORDER BY p.user_id LOOP
    SELECT coins INTO bal FROM public.wallets WHERE user_id = rec.user_id FOR UPDATE;
    -- a person who dropped pays a flat 20 (never more than the table level); everybody else pays the level
    paid := least(CASE WHEN rec.seat = ANY (dropped_seats) THEN least(20, lvl) ELSE lvl END, coalesce(bal, 0));
    IF paid > 0 THEN
      ins := NULL;
      INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
        VALUES (rec.user_id, -paid, 'rummy loss', 'rummy-loss:' || rid::text || ':' || rec.user_id::text)
        ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
      IF ins IS NOT NULL THEN UPDATE public.wallets SET coins = coins - paid WHERE user_id = rec.user_id; END IF;
    END IF;
  END LOOP;

  -- what the losers really paid (read back from the ledger, so a repeat call gives the same number)
  SELECT coalesce(-sum(amount), 0) INTO pot FROM public.coin_ledger WHERE reference LIKE 'rummy-loss:' || rid::text || ':%';

  -- platform fee: fee_pct % of the total stakes = (losers' payments + the winners' own stakes). The winners' own stake is the average stake of the losers.
  -- Integer arithmetic, rounded down. Never more than the losers paid.
  IF pot > 0 AND human_losers > 0 THEN
    fee := least(pot, (pot * (human_losers + human_winners) * fee_pct) / (human_losers * 100));
  ELSE
    fee := 0;
  END IF;
  gain := pot - fee;
  share := gain / human_winners;                 -- each winning person's GAIN (integer division, rounded down)
  house_take := pot - share * human_winners;     -- the fee plus any rounding dust: every coin the losers paid goes to somebody

  IF share > 0 THEN
    FOR rec IN SELECT p.user_id FROM public.room_players p WHERE p.room_id = rid AND p.seat = ANY (winner_seats) ORDER BY p.user_id LOOP
      PERFORM 1 FROM public.wallets WHERE user_id = rec.user_id FOR UPDATE;
      ins := NULL;
      INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
        VALUES (rec.user_id, share, 'rummy win', 'rummy-win:' || rid::text || ':' || rec.user_id::text)
        ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
      IF ins IS NOT NULL THEN UPDATE public.wallets SET coins = coins + share WHERE user_id = rec.user_id; END IF;
    END LOOP;
  END IF;

  -- the house account: ONE row per room (the unique reference makes a repeat call change nothing)
  IF house_take > 0 THEN
    ins := NULL;
    INSERT INTO public.house_ledger (amount, game, room_id, reason, reference)
      VALUES (house_take, 'rummy', rid, 'rummy platform fee', 'rummy-fee:' || rid::text)
      ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
    IF ins IS NOT NULL THEN UPDATE public.house_wallet SET coins = coins + house_take, updated_at = now() WHERE id = 1; END IF;
  END IF;

  RETURN coalesce((SELECT jsonb_object_agg(x.user_id::text, x.net) FROM (
    SELECT user_id, sum(amount)::integer AS net FROM public.coin_ledger
    WHERE reference LIKE 'rummy-loss:' || rid::text || ':%' OR reference LIKE 'rummy-win:' || rid::text || ':%' GROUP BY user_id) x), '{}'::jsonb);
END $function$;
REVOKE ALL ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[]) TO service_role;
