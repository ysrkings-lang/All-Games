-- 0041: disconnect protection for Rummy, Teen Patti and Aviator. NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor.
--   1. player_heartbeats: one row per player and game (rummy / teenpatti / aviator). The browser pings every 5 s through the server function gameHeartbeat;
--      "offline" = a ping exists and the last one is older than 10 s. A player with NO row is never treated as offline (old behaviour), so seats set up by
--      scripts or tests are unaffected. Players cannot read or write it; only the server (service role) and admins (read).
--   2. disconnect_events: the log of every grace, auto-drop, auto-pack and auto cash-out (user, game, match/round/room reference, kind). A partial unique
--      index allows ONE 'grace' row per game, reference and player, so a grace can never be given twice in the same match / round.
--      disconnect_counts_7d: the events per player, game and kind over the last 7 days (admins only), for the fraud rules.
--   3. av_cashouts.kind also accepts 'offline'.
--   4. av_engine_tick: the 0025 function plus one loop. A live Aviator bet whose owner has been offline for 10 s is cashed out at the current multiplier
--      (whole coins, rounded down, once: only an 'active' bet is paid and the payout reference 'av-win:<bet>' is unique). Not after the crash moment.
-- Rummy (+45 s grace, then auto-drop) and Teen Patti (+30 s grace, then auto-pack) are decided in the application code; they need only tables 1 and 2.
-- Until this runs everything fails open: nobody is ever "offline", nothing is logged, the games behave exactly as before.
-- Rollback: DROP VIEW public.disconnect_counts_7d; DROP TABLE public.disconnect_events; DROP TABLE public.player_heartbeats; put the 0025 av_engine_tick back;
--           restore the av_cashouts kind check to ('manual','auto').

-- 1) heartbeats
CREATE TABLE IF NOT EXISTS public.player_heartbeats (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game text NOT NULL CHECK (game IN ('rummy', 'teenpatti', 'aviator')),
  ref text,
  last_heartbeat timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game)
);

-- 2) the disconnect log
CREATE TABLE IF NOT EXISTS public.disconnect_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game text NOT NULL CHECK (game IN ('rummy', 'teenpatti', 'aviator')),
  ref text,
  kind text NOT NULL CHECK (kind IN ('grace', 'auto_drop', 'auto_pack', 'auto_cashout')),
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS disconnect_grace_once ON public.disconnect_events (game, ref, user_id) WHERE kind = 'grace' AND ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS disconnect_events_user ON public.disconnect_events (user_id, created_at DESC);

ALTER TABLE public.player_heartbeats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disconnect_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.player_heartbeats, public.disconnect_events TO authenticated;
GRANT ALL ON public.player_heartbeats, public.disconnect_events TO service_role;
DROP POLICY IF EXISTS admin_read ON public.player_heartbeats;
DROP POLICY IF EXISTS admin_read ON public.disconnect_events;
CREATE POLICY admin_read ON public.player_heartbeats FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY admin_read ON public.disconnect_events FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE VIEW public.disconnect_counts_7d WITH (security_invoker = true) AS
  SELECT user_id, game, kind, count(*)::integer AS events, max(created_at) AS last_at
  FROM public.disconnect_events WHERE created_at > now() - interval '7 days' GROUP BY user_id, game, kind;
GRANT SELECT ON public.disconnect_counts_7d TO authenticated, service_role;

-- 3) the new cash-out kind
ALTER TABLE public.av_cashouts DROP CONSTRAINT IF EXISTS av_cashouts_kind_check;
ALTER TABLE public.av_cashouts ADD CONSTRAINT av_cashouts_kind_check CHECK (kind IN ('manual', 'auto', 'offline'));

