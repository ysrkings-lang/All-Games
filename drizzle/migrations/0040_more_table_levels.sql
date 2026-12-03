-- 0040: ADD the Rummy table levels 300, 400, 2000, 4000 and 5000 coins (on top of 0039). Every level of 0039 stays.
-- Table levels after this: 5, 10, 20, 25, 50, 100, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000.
-- NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor (after 0039, which is already applied).
-- The code list TABLE_LEVELS in src/game/coin-policy.ts is the same (a test reads this file and fails if they differ).
--   1. rooms_match_coins_check accepts the five new levels as well (NOT VALID: it checks new rows only, old rooms are untouched).
--   2. join_social_table is the 0027 version with only the level list changed (the same function 0039 used).
-- Until this runs the database refuses the 300, 400, 2000, 4000 and 5000 tables ("Choose a valid table.").
-- Nothing is closed, nothing is deleted and no wallet is touched, so it is safe to run while people are playing.
-- Rollback: put the 0039 list back in rooms_match_coins_check and in join_social_table (close any open table at one of the five levels first).

-- 1) the rule
ALTER TABLE public.rooms DROP CONSTRAINT IF EXISTS rooms_match_coins_check;
ALTER TABLE public.rooms ADD CONSTRAINT rooms_match_coins_check CHECK (match_coins IN (5, 10, 20, 25, 50, 100, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000)) NOT VALID;

-- 2) table join with the new levels (0027 version, only the level list changed)
CREATE OR REPLACE FUNCTION public.join_social_table(uid uuid, room_code text, room_kind text, deal_mode integer, seats integer, coins integer, speed integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.rooms; n integer; pname text; bal integer; lim public.player_session_limits; played numeric;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF room_kind NOT IN ('online','friends') OR deal_mode NOT IN (1,2,3,101,201,300) OR seats NOT IN (2,4,6) OR coins NOT IN (5,10,20,25,50,100,300,400,500,1000,2000,3000,4000,5000,10000,20000,50000) OR speed NOT IN (30,60) THEN RAISE EXCEPTION 'Choose a valid table.'; END IF;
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
