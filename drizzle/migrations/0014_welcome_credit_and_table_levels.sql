-- 0014: welcome credit = 100 coins, and a fixed list of table levels.
--
-- STATUS: NOT APPLIED. Review first, then apply in one transaction:  psql -1 -v ON_ERROR_STOP=1 -f drizzle/migrations/0014_welcome_credit_and_table_levels.sql
--
-- What it changes
--   1. credit_signup_bonus(): a new account gets exactly 100 coins, once. Ledger note: "welcome credit".
--   2. rooms_match_coins_check: match_coins may only be 100, 500, 1000, 3000, 10000, 20000 or 50000.
--   3. join_social_table(): the same seven levels in its own validation (this is the only change to that function).
-- What it does NOT touch
--   - Any wallet or coin_ledger row. Existing players keep their balances (the 100 coins already given are in place).
--   - Existing rooms, except step 2a. The rule is NOT VALID, so old rows are not re-checked when it is added. But Postgres checks a row
--     again whenever it is UPDATED, so 3 abandoned rooms that use other amounts (30000, 31000, 32000 coins; status "playing",
--     1 seat each, idle since 25 Nov) are first set to "finished" in step 2a. That is the only data change in this file;
--     no wallet, coin or game state is touched.
--   - join_coin_table() (old, no longer called by the app) and settle_table_coins() (old coin settlement, not called by anything).
--   - tournament_action(): it creates tables of 1000 coins, which is one of the seven levels.
--
-- Earlier changes applied to the live database by hand (their files are already in git, nothing else is missing):
--   0012_login_history.sql   login_history table, record_login() trigger on auth.users
--   0013_welcome_credit_100.sql   credit_signup_bonus() set to 100; this file replaces that function again (CREATE OR REPLACE, safe to run over it)
--
-- Keep the level list identical to TABLE_LEVELS in src/game/coin-policy.ts (a unit test compares them).
--
-- Rollback: restore the previous definitions from 0013 (welcome function), and
--   ALTER TABLE public.rooms DROP CONSTRAINT rooms_match_coins_check;
--   ALTER TABLE public.rooms ADD CONSTRAINT rooms_match_coins_check CHECK (match_coins >= 1000 AND match_coins <= 50000 AND match_coins % 1000 = 0);
--   then run 0009/0011 version of join_social_table (BETWEEN 1000 AND 50000 and coins%1000<>0).

-- 1) Welcome credit: 100 coins, once per account.
-- The ledger reference is unique per account, so a second run inserts nothing and then adds nothing to the wallet.
CREATE OR REPLACE FUNCTION public.credit_signup_bonus() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
  VALUES (NEW.user_id, 100, 'welcome credit', 'signup:' || NEW.user_id)
  ON CONFLICT (reference) DO NOTHING;
  IF FOUND THEN
    UPDATE public.wallets SET coins = coins + 100 WHERE user_id = NEW.user_id;
  END IF;
  RETURN NEW;
END $$;

-- 2a) The only data change: close the abandoned open rooms whose amount is not one of the seven levels.
--     (When this file was written: 3 rooms, 30000 / 31000 / 32000 coins, "playing", 1 seat each, no activity since 25 Nov.)
--     Without this, those rooms could never be updated again once the rule below exists (for example by Force close).
UPDATE public.rooms SET status = 'finished'
WHERE match_coins NOT IN (100, 500, 1000, 3000, 10000, 20000, 50000) AND status IN ('waiting', 'playing');

-- 2) Table levels on the rooms table. NOT VALID: rows that already exist are not re-checked when the rule is added.
ALTER TABLE public.rooms DROP CONSTRAINT rooms_match_coins_check;
ALTER TABLE public.rooms ADD CONSTRAINT rooms_match_coins_check CHECK (match_coins IN (100, 500, 1000, 3000, 10000, 20000, 50000)) NOT VALID;

-- 3) join_social_table: identical to the live function except for the table-level check
--    (was: coins NOT BETWEEN 1000 AND 50000 OR coins%1000<>0, now: coins NOT IN (100, 500, 1000, 3000, 10000, 20000, 50000)).
--    Same signature and owner, so existing grants (service_role only) stay in place.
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
IF room_code<>'' THEN SELECT * INTO r FROM public.rooms WHERE code=upper(room_code) FOR UPDATE; IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
ELSE
IF coalesce(bal,0)<coins THEN RAISE EXCEPTION 'Insufficient coins'; END IF;
IF room_kind='online' THEN
PERFORM pg_advisory_xact_lock(hashtext('social:'||deal_mode||':'||seats||':'||coins||':'||speed));
SELECT x.* INTO r FROM public.rooms x JOIN public.room_players p ON p.room_id=x.id WHERE p.user_id=uid AND x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.turn_seconds=speed AND x.status IN ('waiting','playing') ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE OF x;
IF r.id IS NOT NULL THEN RETURN r.id; END IF;
SELECT x.* INTO r FROM public.rooms x WHERE x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.turn_seconds=speed AND x.status='waiting' AND x.created_at>now()-interval '20 seconds' AND (SELECT count(*) FROM public.room_players WHERE room_id=x.id)<seats ORDER BY x.created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
END IF;
IF r.id IS NULL THEN INSERT INTO public.rooms(host_id,kind,mode,capacity,match_coins,turn_seconds) VALUES(uid,room_kind,deal_mode,seats,coins,speed) RETURNING * INTO r; END IF;
END IF;
IF EXISTS(SELECT 1 FROM public.room_players WHERE room_id=r.id AND user_id=uid) THEN RETURN r.id; END IF;
IF coalesce(bal,0)<r.match_coins THEN RAISE EXCEPTION 'Insufficient coins'; END IF;
IF r.status<>'waiting' THEN RAISE EXCEPTION 'Game already started'; END IF;
SELECT count(*) INTO n FROM public.room_players WHERE room_id=r.id; IF n>=r.capacity THEN RAISE EXCEPTION 'Room is full'; END IF;
INSERT INTO public.room_players(room_id,user_id,seat,display_name) VALUES(r.id,uid,n,pname); UPDATE public.rooms SET version=version+1 WHERE id=r.id; RETURN r.id;
END $function$;
