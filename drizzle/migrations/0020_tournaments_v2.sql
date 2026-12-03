-- 0020: admin-run, scheduled tournaments with a coin prize (there is NO entry fee, ever).
--
-- STATUS: NOT APPLIED. Review first, then apply in one transaction:
--   psql -1 -v ON_ERROR_STOP=1 -f drizzle/migrations/0020_tournaments_v2.sql
--   (or paste the whole file into the Supabase SQL Editor and run it)
--
-- What it changes
--   1. social_tournaments gets: v2 flag, game mode, seats per table (2/4/6), turn speed, start time, registration close time,
--      prize_coins (admin-set, 0 to 100,000), "fill empty places with computers", winner name, finished time, and status 'cancelled'.
--      Sizes allowed: 4 (old tournaments), 8, 16, 32. Old tournaments keep working exactly as before.
--   2. tournament_entries can hold a computer player (user_id empty, bot_name set) and gets its own id; matches list their players in
--      `entries` (in seat order) and the winning entry in `winner_entry`, so a table can have 2, 4 or 6 players.
--   3. Admin functions (admin role checked inside, every change written to admin_audit):
--        tournament_admin_save  create or edit (edit only before the start time)      tournament_admin_cancel  cancel
--   4. Player functions: tournament_register, tournament_unregister (only while registration is open).
--   5. Server functions: tournament_start (at the start time: fill with computers or cancel, shuffle seats, build round 1, seat the people),
--      tournament_record_winner (the table winner advances; the next round is built when a round is complete; the final pays the prize once).
--   6. The prize: ONE coin_ledger row, reason 'tournament prize', reference 'tournament-prize:<tournament id>' (unique, so it can never be paid twice),
--      plus a wallet increase and an admin_audit row. A computer winner gets nothing.
--   7. The old advance_tournament_winner() trigger ignores the new tournaments; expire_idle_rooms() never closes a tournament table.
--
-- What it does NOT change
--   Wallets (other than the single prize), existing tournaments and their data, payments, withdrawals, customer IDs.
--   No entry fee exists: there is no fee column and no function accepts one (unknown settings are refused).
--
-- Rollback (only if no new-style tournament exists): drop the new functions, then
--   ALTER TABLE public.tournament_matches DROP COLUMN entries, DROP COLUMN winner_entry; and drop the added social_tournaments columns.
--   (Leave tournament_entries as it is: its new id column is harmless.)

-- 1) Tournament settings.
ALTER TABLE public.social_tournaments
  ADD COLUMN v2 boolean NOT NULL DEFAULT false,
  ADD COLUMN mode integer NOT NULL DEFAULT 1,
  ADD COLUMN seats_per_table integer NOT NULL DEFAULT 2,
  ADD COLUMN turn_seconds integer NOT NULL DEFAULT 30,
  ADD COLUMN starts_at timestamptz,
  ADD COLUMN registration_closes_at timestamptz,
  ADD COLUMN prize_coins integer NOT NULL DEFAULT 0,
  ADD COLUMN fill_with_computers boolean NOT NULL DEFAULT true,
  ADD COLUMN winner_name text,
  ADD COLUMN finished_at timestamptz,
  ADD COLUMN cancelled_reason text;
ALTER TABLE public.social_tournaments DROP CONSTRAINT IF EXISTS social_tournaments_capacity_check;
ALTER TABLE public.social_tournaments ADD CONSTRAINT social_tournaments_capacity_check CHECK (capacity IN (4, 8, 16, 32));
ALTER TABLE public.social_tournaments DROP CONSTRAINT IF EXISTS social_tournaments_status_check;
ALTER TABLE public.social_tournaments ADD CONSTRAINT social_tournaments_status_check CHECK (status IN ('registration', 'playing', 'finished', 'cancelled'));
ALTER TABLE public.social_tournaments ADD CONSTRAINT social_tournaments_prize_check CHECK (prize_coins BETWEEN 0 AND 100000);
ALTER TABLE public.social_tournaments ADD CONSTRAINT social_tournaments_mode_check CHECK (mode IN (1, 2, 3, 101, 201, 300));
ALTER TABLE public.social_tournaments ADD CONSTRAINT social_tournaments_seats_check CHECK (seats_per_table IN (2, 4, 6));
ALTER TABLE public.social_tournaments ADD CONSTRAINT social_tournaments_speed_check CHECK (turn_seconds IN (30, 60));
ALTER TABLE public.social_tournaments ADD CONSTRAINT social_tournaments_v2_start_check CHECK (NOT v2 OR starts_at IS NOT NULL);
DROP POLICY tournament_list ON public.social_tournaments;
CREATE POLICY tournament_list ON public.social_tournaments FOR SELECT TO authenticated USING (true);

