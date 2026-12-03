-- 0019: private friends rooms (Ludo King style): safer room codes, expiry, host hand-over, clear "Need X coins".
--
-- STATUS: NOT APPLIED. Review first, then apply in one transaction:
--   psql -1 -v ON_ERROR_STOP=1 -f drizzle/migrations/0019_private_rooms.sql
--   (or paste the whole file into the Supabase SQL Editor and run it)
--
-- What it changes
--   1. Room codes: 6 characters from ABCDEFGHJKLMNPQRSTUVWXYZ23456789 (no 0, O, 1 or I), unique among ACTIVE rooms
--      (waiting or playing). A finished room frees its code. Rooms that already exist keep the code they have.
--   2. rooms.last_active_at: when a waiting room last changed (a player joined or left). A friends room that is still waiting
--      after 30 minutes with no change, or is playing with no move for 30 minutes, is closed by expire_idle_rooms() and its code stops working.
--   3. join_social_table(): same as the live function (0014) except
--        - joining by code only finds FRIENDS rooms that are waiting or playing and not expired (never a public matchmaking room),
--        - the wallet message is "Need N coins" (N = the table level) instead of "Insufficient coins",
--        - a join marks the room active.
--      Seats are still capped on the server (a 7th player in a 6-seat room is refused) and by UNIQUE (room_id, seat).
--   4. leave_waiting_room(): a player leaves a room that has not started. Seats close up; if the host left, the next player becomes host;
--      if nobody is left the room is closed.
--   5. expire_idle_rooms(): closes idle friends rooms (see 2). The app calls it before every join.
--
-- What it does NOT change
--   Wallets, coins, ledger, games already in progress, public matchmaking ('online' rooms), tournaments, existing room codes.
--
-- Rollback: restore join_social_table() from 0014 and run
--   DROP FUNCTION public.leave_waiting_room(uuid, uuid); DROP FUNCTION public.expire_idle_rooms();
--   DROP INDEX public.rooms_active_code_key; ALTER TABLE public.rooms ADD CONSTRAINT rooms_code_key UNIQUE (code);
--   ALTER TABLE public.rooms ALTER COLUMN code SET DEFAULT upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
--   DROP FUNCTION public.new_room_code(); ALTER TABLE public.rooms DROP COLUMN last_active_at;

-- 1) Room codes without confusing characters, unique among active rooms.
ALTER TABLE public.rooms ADD COLUMN last_active_at timestamptz NOT NULL DEFAULT now();

CREATE FUNCTION public.new_room_code() RETURNS text LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text; i integer;
BEGIN
  LOOP
    c := '';
    FOR i IN 1..6 LOOP c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1); END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.rooms WHERE code = c AND status IN ('waiting', 'playing'));
  END LOOP;
  RETURN c;
END $$;
REVOKE ALL ON FUNCTION public.new_room_code() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.new_room_code() TO service_role;

ALTER TABLE public.rooms DROP CONSTRAINT rooms_code_key;
CREATE UNIQUE INDEX rooms_active_code_key ON public.rooms (code) WHERE status IN ('waiting', 'playing');
ALTER TABLE public.rooms ALTER COLUMN code SET DEFAULT public.new_room_code();

-- 2) Close idle friends rooms (30 minutes).
CREATE FUNCTION public.expire_idle_rooms() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  UPDATE public.rooms r SET status = 'finished', version = version + 1
  WHERE r.kind = 'friends'
    AND ((r.status = 'waiting' AND r.last_active_at < now() - interval '30 minutes')
      OR (r.status = 'playing' AND coalesce((SELECT g.updated_at FROM public.game_state g WHERE g.room_id = r.id), r.last_active_at) < now() - interval '30 minutes'));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.expire_idle_rooms() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_idle_rooms() TO service_role;

