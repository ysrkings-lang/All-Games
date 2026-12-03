-- 0037: analytics events, sessions, monitoring tables, fraud flags. NOT applied by the assistant (apply in the Supabase SQL editor).
-- Independent of 0035 / 0036 (it only needs the tables from the older migrations and the has_role() function).
--
--  * Everything here is ADMIN ONLY: row level security is on every table, the only policy is "admin may read", and nothing is granted to the browser for writing.
--  * Events are written by the server (service role) and by TRIGGERS on the game tables, so one action writes one event.
--    Every trigger swallows its own errors: it can never block a game or a sign-in.
--  * No raw IP address or device id is stored, only salted hashes made by the server.
--  * Virtual coins (coin_ledger) and Indian rupee payments (payment_requests, withdrawal_requests) are never summed together by anything here.
--  * Rollback: DROP the tables / functions / triggers created here (nothing else depends on them).

-- ---------- events and sessions ----------
CREATE TABLE public.app_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  event text NOT NULL CHECK (event IN ('login', 'game_start', 'game_end', 'session_start', 'session_end', 'error', 'fast_move')),
  game text CHECK (game IS NULL OR game IN ('rummy', 'teenpatti', 'aviator', 'roulette')),
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_events_event_created ON public.app_events (event, created_at);
CREATE INDEX app_events_user_created ON public.app_events (user_id, created_at);

CREATE TABLE public.app_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ip_hash text,
  device_hash text
);
CREATE INDEX app_sessions_open ON public.app_sessions (last_seen_at) WHERE ended_at IS NULL;
CREATE INDEX app_sessions_user ON public.app_sessions (user_id, started_at DESC);

-- hashed IP + hashed device per player (fraud rules 1 and 5)
CREATE TABLE public.login_devices (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ip_hash text NOT NULL,
  device_hash text NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  seen_count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, ip_hash, device_hash)
);
CREATE INDEX login_devices_device ON public.login_devices (device_hash, last_seen);
CREATE INDEX login_devices_ip ON public.login_devices (ip_hash, last_seen);

-- one row per minute, written by the worker (peak concurrent players)
CREATE TABLE public.presence_samples (at timestamptz PRIMARY KEY, online integer NOT NULL, in_game integer NOT NULL DEFAULT 0);

-- events older than 180 days are rolled up into this table and deleted
CREATE TABLE public.daily_stats (
  day date NOT NULL, event text NOT NULL, game text NOT NULL DEFAULT '', events bigint NOT NULL, users bigint NOT NULL,
  PRIMARY KEY (day, event, game)
);

-- ---------- monitoring ----------
CREATE TABLE public.app_errors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL DEFAULT 'server' CHECK (kind IN ('server', 'worker', 'client')),
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('error', 'warn')),
  source text NOT NULL CHECK (char_length(source) <= 200),           -- route or server function
  user_hash text,                                                      -- hashed, never the id itself
  message text NOT NULL CHECK (char_length(message) <= 500),
  stack text CHECK (stack IS NULL OR char_length(stack) <= 2000),
  solved boolean NOT NULL DEFAULT false, solved_by uuid, solved_at timestamptz
);
CREATE INDEX app_errors_created ON public.app_errors (created_at DESC);
CREATE INDEX app_errors_open ON public.app_errors (solved, created_at DESC);

CREATE TABLE public.worker_runs (
  task text PRIMARY KEY, last_run_at timestamptz, last_ok_at timestamptz, last_error text,
  fail_streak integer NOT NULL DEFAULT 0, runs bigint NOT NULL DEFAULT 0, fails bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- fraud (flags only: nobody is banned automatically) ----------
CREATE TABLE public.fraud_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule smallint NOT NULL CHECK (rule BETWEEN 1 AND 5),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  other_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (char_length(reason) <= 300),
  evidence jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ok', 'suspicious', 'ban')),
  dedupe_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid, reviewed_at timestamptz, review_note text
);
CREATE INDEX fraud_flags_status ON public.fraud_flags (status, created_at DESC);