-- 2) Entries can be computers; matches can have 2, 4 or 6 players.
ALTER TABLE public.tournament_entries ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(), ADD COLUMN bot_name text;
ALTER TABLE public.tournament_entries DROP CONSTRAINT tournament_entries_pkey;
ALTER TABLE public.tournament_entries ADD PRIMARY KEY (id);
ALTER TABLE public.tournament_entries ADD CONSTRAINT tournament_entries_user_key UNIQUE (tournament_id, user_id);
ALTER TABLE public.tournament_entries ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.tournament_entries ADD CONSTRAINT tournament_entries_who_check CHECK (user_id IS NOT NULL OR bot_name IS NOT NULL);
ALTER TABLE public.tournament_matches ADD COLUMN entries uuid[], ADD COLUMN winner_entry uuid;

-- 3) Old trigger: leave the new tournaments alone (their winners are recorded by tournament_record_winner).
CREATE OR REPLACE FUNCTION public.advance_tournament_winner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tm public.tournament_matches; next_room uuid;
BEGIN
IF NEW.result<>'Won' THEN RETURN NEW; END IF;
SELECT * INTO tm FROM public.tournament_matches WHERE room_id=NEW.room_id FOR UPDATE;
IF tm.room_id IS NULL OR tm.winner_id IS NOT NULL THEN RETURN NEW; END IF;
IF tm.entries IS NOT NULL THEN RETURN NEW; END IF; -- a new-style tournament table
UPDATE public.tournament_matches SET winner_id=NEW.user_id WHERE room_id=NEW.room_id;
UPDATE public.tournament_entries SET status='Eliminated' WHERE tournament_id=tm.tournament_id AND user_id IN (tm.player_a,tm.player_b) AND user_id<>NEW.user_id;
SELECT room_id INTO next_room FROM public.tournament_matches WHERE tournament_id=tm.tournament_id AND round=tm.round+1 AND slot=tm.slot/2 FOR UPDATE;
IF next_room IS NULL THEN UPDATE public.social_tournaments SET status='finished',winner_id=NEW.user_id WHERE id=tm.tournament_id; UPDATE public.tournament_entries SET status='Champion' WHERE tournament_id=tm.tournament_id AND user_id=NEW.user_id;
ELSE
IF tm.slot%2=0 THEN UPDATE public.tournament_matches SET player_a=NEW.user_id WHERE room_id=next_room; ELSE UPDATE public.tournament_matches SET player_b=NEW.user_id WHERE room_id=next_room; END IF;
END IF;RETURN NEW;END $$;

-- 4) Idle-room expiry (0019) must never close a tournament table.
CREATE OR REPLACE FUNCTION public.expire_idle_rooms() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  UPDATE public.rooms r SET status = 'finished', version = version + 1
  WHERE r.kind = 'friends'
    AND NOT EXISTS (SELECT 1 FROM public.tournament_matches tm WHERE tm.room_id = r.id)
    AND ((r.status = 'waiting' AND r.last_active_at < now() - interval '30 minutes')
      OR (r.status = 'playing' AND coalesce((SELECT g.updated_at FROM public.game_state g WHERE g.room_id = r.id), r.last_active_at) < now() - interval '30 minutes'));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- 5) Admin: create / edit before the start / cancel. Every change is written to admin_audit.
