-- 0045: computer opponents you can configure, a separate AI settlement ledger, and reports. NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor (after 0044).
--   1. rummy_ai_config (one row): AI on/off, max computers per table, minimum people, difficulty, strategy, reaction-time range, matchmaking wait. The game READS it once when a match
--      starts and stores the result inside that match, so changing it never touches a game that is already running.
--   2. rummy_ai_settlements: what every computer seat won or lost in every match (one row per seat per match, immutable). It is a MEMO ledger: computers have no wallet and no customer account.
--      The real coins always move as in 0044: the reserve (house_wallet) pays a person who beats computers and receives what people lose; a computer's win or loss is the reserve's side of it.
--      So the reserve is NOT debited a second time for an AI win: the HOUSE row of the match already holds the net.
--   3. settle_rummy_coins gets a 5th argument (the computers' names by seat) and writes the AI ledger in the SAME transaction as the coins. Old 4-argument callers keep working (default).
--   4. rummy_dashboard(): totals, daily/weekly/monthly reports and match history for Admin > Wallet.
-- Rollback: re-run settle_rummy_coins from 0044 (after DROP FUNCTION of the 5-argument one); the new tables can stay.

CREATE TABLE IF NOT EXISTS public.rummy_ai_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT true,
  max_ai integer NOT NULL DEFAULT 5 CHECK (max_ai BETWEEN 0 AND 5),
  min_humans integer NOT NULL DEFAULT 1 CHECK (min_humans BETWEEN 1 AND 5),
  difficulty text NOT NULL DEFAULT 'mixed' CHECK (difficulty IN ('mixed', 'beginner', 'intermediate', 'advanced')),
  strategy text NOT NULL DEFAULT 'mixed' CHECK (strategy IN ('mixed', 'conservative', 'balanced', 'aggressive')),
  reaction_min_ms integer NOT NULL DEFAULT 2500 CHECK (reaction_min_ms BETWEEN 500 AND 20000),
  reaction_max_ms integer NOT NULL DEFAULT 8000 CHECK (reaction_max_ms BETWEEN 500 AND 30000),
  wait_seconds integer NOT NULL DEFAULT 20 CHECK (wait_seconds BETWEEN 5 AND 120),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CHECK (reaction_min_ms <= reaction_max_ms)
);
INSERT INTO public.rummy_ai_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.rummy_ai_config ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.rummy_ai_config TO service_role;
GRANT SELECT ON public.rummy_ai_config TO authenticated;
DROP POLICY IF EXISTS admin_read ON public.rummy_ai_config;
CREATE POLICY admin_read ON public.rummy_ai_config FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.rummy_ai_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),            -- the transaction id
  room_id uuid NOT NULL,                                      -- the game id
  seat integer NOT NULL,
  ai_name text NOT NULL,
  result text NOT NULL CHECK (result IN ('WIN', 'LOSS')),
  amount integer NOT NULL,                                    -- signed, virtual
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, seat)
);
CREATE INDEX IF NOT EXISTS rummy_ai_settlements_created ON public.rummy_ai_settlements (created_at DESC);
ALTER TABLE public.rummy_ai_settlements ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.rummy_ai_settlements TO service_role;
GRANT SELECT ON public.rummy_ai_settlements TO authenticated;
DROP POLICY IF EXISTS admin_read ON public.rummy_ai_settlements;
CREATE POLICY admin_read ON public.rummy_ai_settlements FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- the ledgers are append-only
CREATE OR REPLACE FUNCTION public.rummy_ledger_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$ BEGIN RAISE EXCEPTION 'Settlement records cannot be changed or deleted'; END $$;
DROP TRIGGER IF EXISTS rummy_settlements_immutable ON public.rummy_settlements;
CREATE TRIGGER rummy_settlements_immutable BEFORE UPDATE OR DELETE ON public.rummy_settlements FOR EACH ROW EXECUTE FUNCTION public.rummy_ledger_immutable();
DROP TRIGGER IF EXISTS rummy_ai_settlements_immutable ON public.rummy_ai_settlements;
CREATE TRIGGER rummy_ai_settlements_immutable BEFORE UPDATE OR DELETE ON public.rummy_ai_settlements FOR EACH ROW EXECUTE FUNCTION public.rummy_ledger_immutable();

ALTER TABLE public.rummy_held ADD COLUMN IF NOT EXISTS ai_names text[] NOT NULL DEFAULT '{}';