-- 4) the Aviator engine tick (the 0025 function with the offline cash-out loop; grants from 0025 / 0030 are kept by CREATE OR REPLACE)
CREATE OR REPLACE FUNCTION public.av_engine_tick(p_wait boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r av_rounds; s av_seeds; v_now timestamptz; v_k constant double precision := 0.00007;
        v_client text; v_crash numeric; v_cur numeric; b record;
BEGIN
  IF p_wait THEN PERFORM pg_advisory_xact_lock(778899);
  ELSIF NOT pg_try_advisory_xact_lock(778899) THEN RETURN; END IF;
  v_now := clock_timestamp();

  SELECT * INTO r FROM av_rounds ORDER BY id DESC LIMIT 1;
  IF NOT FOUND THEN PERFORM av_engine_create_round(); RETURN; END IF;

  IF r.status = 'betting' AND v_now >= r.starts_at THEN
    IF v_now > r.starts_at + interval '3 seconds' THEN
      -- nobody was watching: reopen the betting window instead of flying an unseen round
      UPDATE av_rounds SET betting_opens_at = v_now, starts_at = v_now + interval '6 seconds' WHERE id = r.id;
      RETURN;
    END IF;
    SELECT * INTO s FROM av_seeds WHERE round_id = r.id;
    SELECT string_agg(x.client_seed, '-') INTO v_client FROM (
      SELECT p.client_seed FROM av_bets bb JOIN av_profiles p ON p.id = bb.user_id
      WHERE bb.round_id = r.id AND bb.status = 'active' AND NOT bb.is_bot
      ORDER BY bb.created_at, bb.id LIMIT 3) x;
    IF v_client IS NULL THEN
      v_client := coalesce((SELECT server_seed_hash FROM av_rounds WHERE id < r.id ORDER BY id DESC LIMIT 1), 'genesis');
    END IF;
    v_crash := av_compute_crash_point(s.server_seed, v_client, r.id);
    UPDATE av_seeds SET crash_point = v_crash,
      crash_at = r.starts_at + (ln(v_crash::double precision) / v_k) * interval '1 millisecond'
      WHERE round_id = r.id;
    UPDATE av_rounds SET status = 'running', client_seed = v_client WHERE id = r.id;
    r.status := 'running';
  END IF;

  IF r.status = 'running' THEN
    SELECT * INTO s FROM av_seeds WHERE round_id = r.id;
    IF v_now >= s.crash_at THEN
      v_cur := s.crash_point;
    ELSE
      v_cur := least(s.crash_point, (floor(exp(v_k * (extract(epoch FROM (v_now - r.starts_at))::double precision * 1000)) * 100) / 100)::numeric);
    END IF;
    FOR b IN SELECT id, auto_cashout FROM av_bets WHERE round_id = r.id AND status = 'active' AND auto_cashout IS NOT NULL AND auto_cashout <= v_cur LOOP
      PERFORM av_engine_pay_bet(b.id, b.auto_cashout, 'auto');
    END LOOP;
    -- Disconnect protection (0041): a live bet whose owner has sent no heartbeat for 10 seconds is cashed out at the CURRENT multiplier.
    -- Once: av_engine_pay_bet only pays an 'active' bet and the payout reference 'av-win:<bet>' is unique. Whole coins, rounded down (the same payout rule).
    -- Not after the crash moment: a bet that is still active when the plane has already gone is lost, as always.
    IF v_now < s.crash_at THEN
      FOR b IN SELECT bt.id, bt.user_id FROM av_bets bt JOIN player_heartbeats h ON h.user_id = bt.user_id AND h.game = 'aviator'
               WHERE bt.round_id = r.id AND bt.status = 'active' AND NOT bt.is_bot AND h.last_heartbeat < v_now - interval '10 seconds' LOOP
        IF av_engine_pay_bet(b.id, v_cur, 'offline') IS NOT NULL THEN
          INSERT INTO disconnect_events (user_id, game, ref, kind, detail) VALUES (b.user_id, 'aviator', r.id::text, 'auto_cashout', jsonb_build_object('bet', b.id, 'multiplier', v_cur));
        END IF;
      END LOOP;
    END IF;
    IF v_now >= s.crash_at THEN
      UPDATE av_bets SET status = 'lost', settled_at = v_now WHERE round_id = r.id AND status = 'active';
      UPDATE av_rounds SET status = 'crashed', crash_point = s.crash_point, server_seed = s.server_seed, crashed_at = s.crash_at WHERE id = r.id;
      r.status := 'crashed'; r.crashed_at := s.crash_at;
    END IF;
  END IF;

  IF r.status = 'crashed' AND v_now >= r.crashed_at + interval '4 seconds' THEN
    PERFORM av_engine_create_round();
  END IF;
END $$;