CREATE FUNCTION public.tournament_admin_save(actor uuid, payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tid uuid; t public.social_tournaments; ttl text; md integer; cap integer; seats integer; speed integer; starts timestamptz; closes timestamptz; prize integer; fill boolean; n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' OR NOT public.has_role(actor, 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  -- Only these settings exist. There is no entry fee: anything else (for example "entry_fee") is refused.
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE k NOT IN ('id','title','mode','capacity','seats_per_table','turn_seconds','starts_at','registration_closes_at','prize_coins','fill_with_computers')) THEN
    RAISE EXCEPTION 'Unknown tournament setting';
  END IF;
  ttl := btrim(payload->>'title'); md := (payload->>'mode')::integer; cap := (payload->>'capacity')::integer; seats := (payload->>'seats_per_table')::integer;
  speed := (payload->>'turn_seconds')::integer; starts := (payload->>'starts_at')::timestamptz; closes := nullif(payload->>'registration_closes_at', '')::timestamptz;
  prize := (payload->>'prize_coins')::integer; fill := (payload->>'fill_with_computers')::boolean;
  IF length(coalesce(ttl, '')) NOT BETWEEN 3 AND 60 THEN RAISE EXCEPTION 'The name must be 3 to 60 characters'; END IF;
  IF md IS NULL OR md NOT IN (1,2,3,101,201,300) THEN RAISE EXCEPTION 'Choose a game mode'; END IF;
  IF cap IS NULL OR cap NOT IN (8,16,32) THEN RAISE EXCEPTION 'Size must be 8, 16 or 32 players'; END IF;
  IF seats IS NULL OR seats NOT IN (2,4,6) THEN RAISE EXCEPTION 'Seats per table must be 2, 4 or 6'; END IF;
  IF speed IS NULL OR speed NOT IN (30,60) THEN RAISE EXCEPTION 'Turn speed must be 30 or 60 seconds'; END IF;
  IF prize IS NULL OR prize < 0 OR prize > 100000 THEN RAISE EXCEPTION 'The prize must be 0 to 100000 coins'; END IF;
  IF starts IS NULL OR starts <= now() THEN RAISE EXCEPTION 'The start time must be in the future'; END IF;
  IF closes IS NOT NULL AND closes > starts THEN RAISE EXCEPTION 'Registration must close at or before the start time'; END IF;
  IF fill IS NULL THEN RAISE EXCEPTION 'Choose whether computers fill empty places'; END IF;

  IF nullif(payload->>'id', '') IS NULL THEN
    INSERT INTO public.social_tournaments(host_id, title, capacity, v2, mode, seats_per_table, turn_seconds, starts_at, registration_closes_at, prize_coins, fill_with_computers)
      VALUES (actor, ttl, cap, true, md, seats, speed, starts, closes, prize, fill) RETURNING id INTO tid;
    INSERT INTO public.admin_audit(admin_id, action, details) VALUES (actor, 'tournament_create', jsonb_build_object('id', tid) || (payload - 'id'));
  ELSE
    tid := (payload->>'id')::uuid;
    SELECT * INTO t FROM public.social_tournaments WHERE id = tid FOR UPDATE;
    IF t.id IS NULL OR NOT t.v2 THEN RAISE EXCEPTION 'Tournament not found'; END IF;
    IF t.status <> 'registration' OR now() >= t.starts_at THEN RAISE EXCEPTION 'A tournament cannot be edited once it has started'; END IF;
    SELECT count(*) INTO n FROM public.tournament_entries WHERE tournament_id = tid;
    IF cap < n THEN RAISE EXCEPTION 'Already % players are registered: the size cannot be smaller', n; END IF;
    UPDATE public.social_tournaments SET title = ttl, mode = md, capacity = cap, seats_per_table = seats, turn_seconds = speed, starts_at = starts, registration_closes_at = closes, prize_coins = prize, fill_with_computers = fill WHERE id = tid;
    INSERT INTO public.admin_audit(admin_id, action, details) VALUES (actor, 'tournament_edit', jsonb_build_object('id', tid, 'before', jsonb_build_object('title', t.title, 'mode', t.mode, 'capacity', t.capacity, 'seats_per_table', t.seats_per_table, 'starts_at', t.starts_at, 'prize_coins', t.prize_coins)) || (payload - 'id'));
  END IF;
  RETURN tid;
