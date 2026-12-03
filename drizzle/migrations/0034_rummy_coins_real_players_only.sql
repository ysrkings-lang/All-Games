-- 0034: Rummy coins move ONLY between real players. NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor. Replaces settle_rummy_coins (0027).
--   Owner's rule: at a 25-coin table with two players, the loser loses 25 and the other PERSON receives it.
--   Before: computer seats also "paid" the level into the pot, so beating computers made new coins, and a computer winner made coins disappear.
--   Now:
--     * only real people (people with a seat in the room) pay or receive coins; a computer neither pays nor wins;
--     * every losing person pays the table level (never more than their balance), the winning person(s) share what was paid;
--     * if the winner is a computer, or there is no losing person, NOTHING moves;
--     * a person who DROPS (gives up a deal by choice) pays a flat 20 coins at every table level (never more than the level or the balance), not the full level;
--     * a person who leaves mid-match is a loser who pays the full level, as before; leaving a table of computers only costs nothing;
--     * wallets are locked FOR UPDATE, one ledger row per person and match ('rummy-loss:<room>:<user>' / 'rummy-win:<room>:<user>'), so a repeat changes nothing.
-- The function gets a 4th argument (dropped_seats, default none), so the old 3-argument version is dropped first (two versions would make every call ambiguous).
-- Rollback: DROP the 4-argument function and re-run the 3-argument one from 0027.

DROP FUNCTION IF EXISTS public.settle_rummy_coins(uuid, integer[], integer);

CREATE OR REPLACE FUNCTION public.settle_rummy_coins(rid uuid, winner_seats integer[], seat_count integer, dropped_seats integer[] DEFAULT '{}')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  lvl integer; wcount integer; human_winners integer; pot integer; share integer;
  rec record; bal integer; paid integer; ins uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT match_coins INTO lvl FROM public.rooms WHERE id = rid FOR UPDATE;      -- one settlement at a time per room
  IF lvl IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_matches WHERE room_id = rid) OR EXISTS (SELECT 1 FROM public.virtual_sessions WHERE room_id = rid) THEN
    RETURN '{}'::jsonb;
  END IF;
  wcount := coalesce(array_length(winner_seats, 1), 0);
  IF wcount = 0 OR seat_count < 2 OR wcount >= seat_count THEN RETURN '{}'::jsonb; END IF;

  -- real winners only: when the winner is a computer nobody is charged
  SELECT count(*) INTO human_winners FROM public.room_players p WHERE p.room_id = rid AND p.seat = ANY (winner_seats);
  IF human_winners = 0 THEN RETURN '{}'::jsonb; END IF;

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

  -- the pot is exactly what people really paid (read back from the ledger); the winning people share it
  SELECT coalesce(-sum(amount), 0) INTO pot FROM public.coin_ledger WHERE reference LIKE 'rummy-loss:' || rid::text || ':%';
  share := pot / human_winners;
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

  RETURN coalesce((SELECT jsonb_object_agg(x.user_id::text, x.net) FROM (
    SELECT user_id, sum(amount)::integer AS net FROM public.coin_ledger
    WHERE reference LIKE 'rummy-loss:' || rid::text || ':%' OR reference LIKE 'rummy-win:' || rid::text || ':%' GROUP BY user_id) x), '{}'::jsonb);
END $function$;
REVOKE ALL ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[]) TO service_role;
