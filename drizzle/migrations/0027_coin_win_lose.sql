-- 0027: free-coin win / lose on Rummy tables, plus a 25-coin table.  NOT APPLIED by Claude: review it, then run it in the Supabase SQL editor.
-- Coins are free play coins (deposits and withdrawals are switched off in the code), so this only moves coins between players.
--   1. rooms_match_coins_check and join_social_table accept the new 25-coin level (the code list TABLE_LEVELS in src/game/coin-policy.ts is the same).
--   2. settle_rummy_coins(rid, winner_seats, seat_count): called by the server (service_role only) once a match is over.
--        - every losing HUMAN seat pays the table level (never more than the balance: the balance cannot go below 0), ledger 'rummy-loss:<rid>:<user>'
--        - the pot = what the human losers actually paid + the table level for every losing COMPUTER seat
--        - each winning seat gets an equal share of the pot; winning HUMANS are credited, ledger 'rummy-win:<rid>:<user>'
--          (a computer winner receives its share: it simply disappears, nobody is paid)
--        - a player who left mid-match is a losing seat, so he pays the level too
--        - wallets are locked FOR UPDATE; unique ledger references make a second call change nothing
--        - chip tables and tournament tables are skipped (they have their own rules)
--      It returns {"<user id>": net coins this match} read from the ledger, so repeating the call returns the same answer.
-- Rollback: DROP FUNCTION public.settle_rummy_coins(uuid, integer[], integer); put the 0014/0019 list (without 25) back in the check and in join_social_table.

-- 1) the 25-coin level
ALTER TABLE public.rooms DROP CONSTRAINT IF EXISTS rooms_match_coins_check;
ALTER TABLE public.rooms ADD CONSTRAINT rooms_match_coins_check CHECK (match_coins IN (25, 100, 500, 1000, 3000, 10000, 20000, 50000)) NOT VALID;