END $$;

CREATE FUNCTION public.tournament_admin_cancel(actor uuid, tid uuid, reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.social_tournaments;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' OR NOT public.has_role(actor, 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  IF length(btrim(coalesce(reason, ''))) < 5 THEN RAISE EXCEPTION 'Give a reason (at least 5 characters)'; END IF;
  SELECT * INTO t FROM public.social_tournaments WHERE id = tid FOR UPDATE;
  IF t.id IS NULL OR NOT t.v2 THEN RAISE EXCEPTION 'Tournament not found'; END IF;
  IF t.status NOT IN ('registration', 'playing') THEN RAISE EXCEPTION 'Only a tournament that is open or running can be cancelled'; END IF;
  UPDATE public.rooms SET status = 'finished', version = version + 1 WHERE id IN (SELECT room_id FROM public.tournament_matches WHERE tournament_id = tid) AND status <> 'finished';
  UPDATE public.tournament_entries SET status = 'Cancelled' WHERE tournament_id = tid;
  UPDATE public.social_tournaments SET status = 'cancelled', cancelled_reason = btrim(reason), finished_at = now() WHERE id = tid;
  INSERT INTO public.admin_audit(admin_id, action, details) VALUES (actor, 'tournament_cancel', jsonb_build_object('id', tid, 'title', t.title, 'reason', btrim(reason), 'was', t.status));
END $$;

-- 6) Players: register / unregister while registration is open.
CREATE FUNCTION public.tournament_register(uid uuid, tid uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.social_tournaments; n integer; a text; s integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF EXISTS (SELECT 1 FROM public.player_restrictions WHERE user_id = uid AND suspended) OR EXISTS (SELECT 1 FROM public.player_session_limits WHERE user_id = uid AND break_until > now()) THEN RAISE EXCEPTION 'Your account cannot enter a tournament now'; END IF;
  SELECT * INTO t FROM public.social_tournaments WHERE id = tid FOR UPDATE;
  IF t.id IS NULL OR NOT t.v2 THEN RAISE EXCEPTION 'Tournament not found'; END IF;
  IF t.status <> 'registration' OR now() >= coalesce(t.registration_closes_at, t.starts_at) THEN RAISE EXCEPTION 'Registration is closed'; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_entries WHERE tournament_id = tid AND user_id = uid) THEN RETURN tid; END IF;
  SELECT count(*) INTO n FROM public.tournament_entries WHERE tournament_id = tid;
  IF n >= t.capacity THEN RAISE EXCEPTION 'Tournament full'; END IF;
  INSERT INTO public.player_aliases(user_id) VALUES (uid) ON CONFLICT DO NOTHING;
  SELECT alias INTO a FROM public.player_aliases WHERE user_id = uid;
  SELECT coalesce(max(seed), -1) + 1 INTO s FROM public.tournament_entries WHERE tournament_id = tid;
  INSERT INTO public.tournament_entries(tournament_id, user_id, alias, seed) VALUES (tid, uid, a, s);
  RETURN tid;
END $$;