-- ---------- row level security: admin read only ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['app_events', 'app_sessions', 'login_devices', 'presence_samples', 'daily_stats', 'app_errors', 'worker_runs', 'fraud_flags'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY admin_read ON public.%I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;

-- ---------- event triggers (one action, one event; never block the game) ----------
CREATE FUNCTION public.ev_rummy_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'playing' THEN
    INSERT INTO public.app_events(user_id, event, game, meta)
      SELECT rp.user_id, 'game_start', 'rummy', jsonb_build_object('room', NEW.id, 'mode', NEW.mode, 'kind', NEW.kind) FROM public.room_players rp WHERE rp.room_id = NEW.id;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE TRIGGER ev_rummy_start AFTER UPDATE OF status ON public.rooms FOR EACH ROW EXECUTE FUNCTION public.ev_rummy_start();

CREATE FUNCTION public.ev_rummy_end() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.app_events(user_id, event, game, meta)
    VALUES (NEW.user_id, 'game_end', 'rummy', jsonb_build_object('room', NEW.room_id, 'result', NEW.result, 'outcome', CASE WHEN NEW.result = 'Left' THEN 'abandoned' ELSE 'completed' END, 'seconds', NEW.duration_seconds));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE TRIGGER ev_rummy_end AFTER INSERT ON public.game_result_statements FOR EACH ROW EXECUTE FUNCTION public.ev_rummy_end();

CREATE FUNCTION public.ev_tp_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN INSERT INTO public.app_events(user_id, event, game, meta) VALUES (NEW.user_id, 'game_start', 'teenpatti', jsonb_build_object('round', NEW.round_id)); END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE TRIGGER ev_tp_start AFTER INSERT ON public.tp_hands FOR EACH ROW EXECUTE FUNCTION public.ev_tp_start();
CREATE FUNCTION public.ev_tp_end() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('finished', 'cancelled') THEN
    INSERT INTO public.app_events(user_id, event, game, meta)
      SELECT h.user_id, 'game_end', 'teenpatti', jsonb_build_object('round', NEW.id, 'outcome', CASE WHEN NEW.status = 'finished' THEN 'completed' ELSE 'abandoned' END, 'won', h.user_id = NEW.winner_user_id)
        FROM public.tp_hands h WHERE h.round_id = NEW.id AND h.user_id IS NOT NULL;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE TRIGGER ev_tp_end AFTER UPDATE OF status ON public.tp_rounds FOR EACH ROW EXECUTE FUNCTION public.ev_tp_end();

-- Aviator and Roulette tables come from migrations 0025 / 0026: the triggers are created only if those tables exist.
CREATE FUNCTION public.ev_av_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT NEW.is_bot AND NEW.user_id IS NOT NULL THEN INSERT INTO public.app_events(user_id, event, game, meta) VALUES (NEW.user_id, 'game_start', 'aviator', jsonb_build_object('round', NEW.round_id)); END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE FUNCTION public.ev_av_end() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'active' AND NEW.status <> 'active' AND NOT NEW.is_bot AND NEW.user_id IS NOT NULL THEN
    INSERT INTO public.app_events(user_id, event, game, meta) VALUES (NEW.user_id, 'game_end', 'aviator', jsonb_build_object('round', NEW.round_id, 'outcome', CASE WHEN NEW.status = 'cancelled' THEN 'abandoned' ELSE 'completed' END, 'won', NEW.status = 'cashed_out'));
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE FUNCTION public.ev_rl_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.app_events(user_id, event, game, meta) VALUES (NEW.user_id, 'game_start', 'roulette', '{}');
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE FUNCTION public.ev_rl_end() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.app_events(user_id, event, game, meta) VALUES (NEW.user_id, 'game_end', 'roulette', jsonb_build_object('round', NEW.round_id, 'outcome', 'completed', 'won', NEW.payout > NEW.stake));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
DO $$
BEGIN
  IF to_regclass('public.av_bets') IS NOT NULL THEN
    CREATE TRIGGER ev_av_start AFTER INSERT ON public.av_bets FOR EACH ROW EXECUTE FUNCTION public.ev_av_start();
    CREATE TRIGGER ev_av_end AFTER UPDATE OF status ON public.av_bets FOR EACH ROW EXECUTE FUNCTION public.ev_av_end();
  END IF;
  IF to_regclass('public.rl_sessions') IS NOT NULL THEN CREATE TRIGGER ev_rl_start AFTER INSERT ON public.rl_sessions FOR EACH ROW EXECUTE FUNCTION public.ev_rl_start(); END IF;
  IF to_regclass('public.rl_settlements') IS NOT NULL THEN CREATE TRIGGER ev_rl_end AFTER INSERT ON public.rl_settlements FOR EACH ROW EXECUTE FUNCTION public.ev_rl_end(); END IF;
END $$;

-- ---------- worker jobs (service role only) ----------
-- Close sessions that were quiet for 5 minutes: ended_at = the last time we saw them, and ONE session_end event per session.
CREATE FUNCTION public.analytics_close_sessions() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  WITH closed AS (
    UPDATE public.app_sessions SET ended_at = last_seen_at WHERE ended_at IS NULL AND last_seen_at < now() - interval '5 minutes'
    RETURNING id, user_id, started_at, last_seen_at)
  INSERT INTO public.app_events(user_id, event, meta, created_at)
    SELECT user_id, 'session_end', jsonb_build_object('session', id, 'seconds', greatest(0, extract(epoch FROM last_seen_at - started_at))::integer), last_seen_at FROM closed;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
-- One sample per minute: how many people are on the site now.
CREATE FUNCTION public.analytics_sample_presence() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o integer; g integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT count(DISTINCT user_id) INTO o FROM public.app_sessions WHERE ended_at IS NULL AND last_seen_at > now() - interval '2 minutes';
  SELECT count(DISTINCT rp.user_id) INTO g FROM public.room_players rp JOIN public.rooms r ON r.id = rp.room_id WHERE r.status = 'playing';
  INSERT INTO public.presence_samples(at, online, in_game) VALUES (date_trunc('minute', now()), coalesce(o, 0), coalesce(g, 0)) ON CONFLICT (at) DO NOTHING;
  DELETE FROM public.presence_samples WHERE at < now() - interval '400 days';
END $$;
-- Peak concurrent players per day (from the samples).
CREATE FUNCTION public.analytics_presence_peaks(p_from timestamptz, p_to timestamptz) RETURNS TABLE (day date, peak integer, peak_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT DISTINCT ON (d) d AS day, online AS peak, at AS peak_at FROM (SELECT (at AT TIME ZONE 'UTC')::date AS d, online, at FROM public.presence_samples WHERE at >= p_from AND at < p_to) s ORDER BY d, online DESC, at
$$;
-- Retention: whole days older than p_days are summed into daily_stats, then deleted (one transaction).
CREATE FUNCTION public.analytics_rollup(p_days integer DEFAULT 180) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cutoff timestamptz; n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  cutoff := date_trunc('day', now() AT TIME ZONE 'UTC' - make_interval(days => p_days)) AT TIME ZONE 'UTC';
  INSERT INTO public.daily_stats(day, event, game, events, users)
    SELECT (created_at AT TIME ZONE 'UTC')::date, event, coalesce(game, ''), count(*), count(DISTINCT user_id) FROM public.app_events WHERE created_at < cutoff GROUP BY 1, 2, 3
  ON CONFLICT (day, event, game) DO UPDATE SET events = public.daily_stats.events + EXCLUDED.events, users = greatest(public.daily_stats.users, EXCLUDED.users);
  DELETE FROM public.app_events WHERE created_at < cutoff;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['analytics_close_sessions()', 'analytics_sample_presence()', 'analytics_presence_peaks(timestamptz,timestamptz)', 'analytics_rollup(integer)',
    'ev_rummy_start()', 'ev_rummy_end()', 'ev_tp_start()', 'ev_tp_end()', 'ev_av_start()', 'ev_av_end()', 'ev_rl_start()', 'ev_rl_end()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