-- table join with the 25 level (0019 version, only the level list changed)
CREATE OR REPLACE FUNCTION public.join_social_table(uid uuid, room_code text, room_kind text, deal_mode integer, seats integer, coins integer, speed integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.rooms; n integer; pname text; bal integer; lim public.player_session_limits; played numeric;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF room_kind NOT IN ('online','friends') OR deal_mode NOT IN (1,2,3,101,201,300) OR seats NOT IN (2,4,6) OR coins NOT IN (25,100,500,1000,3000,10000,20000,50000) OR speed NOT IN (30,60) THEN RAISE EXCEPTION 'Choose a valid table.'; END IF;
IF EXISTS(SELECT 1 FROM public.player_restrictions WHERE user_id=uid AND suspended) THEN RAISE EXCEPTION 'Account suspended. Contact the administrator.'; END IF;
SELECT * INTO lim FROM public.player_session_limits WHERE user_id=uid;
IF lim.break_until>now() THEN RAISE EXCEPTION 'Your voluntary break is active.'; END IF;
SELECT coalesce(sum(extract(epoch FROM (least(coalesce(ended_at,last_seen_at),now())-greatest(started_at,date_trunc('day',now())))))/60,0) INTO played FROM public.player_session_history WHERE user_id=uid AND coalesce(ended_at,last_seen_at)>date_trunc('day',now());
IF played>=coalesce(lim.daily_minutes,120) THEN RAISE EXCEPTION 'Daily playtime limit reached.'; END IF;
SELECT display_name INTO pname FROM public.profiles WHERE id=uid; IF pname IS NULL THEN RAISE EXCEPTION 'Profile missing'; END IF;
SELECT w.coins INTO bal FROM public.wallets w WHERE user_id=uid;
IF room_code<>'' THEN
-- (from 0019) CHANGED: by code, only a friends room that is still active and not idle-expired (never a public matchmaking room).
SELECT * INTO r FROM public.rooms WHERE code=upper(room_code) AND kind='friends' AND status IN ('waiting','playing') AND NOT (status='waiting' AND last_active_at < now()-interval '30 minutes') FOR UPDATE;
IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found, ended or expired'; END IF;
ELSE
-- (from 0019) CHANGED: clear message with the amount.
IF coalesce(bal,0)<coins THEN RAISE EXCEPTION 'Need % coins', coins; END IF;
IF room_kind='online' THEN
PERFORM pg_advisory_xact_lock(hashtext('social:'||deal_mode||':'||seats||':'||coins||':'||speed));
SELECT x.* INTO r FROM public.rooms x JOIN public.room_players p ON p.room_id=x.id WHERE p.user_id=uid AND x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.turn_seconds=speed AND x.status IN ('waiting','playing') ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE OF x;
IF r.id IS NOT NULL THEN RETURN r.id; END IF;
SELECT x.* INTO r FROM public.rooms x WHERE x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.turn_seconds=speed AND x.status='waiting' AND x.created_at>now()-interval '20 seconds' AND (SELECT count(*) FROM public.room_players WHERE room_id=x.id)<seats ORDER BY x.created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
END IF;
IF r.id IS NULL THEN INSERT INTO public.rooms(host_id,kind,mode,capacity,match_coins,turn_seconds) VALUES(uid,room_kind,deal_mode,seats,coins,speed) RETURNING * INTO r; END IF;
END IF;
IF EXISTS(SELECT 1 FROM public.room_players WHERE room_id=r.id AND user_id=uid) THEN RETURN r.id; END IF;
-- (from 0019) CHANGED: clear message with the table level.
IF coalesce(bal,0)<r.match_coins THEN RAISE EXCEPTION 'Need % coins', r.match_coins; END IF;
IF r.status<>'waiting' THEN RAISE EXCEPTION 'Game already started'; END IF;
SELECT count(*) INTO n FROM public.room_players WHERE room_id=r.id; IF n>=r.capacity THEN RAISE EXCEPTION 'Room is full'; END IF;
-- (from 0019) CHANGED: a join also marks the room active (for the 30 minute idle rule).
INSERT INTO public.room_players(room_id,user_id,seat,display_name) VALUES(r.id,uid,n,pname); UPDATE public.rooms SET version=version+1,last_active_at=now() WHERE id=r.id; RETURN r.id;
END $function$;

-- 2) settlement
CREATE OR REPLACE FUNCTION public.settle_rummy_coins(rid uuid, winner_seats integer[], seat_count integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  lvl integer; wcount integer; humans integer; human_losers integer := 0; bot_losers integer; pot integer; share integer;
  rec record; bal integer; paid integer; ins uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  -- one settlement at a time per room (also serialises a second, repeated call behind the first)
  SELECT match_coins INTO lvl FROM public.rooms WHERE id = rid FOR UPDATE;
  IF lvl IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_matches WHERE room_id = rid) OR EXISTS (SELECT 1 FROM public.virtual_sessions WHERE room_id = rid) THEN
    RETURN '{}'::jsonb;
  END IF;
  wcount := coalesce(array_length(winner_seats, 1), 0);
  IF wcount = 0 OR seat_count < 2 OR wcount >= seat_count THEN RETURN '{}'::jsonb; END IF;

  -- losing humans pay the level (stable order, wallet locked, never below 0)
  FOR rec IN SELECT p.user_id FROM public.room_players p WHERE p.room_id = rid AND NOT (p.seat = ANY (winner_seats)) ORDER BY p.user_id LOOP
    human_losers := human_losers + 1;
    SELECT coins INTO bal FROM public.wallets WHERE user_id = rec.user_id FOR UPDATE;
    paid := least(lvl, coalesce(bal, 0));
    IF paid > 0 THEN
      ins := NULL;
      INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
        VALUES (rec.user_id, -paid, 'rummy loss', 'rummy-loss:' || rid::text || ':' || rec.user_id::text)
        ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
      IF ins IS NOT NULL THEN UPDATE public.wallets SET coins = coins - paid WHERE user_id = rec.user_id; END IF;
    END IF;
  END LOOP;

  -- the pot: what the humans really paid (read back from the ledger) + the level for every losing computer seat
  SELECT count(*) INTO humans FROM public.room_players WHERE room_id = rid;
  bot_losers := greatest(0, (seat_count - wcount) - human_losers);
  SELECT coalesce(-sum(amount), 0) + lvl * bot_losers INTO pot FROM public.coin_ledger WHERE reference LIKE 'rummy-loss:' || rid::text || ':%';
  share := pot / wcount;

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
REVOKE ALL ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer) TO service_role;