CREATE FUNCTION public.tournament_unregister(uid uuid, tid uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.social_tournaments;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO t FROM public.social_tournaments WHERE id = tid FOR UPDATE;
  IF t.id IS NULL OR NOT t.v2 THEN RAISE EXCEPTION 'Tournament not found'; END IF;
  IF t.status <> 'registration' OR now() >= coalesce(t.registration_closes_at, t.starts_at) THEN RAISE EXCEPTION 'Registration is closed: you can no longer leave'; END IF;
  DELETE FROM public.tournament_entries WHERE tournament_id = tid AND user_id = uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not registered'; END IF;
  RETURN tid;
END $$;

-- 7) The bracket. Internal: builds one round (one room per table) and seats the people in it.
CREATE FUNCTION public.tournament_build_round(tid uuid, rnd integer, ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.social_tournaments; n integer := coalesce(array_length(ids, 1), 0); tables integer; base integer; extra integer; j integer; k integer; pos integer := 1; sz integer; slice uuid[]; rid uuid; e record;
BEGIN
  SELECT * INTO t FROM public.social_tournaments WHERE id = tid;
  -- As few tables as the seat limit allows, sizes as even as possible, bigger tables first (same rule as tableSizes() in src/game/tournament.ts).
  tables := ceil(n::numeric / t.seats_per_table)::integer; base := n / tables; extra := n % tables;
  FOR j IN 0..tables - 1 LOOP
    sz := base + CASE WHEN j < extra THEN 1 ELSE 0 END;
    slice := ids[pos:pos + sz - 1]; pos := pos + sz;
    INSERT INTO public.rooms(host_id, kind, mode, capacity, match_coins, turn_seconds) VALUES (t.host_id, 'friends', t.mode, t.seats_per_table, 100, t.turn_seconds) RETURNING id INTO rid;
    INSERT INTO public.tournament_matches(tournament_id, round, slot, room_id, entries) VALUES (tid, rnd, j, rid, slice);
    FOR k IN 1..sz LOOP
      SELECT user_id, alias INTO e FROM public.tournament_entries WHERE id = slice[k];
      IF e.user_id IS NOT NULL THEN INSERT INTO public.room_players(room_id, user_id, seat, display_name) VALUES (rid, e.user_id, k - 1, e.alias); END IF; -- seated by the server, no click needed
    END LOOP;
  END LOOP;
END $$;

-- At the start time: nobody registered -> cancel; too few and no computers allowed -> cancel; otherwise fill with computers, shuffle, build round 1.
CREATE FUNCTION public.tournament_start(tid uuid, bot_names text[]) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.social_tournaments; humans integer; need integer; i integer; nxt integer; ids uuid[];
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO t FROM public.social_tournaments WHERE id = tid FOR UPDATE;
  IF t.id IS NULL OR NOT t.v2 THEN RAISE EXCEPTION 'Tournament not found'; END IF;
  IF t.status <> 'registration' THEN RETURN t.status; END IF;
  IF now() < t.starts_at THEN RETURN 'early'; END IF;
  SELECT count(*) INTO humans FROM public.tournament_entries WHERE tournament_id = tid;
  need := t.capacity - humans;
  IF humans = 0 OR (need > 0 AND NOT t.fill_with_computers) THEN
    UPDATE public.tournament_entries SET status = 'Cancelled' WHERE tournament_id = tid;
    UPDATE public.social_tournaments SET status = 'cancelled', cancelled_reason = CASE WHEN humans = 0 THEN 'No players registered' ELSE 'Not enough players' END, finished_at = now() WHERE id = tid;
    INSERT INTO public.admin_audit(admin_id, action, details) VALUES (t.host_id, 'tournament_auto_cancel', jsonb_build_object('id', tid, 'registered', humans, 'needed', t.capacity));
    RETURN 'cancelled';
  END IF;
  IF need > 0 THEN
    IF coalesce(array_length(bot_names, 1), 0) < need THEN RAISE EXCEPTION 'Not enough computer names'; END IF;
    SELECT coalesce(max(seed), -1) + 1 INTO nxt FROM public.tournament_entries WHERE tournament_id = tid;
    FOR i IN 1..need LOOP INSERT INTO public.tournament_entries(tournament_id, user_id, alias, seed, bot_name) VALUES (tid, NULL, bot_names[i], nxt + i - 1, bot_names[i]); END LOOP;
  END IF;
  -- Random seating: park the old seeds on negative numbers first (seed is unique per tournament), then number everybody in random order.
  UPDATE public.tournament_entries SET seed = -seed - 1 WHERE tournament_id = tid;
  WITH o AS (SELECT id, row_number() OVER (ORDER BY random()) - 1 AS rn FROM public.tournament_entries WHERE tournament_id = tid)
  UPDATE public.tournament_entries e SET seed = o.rn FROM o WHERE e.id = o.id;
  UPDATE public.tournament_entries SET status = 'Playing' WHERE tournament_id = tid;
  UPDATE public.social_tournaments SET status = 'playing' WHERE id = tid;
  SELECT array_agg(id ORDER BY seed) INTO ids FROM public.tournament_entries WHERE tournament_id = tid;
  PERFORM public.tournament_build_round(tid, 1, ids);
  RETURN 'started';
END $$;

-- A table is finished: its winner advances. When the round is complete the next one is built; the final pays the prize ONCE.
CREATE FUNCTION public.tournament_record_winner(tid uuid, rnd integer, slot_no integer, winner uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t public.social_tournaments; tm public.tournament_matches; open_count integer; winners uuid[]; wuser uuid; wname text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO t FROM public.social_tournaments WHERE id = tid FOR UPDATE;
  IF t.id IS NULL OR NOT t.v2 THEN RAISE EXCEPTION 'Tournament not found'; END IF;
  IF t.status <> 'playing' THEN RETURN t.status; END IF;
  SELECT * INTO tm FROM public.tournament_matches WHERE tournament_id = tid AND round = rnd AND slot = slot_no FOR UPDATE;
  IF tm.room_id IS NULL THEN RAISE EXCEPTION 'Match not found'; END IF;
  IF tm.winner_entry IS NOT NULL THEN RETURN 'done'; END IF;
  IF NOT (winner = ANY (tm.entries)) THEN RAISE EXCEPTION 'The winner is not at this table'; END IF;
  UPDATE public.tournament_matches SET winner_entry = winner WHERE tournament_id = tid AND round = rnd AND slot = slot_no;
  UPDATE public.tournament_entries SET status = 'Eliminated' WHERE id = ANY (tm.entries) AND id <> winner;
  UPDATE public.rooms SET status = 'finished', version = version + 1 WHERE id = tm.room_id AND status <> 'finished';
  SELECT count(*) INTO open_count FROM public.tournament_matches WHERE tournament_id = tid AND round = rnd AND winner_entry IS NULL;
  IF open_count > 0 THEN RETURN 'waiting'; END IF;
  SELECT array_agg(winner_entry ORDER BY slot) INTO winners FROM public.tournament_matches WHERE tournament_id = tid AND round = rnd;
  IF array_length(winners, 1) = 1 THEN
    SELECT user_id, alias INTO wuser, wname FROM public.tournament_entries WHERE id = winners[1];
    UPDATE public.tournament_entries SET status = 'Champion' WHERE id = winners[1];
    UPDATE public.social_tournaments SET status = 'finished', winner_id = wuser, winner_name = wname, finished_at = now() WHERE id = tid;
    IF t.prize_coins > 0 AND wuser IS NOT NULL THEN
      -- The prize: one ledger row with a unique reference (a repeat inserts nothing and pays nothing), then the wallet.
      INSERT INTO public.coin_ledger(user_id, amount, reason, reference) VALUES (wuser, t.prize_coins, 'tournament prize', 'tournament-prize:' || tid) ON CONFLICT (reference) DO NOTHING;
      IF FOUND THEN
        UPDATE public.wallets SET coins = coins + t.prize_coins WHERE user_id = wuser;
        INSERT INTO public.admin_audit(admin_id, action, details) VALUES (t.host_id, 'tournament_prize', jsonb_build_object('tournament', tid, 'winner', wuser, 'coins', t.prize_coins));
      END IF;
    END IF;
    RETURN 'finished';
  END IF;
  PERFORM public.tournament_build_round(tid, rnd + 1, winners);
  RETURN 'next_round';
END $$;

-- 8) Who may call what: the server only (the browser has no access to any of these).
REVOKE ALL ON FUNCTION public.tournament_build_round(uuid, integer, uuid[]) FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'tournament_admin_save(uuid, jsonb)', 'tournament_admin_cancel(uuid, uuid, text)', 'tournament_register(uuid, uuid)', 'tournament_unregister(uuid, uuid)',
    'tournament_start(uuid, text[])', 'tournament_record_winner(uuid, integer, integer, uuid)', 'expire_idle_rooms()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