DROP FUNCTION IF EXISTS public.settle_rummy_coins(uuid, integer[], integer, integer[]);
CREATE OR REPLACE FUNCTION public.settle_rummy_coins(rid uuid, winner_seats integer[], seat_count integer, dropped_seats integer[] DEFAULT '{}', ai_names text[] DEFAULT '{}')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  fee_pct constant integer := 10;                 -- the platform fee, percent of the total stakes (HOUSE_FEE_PERCENT in coin-policy.ts)
  lvl integer; humans integer; comps integer; human_winners integer; comp_winners integer; human_losers integer; comp_losers integer;
  losers_total integer; winners_total integer; human_paid integer := 0; pot integer; fee integer; gain integer; share integer; payout integer; house_net integer;
  rec record; bal integer; paid integer; ins uuid; reserve integer; short integer;
  pay jsonb := '{}'::jsonb; seat_i integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT match_coins INTO lvl FROM public.rooms WHERE id = rid FOR UPDATE;      -- one settlement at a time per room
  IF lvl IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_matches WHERE room_id = rid) OR EXISTS (SELECT 1 FROM public.virtual_sessions WHERE room_id = rid) THEN
    RETURN '{}'::jsonb;
  END IF;
  IF coalesce(array_length(winner_seats, 1), 0) = 0 OR seat_count < 2 OR coalesce(array_length(winner_seats, 1), 0) >= seat_count THEN RETURN '{}'::jsonb; END IF;
  SELECT coins INTO reserve FROM public.house_wallet WHERE id = 1 FOR UPDATE;   -- the reserve is locked right after the room, before any wallet

  -- already settled: the same answer, nothing changes
  IF EXISTS (SELECT 1 FROM public.rummy_settlements WHERE room_id = rid AND who = 'house') THEN
    RETURN coalesce((SELECT jsonb_object_agg(user_id::text, amount) FROM public.rummy_settlements WHERE room_id = rid AND user_id IS NOT NULL), '{}'::jsonb);
  END IF;

  SELECT count(*) INTO humans FROM public.room_players p WHERE p.room_id = rid;
  comps := greatest(seat_count - humans, 0);
  SELECT count(*) INTO human_winners FROM public.room_players p WHERE p.room_id = rid AND p.seat = ANY (winner_seats);
  SELECT count(DISTINCT s) INTO comp_winners FROM unnest(winner_seats) s WHERE s >= 0 AND s < seat_count AND NOT EXISTS (SELECT 1 FROM public.room_players p WHERE p.room_id = rid AND p.seat = s);
  human_losers := humans - human_winners; comp_losers := comps - comp_winners;
  IF humans = 0 THEN RETURN '{}'::jsonb; END IF;                                   -- computers only: nothing to settle
  losers_total := human_losers + comp_losers; winners_total := human_winners + comp_winners;
  IF losers_total = 0 OR winners_total = 0 THEN RETURN '{}'::jsonb; END IF;

  -- what the losing people can pay (their wallets are locked in a stable order)
  FOR rec IN SELECT p.user_id, p.seat FROM public.room_players p WHERE p.room_id = rid AND NOT (p.seat = ANY (winner_seats)) ORDER BY p.user_id LOOP
    SELECT coins INTO bal FROM public.wallets WHERE user_id = rec.user_id FOR UPDATE;
    paid := least(CASE WHEN rec.seat = ANY (dropped_seats) THEN least(20, lvl) ELSE lvl END, coalesce(bal, 0));
    human_paid := human_paid + paid;
  END LOOP;
  -- losing computers stake the level from the reserve, but only when a person is paid by it
  pot := human_paid + CASE WHEN human_winners > 0 THEN comp_losers * lvl ELSE 0 END;
  IF human_winners > 0 AND pot > 0 THEN
    fee := least(pot, (pot * (losers_total + winners_total) * fee_pct) / (losers_total * 100));
    gain := pot - fee; share := gain / winners_total;
  ELSE
    fee := 0; gain := 0; share := 0;
  END IF;
  payout := share * human_winners;
  house_net := human_paid - payout;                                                 -- the reserve's change for this match (negative = a person beat the computers)

  -- the reserve cannot pay more than it holds: park the match, change nothing
  IF reserve + house_net < 0 THEN
    short := -(reserve + house_net);
    INSERT INTO public.rummy_held (room_id, winner_seats, seat_count, dropped_seats, ai_names, needed)
      VALUES (rid, winner_seats, seat_count, coalesce(dropped_seats, '{}'), coalesce(ai_names, '{}'), short)
      ON CONFLICT (room_id) DO UPDATE SET needed = excluded.needed;
    RETURN jsonb_build_object('_held', short);
  END IF;

  -- the people pay
  FOR rec IN SELECT p.user_id, p.seat FROM public.room_players p WHERE p.room_id = rid AND NOT (p.seat = ANY (winner_seats)) ORDER BY p.user_id LOOP
    SELECT coins INTO bal FROM public.wallets WHERE user_id = rec.user_id;
    paid := least(CASE WHEN rec.seat = ANY (dropped_seats) THEN least(20, lvl) ELSE lvl END, coalesce(bal, 0));
    IF paid > 0 THEN
      ins := NULL;
      INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
        VALUES (rec.user_id, -paid, 'rummy loss', 'rummy-loss:' || rid::text || ':' || rec.user_id::text)
        ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
      IF ins IS NOT NULL THEN
        UPDATE public.wallets SET coins = coins - paid WHERE user_id = rec.user_id;
        INSERT INTO public.rummy_settlements (room_id, who, user_id, result, amount) VALUES (rid, rec.user_id::text, rec.user_id, 'LOSS', -paid) ON CONFLICT (room_id, who) DO NOTHING;
      END IF;
    END IF;
  END LOOP;
  -- the winning people are paid their share
  IF share > 0 THEN
    FOR rec IN SELECT p.user_id FROM public.room_players p WHERE p.room_id = rid AND p.seat = ANY (winner_seats) ORDER BY p.user_id LOOP
      PERFORM 1 FROM public.wallets WHERE user_id = rec.user_id FOR UPDATE;
      ins := NULL;
      INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
        VALUES (rec.user_id, share, 'rummy win', 'rummy-win:' || rid::text || ':' || rec.user_id::text)
        ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
      IF ins IS NOT NULL THEN
        UPDATE public.wallets SET coins = coins + share WHERE user_id = rec.user_id;
        INSERT INTO public.rummy_settlements (room_id, who, user_id, result, amount, fee) VALUES (rid, rec.user_id::text, rec.user_id, 'WIN', share, fee) ON CONFLICT (room_id, who) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  -- the reserve: ONE row per match marks it as settled; the reserve changes only when that row is new
  ins := NULL;
  INSERT INTO public.rummy_settlements (room_id, who, user_id, result, amount, fee) VALUES (rid, 'house', NULL, 'HOUSE', house_net, fee)
    ON CONFLICT (room_id, who) DO NOTHING RETURNING id INTO ins;
  IF ins IS NOT NULL THEN
    UPDATE public.house_wallet SET coins = coins + house_net, updated_at = now() WHERE id = 1;
    IF house_net > 0 THEN
      INSERT INTO public.house_ledger (amount, game, room_id, reason, reference) VALUES (house_net, 'rummy', rid, 'rummy platform fee', 'rummy-fee:' || rid::text) ON CONFLICT (reference) DO NOTHING;
    END IF;
    -- the separate AI ledger: what each computer seat won or lost in this match (virtual, never a customer wallet). One row per computer seat, once per match.
    FOR seat_i IN 0 .. seat_count - 1 LOOP
      IF NOT EXISTS (SELECT 1 FROM public.room_players p WHERE p.room_id = rid AND p.seat = seat_i) THEN
        INSERT INTO public.rummy_ai_settlements (room_id, seat, ai_name, result, amount)
        VALUES (rid, seat_i, coalesce(nullif(ai_names[seat_i + 1], ''), 'Computer ' || (seat_i + 1)),
                CASE WHEN seat_i = ANY (winner_seats) THEN 'WIN' ELSE 'LOSS' END,
                CASE WHEN seat_i = ANY (winner_seats) THEN (CASE WHEN human_winners > 0 THEN share ELSE human_paid / greatest(comp_winners, 1) END)
                     ELSE (CASE WHEN human_winners > 0 THEN -lvl ELSE 0 END) END)
        ON CONFLICT (room_id, seat) DO NOTHING;
      END IF;
    END LOOP;
    DELETE FROM public.rummy_held WHERE room_id = rid;
  END IF;

  RETURN coalesce((SELECT jsonb_object_agg(user_id::text, amount) FROM public.rummy_settlements WHERE room_id = rid AND user_id IS NOT NULL), '{}'::jsonb);
