-- 0043: REMOVE the daily playtime limit for Rummy (it was 120 minutes a day unless the player changed it; message "Daily playtime limit reached.").
-- NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor.
-- Only join_social_table changes: it is the 0040 version with the two playtime lines taken out (the "played minutes today" sum and the check).
-- Everything else stays exactly as before: the same 17 table levels, the suspended-account check, the player's own voluntary break
-- ("Your voluntary break is active."), the coin checks, the 20 second matching window and the 30 minute idle rule for friends rooms.
-- Nothing is closed, nothing is deleted and no wallet or setting is touched, so it is safe to run while people are playing.
-- Rollback: run the join_social_table definition from 0040_more_table_levels.sql again.

CREATE OR REPLACE FUNCTION public.join_social_table(uid uuid, room_code text, room_kind text, deal_mode integer, seats integer, coins integer, speed integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.rooms; n integer; pname text; bal integer; lim public.player_session_limits;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF room_kind NOT IN ('online','friends') OR deal_mode NOT IN (1,2,3,101,201,300) OR seats NOT IN (2,4,6) OR coins NOT IN (5,10,20,25,50,100,300,400,500,1000,2000,3000,4000,5000,10000,20000,50000) OR speed NOT IN (30,60) THEN RAISE EXCEPTION 'Choose a valid table.'; END IF;
IF EXISTS(SELECT 1 FROM public.player_restrictions WHERE user_id=uid AND suspended) THEN RAISE EXCEPTION 'Account suspended. Contact the administrator.'; END IF;
SELECT * INTO lim FROM public.player_session_limits WHERE user_id=uid;
IF lim.break_until>now() THEN RAISE EXCEPTION 'Your voluntary break is active.'; END IF;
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