-- 3) join_social_table: the live version (0014) with three changes, marked CHANGED.
CREATE OR REPLACE FUNCTION public.join_social_table(uid uuid, room_code text, room_kind text, deal_mode integer, seats integer, coins integer, speed integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.rooms; n integer; pname text; bal integer; lim public.player_session_limits; played numeric;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF room_kind NOT IN ('online','friends') OR deal_mode NOT IN (1,2,3,101,201,300) OR seats NOT IN (2,4,6) OR coins NOT IN (100,500,1000,3000,10000,20000,50000) OR speed NOT IN (30,60) THEN RAISE EXCEPTION 'Choose a valid table.'; END IF;
IF EXISTS(SELECT 1 FROM public.player_restrictions WHERE user_id=uid AND suspended) THEN RAISE EXCEPTION 'Account suspended. Contact the administrator.'; END IF;
SELECT * INTO lim FROM public.player_session_limits WHERE user_id=uid;
IF lim.break_until>now() THEN RAISE EXCEPTION 'Your voluntary break is active.'; END IF;
SELECT coalesce(sum(extract(epoch FROM (least(coalesce(ended_at,last_seen_at),now())-greatest(started_at,date_trunc('day',now())))))/60,0) INTO played FROM public.player_session_history WHERE user_id=uid AND coalesce(ended_at,last_seen_at)>date_trunc('day',now());
IF played>=coalesce(lim.daily_minutes,120) THEN RAISE EXCEPTION 'Daily playtime limit reached.'; END IF;
SELECT display_name INTO pname FROM public.profiles WHERE id=uid; IF pname IS NULL THEN RAISE EXCEPTION 'Profile missing'; END IF;
SELECT w.coins INTO bal FROM public.wallets w WHERE user_id=uid;
IF room_code<>'' THEN
-- CHANGED: by code, only a friends room that is still active and not idle-expired (never a public matchmaking room).
SELECT * INTO r FROM public.rooms WHERE code=upper(room_code) AND kind='friends' AND status IN ('waiting','playing') AND NOT (status='waiting' AND last_active_at < now()-interval '30 minutes') FOR UPDATE;
IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found, ended or expired'; END IF;
ELSE
-- CHANGED: clear message with the amount.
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
-- CHANGED: clear message with the table level.
IF coalesce(bal,0)<r.match_coins THEN RAISE EXCEPTION 'Need % coins', r.match_coins; END IF;
IF r.status<>'waiting' THEN RAISE EXCEPTION 'Game already started'; END IF;
SELECT count(*) INTO n FROM public.room_players WHERE room_id=r.id; IF n>=r.capacity THEN RAISE EXCEPTION 'Room is full'; END IF;
-- CHANGED: a join also marks the room active (for the 30 minute idle rule).
INSERT INTO public.room_players(room_id,user_id,seat,display_name) VALUES(r.id,uid,n,pname); UPDATE public.rooms SET version=version+1,last_active_at=now() WHERE id=r.id; RETURN r.id;
END $function$;

-- 4) Leaving a room that has not started: seats close up, the host passes to the next player, an empty room is closed.
--    Returns 'left', 'host_changed', 'closed' or 'started' (the game already began: the normal forfeit path applies instead).
CREATE FUNCTION public.leave_waiting_room(uid uuid, rid uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.rooms; s integer; next_host uuid; result text := 'left';
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO r FROM public.rooms WHERE id = rid FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF r.status <> 'waiting' THEN RETURN 'started'; END IF;
  SELECT seat INTO s FROM public.room_players WHERE room_id = rid AND user_id = uid;
  IF s IS NULL THEN RAISE EXCEPTION 'Not a room member.'; END IF;
  DELETE FROM public.room_players WHERE room_id = rid AND user_id = uid;
  -- Close the gap without ever having two players on one seat (UNIQUE room_id, seat): park the later seats on negative numbers first.
  UPDATE public.room_players SET seat = -seat WHERE room_id = rid AND seat > s;
  UPDATE public.room_players SET seat = -seat - 1 WHERE room_id = rid AND seat < 0;
  SELECT user_id INTO next_host FROM public.room_players WHERE room_id = rid ORDER BY seat LIMIT 1;
  IF next_host IS NULL THEN
    UPDATE public.rooms SET status = 'finished', version = version + 1, last_active_at = now() WHERE id = rid;
    RETURN 'closed';
  END IF;
  IF r.host_id = uid THEN
    UPDATE public.rooms SET host_id = next_host WHERE id = rid;
    result := 'host_changed';
  END IF;
  UPDATE public.rooms SET version = version + 1, last_active_at = now() WHERE id = rid;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.leave_waiting_room(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leave_waiting_room(uuid, uuid) TO service_role;