END $function$;

REVOKE ALL ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[], text[]) TO service_role;

-- a parked match is retried with its computers' names
CREATE OR REPLACE FUNCTION public.retry_held_rummy_settlements()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE h record; n integer := 0;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  FOR h IN SELECT * FROM public.rummy_held ORDER BY created_at LOOP
    PERFORM public.settle_rummy_coins(h.room_id, h.winner_seats, h.seat_count, h.dropped_seats, h.ai_names);
    IF NOT EXISTS (SELECT 1 FROM public.rummy_held WHERE room_id = h.room_id) THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $function$;

CREATE OR REPLACE FUNCTION public.rummy_report(p_period text, p_count integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_agg(r ORDER BY r.period DESC), '[]'::jsonb) FROM (
    SELECT to_char(x.period, 'YYYY-MM-DD') AS period, x.games, x."humanCredits", x."humanDebits", x."reserveNet", x.fees,
           coalesce(a.won, 0) AS "aiWon", coalesce(a.lost, 0) AS "aiLost"
    FROM (SELECT date_trunc(p_period, s.created_at) AS period,
                 count(*) FILTER (WHERE s.result = 'HOUSE') AS games,
                 coalesce(sum(s.amount) FILTER (WHERE s.result = 'WIN'), 0) AS "humanCredits",
                 coalesce(-sum(s.amount) FILTER (WHERE s.result = 'LOSS'), 0) AS "humanDebits",
                 coalesce(sum(s.amount) FILTER (WHERE s.result = 'HOUSE'), 0) AS "reserveNet",
                 coalesce(sum(s.fee) FILTER (WHERE s.result = 'HOUSE'), 0) AS fees
          FROM public.rummy_settlements s GROUP BY 1) x
    LEFT JOIN (SELECT date_trunc(p_period, created_at) AS period, coalesce(sum(amount) FILTER (WHERE result = 'WIN'), 0) AS won, coalesce(-sum(amount) FILTER (WHERE result = 'LOSS'), 0) AS lost
               FROM public.rummy_ai_settlements GROUP BY 1) a ON a.period = x.period
    ORDER BY x.period DESC LIMIT greatest(p_count, 1)) r;
$function$;

-- Admin dashboard: totals, reports by day / week / month, and the last matches with every transaction. One query each, exact.
CREATE OR REPLACE FUNCTION public.rummy_dashboard(p_matches integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'totals', (SELECT jsonb_build_object(
        'humanPlayers', count(DISTINCT user_id) FILTER (WHERE result IN ('WIN', 'LOSS')),
        'games', count(*) FILTER (WHERE result = 'HOUSE'),
        'humanWins', count(*) FILTER (WHERE result = 'WIN'), 'humanLosses', count(*) FILTER (WHERE result = 'LOSS'),
        'humanCredits', coalesce(sum(amount) FILTER (WHERE result = 'WIN'), 0), 'humanDebits', coalesce(-sum(amount) FILTER (WHERE result = 'LOSS'), 0),
        'reserveNet', coalesce(sum(amount) FILTER (WHERE result = 'HOUSE'), 0), 'fees', coalesce(sum(fee) FILTER (WHERE result = 'HOUSE'), 0))
      FROM public.rummy_settlements),
    'ai', (SELECT jsonb_build_object(
        'opponents', count(DISTINCT ai_name), 'wins', count(*) FILTER (WHERE result = 'WIN'), 'losses', count(*) FILTER (WHERE result = 'LOSS'),
        'won', coalesce(sum(amount) FILTER (WHERE result = 'WIN'), 0), 'lost', coalesce(-sum(amount) FILTER (WHERE result = 'LOSS'), 0))
      FROM public.rummy_ai_settlements),
    'reports', jsonb_build_object(
      'day', public.rummy_report('day', 31), 'week', public.rummy_report('week', 13), 'month', public.rummy_report('month', 12)),
    'matches', coalesce((SELECT jsonb_agg(m ORDER BY m.at DESC) FROM (
        SELECT h.created_at AS at, h.room_id AS "gameId", h.id AS "txId", h.amount AS "reserveNet", h.fee,
          (SELECT coalesce(jsonb_agg(jsonb_build_object('userId', p.user_id, 'name', coalesce(pr.display_name, 'Player'), 'txId', p.id, 'result', p.result, 'amount', p.amount) ORDER BY p.created_at, p.who), '[]'::jsonb)
             FROM public.rummy_settlements p LEFT JOIN public.profiles pr ON pr.id = p.user_id WHERE p.room_id = h.room_id AND p.result <> 'HOUSE') AS humans,
          (SELECT coalesce(jsonb_agg(jsonb_build_object('name', a.ai_name, 'seat', a.seat, 'txId', a.id, 'result', a.result, 'amount', a.amount) ORDER BY a.seat), '[]'::jsonb)
             FROM public.rummy_ai_settlements a WHERE a.room_id = h.room_id) AS ai
        FROM public.rummy_settlements h WHERE h.result = 'HOUSE' ORDER BY h.created_at DESC LIMIT greatest(p_matches, 1)) m), '[]'::jsonb));
$function$;

REVOKE ALL ON FUNCTION public.rummy_dashboard(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rummy_dashboard(integer) TO service_role;
REVOKE ALL ON FUNCTION public.rummy_report(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rummy_report(text, integer) TO service_role;
