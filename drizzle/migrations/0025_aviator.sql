-- 0025 Aviator, merged into the JSK platform (from the separate "jskaviator" project).
-- NOT applied automatically: run once in the Supabase SQL editor.
--
-- Aviator is a crash game played with FREE DEMO CREDITS (10,000 on first open; top-up when below 100). It is NOT the Rummy coin wallet:
-- no deposit, no withdrawal, no cash value (system_config has real_money_enabled = false).
-- Everything is new and prefixed av_ so nothing of Rummy or Teen Patti is touched:
--   tables av_profiles, av_wallets, av_limits, av_config, av_rounds, av_seeds (secret until a round ends), av_bets, av_cashouts, av_transactions
--   functions av_get_state, av_get_board, av_place_bet, av_cancel_bet, av_cash_out, av_claim_demo, av_update_limits, av_self_exclude,
--   av_confirm_age, av_ensure_player (creates the player on first open), av_engine_* (internal; the round clock is advanced by players' polling).
-- The crash point is decided on the server from a hidden seed (provably fair: the seed hash is shown before the round, the seed after it).
-- The computer bettors in each round are labelled "(AI)".
-- Rollback (only while nobody has played): DROP the av_ functions and tables listed above.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ========== TABLES ==========
CREATE TABLE public.av_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 3 AND 24),
  client_seed text NOT NULL CHECK (char_length(client_seed) BETWEEN 8 AND 64),
  country text CHECK (country IS NULL OR char_length(country) <= 60),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD','EUR','GBP','INR')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  age_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.av_profiles TO authenticated;
GRANT UPDATE (display_name, client_seed, country, currency) ON public.av_profiles TO authenticated;
GRANT ALL ON public.av_profiles TO service_role;
ALTER TABLE public.av_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players read own profile" ON public.av_profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "Players update own profile" ON public.av_profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE TABLE public.av_wallets (
  user_id uuid PRIMARY KEY REFERENCES public.av_profiles(id) ON DELETE CASCADE,
  balance numeric(14,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.av_wallets TO authenticated;
GRANT ALL ON public.av_wallets TO service_role;
ALTER TABLE public.av_wallets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players read own wallet" ON public.av_wallets FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.av_limits (
  user_id uuid PRIMARY KEY REFERENCES public.av_profiles(id) ON DELETE CASCADE,
  max_bet numeric(14,2) CHECK (max_bet IS NULL OR max_bet > 0),
  daily_loss_limit numeric(14,2) CHECK (daily_loss_limit IS NULL OR daily_loss_limit > 0),
  self_excluded_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.av_limits TO authenticated;
GRANT ALL ON public.av_limits TO service_role;
ALTER TABLE public.av_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players read own limits" ON public.av_limits FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.av_config (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);
GRANT SELECT ON public.av_config TO anon, authenticated;
GRANT ALL ON public.av_config TO service_role;
ALTER TABLE public.av_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read settings" ON public.av_config FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.av_config (key, value) VALUES
  ('min_bet', '1'), ('max_bet', '10000'), ('demo_bots_enabled', 'true'), ('real_money_enabled', 'false');

CREATE TABLE public.av_rounds (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('betting','running','crashed')),
  betting_opens_at timestamptz NOT NULL,
  starts_at timestamptz NOT NULL,
  server_seed_hash text NOT NULL,
  client_seed text,
  crash_point numeric(12,2),
  server_seed text,
  crashed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX av_rounds_status_idx ON public.av_rounds (status, id DESC);
GRANT SELECT ON public.av_rounds TO anon, authenticated;
GRANT ALL ON public.av_rounds TO service_role;
ALTER TABLE public.av_rounds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read rounds" ON public.av_rounds FOR SELECT TO anon, authenticated USING (true);

-- Secret until the round has crashed: no client access at all.
CREATE TABLE public.av_seeds (
  round_id bigint PRIMARY KEY REFERENCES public.av_rounds(id) ON DELETE CASCADE,
  server_seed text NOT NULL,
  crash_point numeric(12,2),
  crash_at timestamptz
);
GRANT ALL ON public.av_seeds TO service_role;
ALTER TABLE public.av_seeds ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.av_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id bigint NOT NULL REFERENCES public.av_rounds(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.av_profiles(id) ON DELETE CASCADE,
  panel smallint NOT NULL DEFAULT 1 CHECK (panel IN (1,2)),
  player_label text NOT NULL,
  is_bot boolean NOT NULL DEFAULT false,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  auto_cashout numeric(10,2) CHECK (auto_cashout IS NULL OR auto_cashout >= 1.01),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','cashed_out','lost','cancelled')),
  cashout_multiplier numeric(12,2),
  payout numeric(14,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
CREATE INDEX av_bets_round_idx ON public.av_bets (round_id);
CREATE INDEX av_bets_user_idx ON public.av_bets (user_id, created_at DESC);
CREATE INDEX av_bets_top_idx ON public.av_bets (settled_at DESC) WHERE status = 'cashed_out';
CREATE UNIQUE INDEX av_bets_one_per_panel ON public.av_bets (round_id, user_id, panel) WHERE user_id IS NOT NULL AND status <> 'cancelled';
GRANT SELECT ON public.av_bets TO authenticated;
GRANT ALL ON public.av_bets TO service_role;
ALTER TABLE public.av_bets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players read own bets" ON public.av_bets FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.av_cashouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bet_id uuid NOT NULL UNIQUE REFERENCES public.av_bets(id) ON DELETE CASCADE,
  round_id bigint NOT NULL REFERENCES public.av_rounds(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.av_profiles(id) ON DELETE CASCADE,
  multiplier numeric(12,2) NOT NULL,
  payout numeric(14,2) NOT NULL,
  kind text NOT NULL CHECK (kind IN ('manual','auto')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX av_cashouts_round_idx ON public.av_cashouts (round_id);
CREATE INDEX av_cashouts_user_idx ON public.av_cashouts (user_id, created_at DESC);
GRANT SELECT ON public.av_cashouts TO authenticated;
GRANT ALL ON public.av_cashouts TO service_role;
ALTER TABLE public.av_cashouts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players read own cashouts" ON public.av_cashouts FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.av_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.av_profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('demo_credit','bet','win','refund')),
  amount numeric(14,2) NOT NULL,
  balance_after numeric(14,2) NOT NULL,
  round_id bigint,
  bet_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX av_transactions_user_idx ON public.av_transactions (user_id, created_at DESC);
GRANT SELECT ON public.av_transactions TO authenticated;
GRANT ALL ON public.av_transactions TO service_role;
ALTER TABLE public.av_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players read own transactions" ON public.av_transactions FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- ========== FAIRNESS ==========
CREATE OR REPLACE FUNCTION public.av_compute_crash_point(p_server_seed text, p_client_seed text, p_nonce bigint) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path = public, extensions AS $$
DECLARE hex text; h numeric; e numeric := 4503599627370496; r numeric;
BEGIN
  hex := encode(extensions.hmac(convert_to(p_client_seed || ':' || p_nonce::text, 'UTF8'), convert_to(p_server_seed, 'UTF8'), 'sha256'), 'hex');
  h := (('x' || lpad(substr(hex, 1, 13), 16, '0'))::bit(64)::bigint)::numeric;
  r := floor((97 * e) / (e - h)) / 100;
  RETURN greatest(1.00, least(r, 100000.00));
END $$;

-- ========== ENGINE (internal) ==========
CREATE OR REPLACE FUNCTION public.av_engine_create_round() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_seed text; v_id bigint; v_now timestamptz := clock_timestamp();
BEGIN
  v_seed := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO av_rounds (status, betting_opens_at, starts_at, server_seed_hash)
  VALUES ('betting', v_now, v_now + interval '7 seconds', encode(extensions.digest(v_seed, 'sha256'), 'hex'))
  RETURNING id INTO v_id;
  INSERT INTO av_seeds (round_id, server_seed) VALUES (v_id, v_seed);
  IF (SELECT value = 'true'::jsonb FROM av_config WHERE key = 'demo_bots_enabled') THEN
    INSERT INTO av_bets (round_id, player_label, is_bot, amount, auto_cashout, panel)
    SELECT v_id, 'AI Bot ' || (100 + floor(random() * 900))::int, true,
           (ARRAY[10,20,50,100,200,500,1000])[1 + floor(random() * 7)::int],
           round((1.1 + power(random(), 2) * 6)::numeric, 2), 1
    FROM generate_series(1, 6 + floor(random() * 9)::int);
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.av_engine_pay_bet(p_bet uuid, p_mult numeric, p_kind text) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b av_bets; v_pay numeric; v_bal numeric;
BEGIN
  SELECT * INTO b FROM av_bets WHERE id = p_bet AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_pay := trunc(b.amount * p_mult, 2);
  UPDATE av_bets SET status = 'cashed_out', cashout_multiplier = p_mult, payout = v_pay, settled_at = clock_timestamp() WHERE id = b.id;
  INSERT INTO av_cashouts (bet_id, round_id, user_id, multiplier, payout, kind) VALUES (b.id, b.round_id, b.user_id, p_mult, v_pay, p_kind);
  IF b.user_id IS NOT NULL THEN
    UPDATE av_wallets SET balance = balance + v_pay, updated_at = now() WHERE user_id = b.user_id RETURNING balance INTO v_bal;
    INSERT INTO av_transactions (user_id, type, amount, balance_after, round_id, bet_id) VALUES (b.user_id, 'win', v_pay, v_bal, b.round_id, b.id);
  END IF;
  RETURN v_pay;
END $$;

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

-- ========== PLAYER ACTIONS ==========
CREATE OR REPLACE FUNCTION public.av_get_state() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r av_rounds; v_uid uuid := auth.uid();
BEGIN
  PERFORM av_engine_tick(false);
  SELECT * INTO r FROM av_rounds ORDER BY id DESC LIMIT 1;
  RETURN jsonb_build_object(
    'server_now', floor(extract(epoch FROM clock_timestamp()) * 1000),
    'round', CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', r.id, 'status', r.status,
      'betting_opens_at', floor(extract(epoch FROM r.betting_opens_at) * 1000),
      'starts_at', floor(extract(epoch FROM r.starts_at) * 1000),
      'server_seed_hash', r.server_seed_hash,
      'crash_point', r.crash_point,
      'crashed_at', floor(extract(epoch FROM r.crashed_at) * 1000)) END,
    'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'crash_point', h.crash_point) ORDER BY h.id DESC), '[]'::jsonb)
                FROM (SELECT id, crash_point FROM av_rounds WHERE status = 'crashed' ORDER BY id DESC LIMIT 30) h),
    'bets', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'label', b.player_label, 'is_bot', b.is_bot, 'amount', b.amount,
                'multiplier', b.cashout_multiplier, 'payout', b.payout, 'status', b.status) ORDER BY b.amount DESC, b.id), '[]'::jsonb)
             FROM av_bets b WHERE b.round_id = r.id AND b.status <> 'cancelled'),
    'my_bets', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'panel', b.panel, 'amount', b.amount, 'auto_cashout', b.auto_cashout,
                'multiplier', b.cashout_multiplier, 'payout', b.payout, 'status', b.status)), '[]'::jsonb)
                FROM av_bets b WHERE v_uid IS NOT NULL AND b.user_id = v_uid AND b.round_id = r.id AND b.status <> 'cancelled'),
    'balance', (SELECT balance FROM av_wallets WHERE user_id = v_uid),
    'currency', (SELECT currency FROM av_profiles WHERE id = v_uid)
  );
END $$;

CREATE OR REPLACE FUNCTION public.av_get_board(p_kind text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_round bigint;
BEGIN
  IF p_kind = 'previous' THEN
    SELECT id INTO v_round FROM av_rounds WHERE status = 'crashed' ORDER BY id DESC LIMIT 1;
    RETURN jsonb_build_object('round_id', v_round,
      'crash_point', (SELECT crash_point FROM av_rounds WHERE id = v_round),
      'bets', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'label', b.player_label, 'is_bot', b.is_bot, 'amount', b.amount,
                 'multiplier', b.cashout_multiplier, 'payout', b.payout, 'status', b.status) ORDER BY b.amount DESC, b.id), '[]'::jsonb)
               FROM av_bets b WHERE b.round_id = v_round AND b.status <> 'cancelled'));
  ELSIF p_kind = 'top' THEN
    RETURN jsonb_build_object('round_id', NULL, 'crash_point', NULL,
      'bets', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.player_label, 'is_bot', t.is_bot, 'amount', t.amount,
                 'multiplier', t.cashout_multiplier, 'payout', t.payout, 'status', t.status) ORDER BY t.payout DESC), '[]'::jsonb)
               FROM (SELECT * FROM av_bets WHERE status = 'cashed_out' AND settled_at > now() - interval '24 hours' ORDER BY payout DESC LIMIT 30) t));
  END IF;
  RAISE EXCEPTION 'Unknown board';
END $$;

CREATE OR REPLACE FUNCTION public.av_place_bet(p_panel int, p_amount numeric, p_auto_cashout numeric DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); p av_profiles; l av_limits; r av_rounds;
        v_min numeric; v_max numeric; v_net numeric; v_bal numeric; v_id uuid; v_label text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in to place a bet'; END IF;
  IF p_panel NOT IN (1, 2) THEN RAISE EXCEPTION 'Unknown bet panel'; END IF;
  IF p_amount IS NULL OR p_amount <> trunc(p_amount, 2) THEN RAISE EXCEPTION 'Enter a valid bet amount'; END IF;
  SELECT (value #>> '{}')::numeric INTO v_min FROM av_config WHERE key = 'min_bet';
  SELECT (value #>> '{}')::numeric INTO v_max FROM av_config WHERE key = 'max_bet';
  IF p_amount < v_min THEN RAISE EXCEPTION 'Minimum bet is %', v_min; END IF;
  IF p_amount > v_max THEN RAISE EXCEPTION 'Maximum bet is %', v_max; END IF;
  IF p_auto_cashout IS NOT NULL AND (p_auto_cashout < 1.01 OR p_auto_cashout > 1000 OR p_auto_cashout <> trunc(p_auto_cashout, 2)) THEN
    RAISE EXCEPTION 'Auto cashout must be between 1.01x and 1000x';
  END IF;

  SELECT * INTO p FROM av_profiles WHERE id = v_uid;
  IF NOT FOUND OR p.status <> 'active' THEN RAISE EXCEPTION 'Your account cannot place av_bets right now'; END IF;
  IF p.age_confirmed_at IS NULL THEN RAISE EXCEPTION 'Confirm that you are 18 or older in your account first'; END IF;
  SELECT * INTO l FROM av_limits WHERE user_id = v_uid;
  IF l.self_excluded_until IS NOT NULL AND l.self_excluded_until > now() THEN
    RAISE EXCEPTION 'You are self-excluded until %', to_char(l.self_excluded_until, 'DD Mon YYYY');
  END IF;
  IF l.max_bet IS NOT NULL AND p_amount > l.max_bet THEN RAISE EXCEPTION 'This is above your personal bet limit of %', l.max_bet; END IF;
  IF l.daily_loss_limit IS NOT NULL THEN
    SELECT coalesce(sum(amount), 0) INTO v_net FROM av_transactions
      WHERE user_id = v_uid AND type IN ('bet','win','refund') AND created_at > now() - interval '24 hours';
    IF (-v_net) + p_amount > l.daily_loss_limit THEN RAISE EXCEPTION 'This bet would pass your daily loss limit of %', l.daily_loss_limit; END IF;
  END IF;

  PERFORM av_engine_tick(true);
  SELECT * INTO r FROM av_rounds ORDER BY id DESC LIMIT 1;
  IF r.status <> 'betting' OR clock_timestamp() >= r.starts_at THEN RAISE EXCEPTION 'Betting is closed for this round'; END IF;
  IF EXISTS (SELECT 1 FROM av_bets WHERE round_id = r.id AND user_id = v_uid AND panel = p_panel AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'You already have a bet on this panel';
  END IF;

  UPDATE av_wallets SET balance = balance - p_amount, updated_at = now() WHERE user_id = v_uid AND balance >= p_amount RETURNING balance INTO v_bal;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not enough balance'; END IF;
  v_label := left(p.display_name, 1) || '***' || right(p.display_name, 1);
  INSERT INTO av_bets (round_id, user_id, panel, player_label, amount, auto_cashout)
    VALUES (r.id, v_uid, p_panel, v_label, p_amount, p_auto_cashout) RETURNING id INTO v_id;
  INSERT INTO av_transactions (user_id, type, amount, balance_after, round_id, bet_id) VALUES (v_uid, 'bet', -p_amount, v_bal, r.id, v_id);
  RETURN jsonb_build_object('bet_id', v_id, 'round_id', r.id, 'balance', v_bal);
END $$;

CREATE OR REPLACE FUNCTION public.av_cancel_bet(p_bet uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); b av_bets; r av_rounds; v_bal numeric;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  PERFORM av_engine_tick(true);
  SELECT * INTO b FROM av_bets WHERE id = p_bet AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR b.status <> 'active' THEN RAISE EXCEPTION 'This bet can no longer be cancelled'; END IF;
  SELECT * INTO r FROM av_rounds WHERE id = b.round_id;
  IF r.status <> 'betting' OR clock_timestamp() >= r.starts_at THEN RAISE EXCEPTION 'The round has already started'; END IF;
  UPDATE av_bets SET status = 'cancelled', settled_at = clock_timestamp() WHERE id = b.id;
  UPDATE av_wallets SET balance = balance + b.amount, updated_at = now() WHERE user_id = v_uid RETURNING balance INTO v_bal;
  INSERT INTO av_transactions (user_id, type, amount, balance_after, round_id, bet_id) VALUES (v_uid, 'refund', b.amount, v_bal, b.round_id, b.id);
  RETURN jsonb_build_object('balance', v_bal);
END $$;

CREATE OR REPLACE FUNCTION public.av_cash_out(p_bet uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); b av_bets; r av_rounds; s av_seeds; v_now timestamptz; v_m numeric; v_pay numeric;
        v_k constant double precision := 0.00007;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  PERFORM av_engine_tick(true);
  SELECT * INTO b FROM av_bets WHERE id = p_bet AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bet not found'; END IF;
  IF b.status = 'cashed_out' THEN
    RETURN jsonb_build_object('multiplier', b.cashout_multiplier, 'payout', b.payout, 'balance', (SELECT balance FROM av_wallets WHERE user_id = v_uid));
  END IF;
  IF b.status <> 'active' THEN RAISE EXCEPTION 'Too late - the plane flew away'; END IF;
  SELECT * INTO r FROM av_rounds WHERE id = b.round_id;
  IF r.status <> 'running' THEN RAISE EXCEPTION 'The round has not taken off yet'; END IF;
  SELECT * INTO s FROM av_seeds WHERE round_id = r.id;
  v_now := clock_timestamp();
  IF v_now >= s.crash_at THEN RAISE EXCEPTION 'Too late - the plane flew away'; END IF;
  v_m := (floor(exp(v_k * (extract(epoch FROM (v_now - r.starts_at))::double precision * 1000)) * 100) / 100)::numeric;
  v_m := greatest(1.00, least(v_m, s.crash_point));
  v_pay := av_engine_pay_bet(b.id, v_m, 'manual');
  RETURN jsonb_build_object('multiplier', v_m, 'payout', v_pay, 'balance', (SELECT balance FROM av_wallets WHERE user_id = v_uid));
END $$;

CREATE OR REPLACE FUNCTION public.av_claim_demo() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_bal numeric;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  SELECT balance INTO v_bal FROM av_wallets WHERE user_id = v_uid FOR UPDATE;
  IF v_bal >= 100 THEN RAISE EXCEPTION 'You can top up play credits once your balance is below 100'; END IF;
  UPDATE av_wallets SET balance = balance + 10000, updated_at = now() WHERE user_id = v_uid RETURNING balance INTO v_bal;
  INSERT INTO av_transactions (user_id, type, amount, balance_after) VALUES (v_uid, 'demo_credit', 10000, v_bal);
  RETURN jsonb_build_object('balance', v_bal);
END $$;

CREATE OR REPLACE FUNCTION public.av_update_limits(p_max_bet numeric, p_daily_loss_limit numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF (p_max_bet IS NOT NULL AND p_max_bet <= 0) OR (p_daily_loss_limit IS NOT NULL AND p_daily_loss_limit <= 0) THEN
    RAISE EXCEPTION 'Limits must be greater than zero';
  END IF;
  UPDATE av_limits SET max_bet = p_max_bet, daily_loss_limit = p_daily_loss_limit, updated_at = now() WHERE user_id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.av_self_exclude(p_days int) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_until timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF p_days NOT IN (1, 7, 30, 90, 180, 365) THEN RAISE EXCEPTION 'Choose one of the listed periods'; END IF;
  UPDATE av_limits
    SET self_excluded_until = greatest(coalesce(self_excluded_until, now()), now() + make_interval(days => p_days)), updated_at = now()
    WHERE user_id = auth.uid() RETURNING self_excluded_until INTO v_until;
  RETURN v_until;
END $$;

CREATE OR REPLACE FUNCTION public.av_confirm_age() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE av_profiles SET age_confirmed_at = now() WHERE id = auth.uid() AND age_confirmed_at IS NULL;
$$;

-- ========== FUNCTION ACCESS ==========
REVOKE ALL ON FUNCTION public.av_engine_create_round() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.av_engine_pay_bet(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.av_engine_tick(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.av_place_bet(int, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.av_cancel_bet(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.av_cash_out(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.av_claim_demo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.av_update_limits(numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.av_self_exclude(int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.av_confirm_age() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.av_place_bet(int, numeric, numeric), public.av_cancel_bet(uuid), public.av_cash_out(uuid),
  public.av_claim_demo(), public.av_update_limits(numeric, numeric), public.av_self_exclude(int), public.av_confirm_age() TO authenticated;
GRANT EXECUTE ON FUNCTION public.av_get_state(), public.av_get_board(text), public.av_compute_crash_point(text, text, bigint) TO anon, authenticated;
ALTER TABLE public.av_profiles ADD COLUMN show_name_in_bets boolean NOT NULL DEFAULT false;
GRANT UPDATE (show_name_in_bets) ON public.av_profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.av_engine_create_round() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_seed text; v_id bigint; v_now timestamptz := clock_timestamp();
BEGIN
  v_seed := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO av_rounds (status, betting_opens_at, starts_at, server_seed_hash)
  VALUES ('betting', v_now, v_now + interval '7 seconds', encode(extensions.digest(v_seed, 'sha256'), 'hex'))
  RETURNING id INTO v_id;
  INSERT INTO av_seeds (round_id, server_seed) VALUES (v_id, v_seed);
  IF (SELECT value = 'true'::jsonb FROM av_config WHERE key = 'demo_bots_enabled') THEN
    -- distinct base names, so no demo username repeats within a round; is_bot stays true
    INSERT INTO av_bets (round_id, player_label, is_bot, amount, auto_cashout, panel)
    SELECT v_id,
           n.name || ' (AI)',
           true,
           (ARRAY[10,20,50,100,200,500,1000])[1 + floor(random() * 7)::int],
           round((1.1 + power(random(), 2) * 6)::numeric, 2), 1
    FROM (SELECT name FROM unnest(ARRAY[
      'Rahul','King_Rider','Lucky_Star','Arjun','Thunder','Royal_Player','Sky_Master','Winner','Rock_Star','Pro_Gamer',
      'Ace_Pilot','Night_Owl','Golden_Wing','Vikram','Storm_Chaser','Jet_Rider','Maverick','Cloud_Nine','Falcon','Red_Baron',
      'Priya','Tiger','Blaze','High_Flyer','Captain','Nova','Rocket','Sunny','Eagle_Eye','Turbo',
      'Zara','Kabir','Phoenix','Wing_Man','Star_Dust','Mach_One','Lucky_Seven','Aarav','Comet','Big_Shot',
      'Neha','Sky_Diver','Viper','Altitude','Rohan','Jackpot_Joe','Skyline','Meera'
    ]) AS name ORDER BY random() LIMIT (6 + floor(random() * 9))::int) n;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.av_get_board(p_kind text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_round bigint; v_since interval;
BEGIN
  IF p_kind = 'previous' THEN
    SELECT id INTO v_round FROM av_rounds WHERE status = 'crashed' ORDER BY id DESC LIMIT 1;
    RETURN jsonb_build_object('round_id', v_round,
      'crash_point', (SELECT crash_point FROM av_rounds WHERE id = v_round),
      'bets', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'label', b.player_label, 'is_bot', b.is_bot, 'amount', b.amount,
                 'multiplier', b.cashout_multiplier, 'payout', b.payout, 'status', b.status) ORDER BY b.amount DESC, b.id), '[]'::jsonb)
               FROM av_bets b WHERE b.round_id = v_round AND b.status <> 'cancelled'));
  ELSIF p_kind IN ('top', 'top_day', 'top_week', 'top_month') THEN
    v_since := CASE p_kind WHEN 'top_week' THEN interval '7 days' WHEN 'top_month' THEN interval '30 days' ELSE interval '24 hours' END;
    RETURN jsonb_build_object('round_id', NULL, 'crash_point', NULL,
      'bets', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.player_label, 'is_bot', t.is_bot, 'amount', t.amount,
                 'multiplier', t.cashout_multiplier, 'payout', t.payout, 'status', t.status) ORDER BY t.payout DESC), '[]'::jsonb)
               FROM (SELECT * FROM av_bets WHERE status = 'cashed_out' AND settled_at > now() - v_since ORDER BY payout DESC LIMIT 30) t));
  END IF;
  RAISE EXCEPTION 'Unknown board';
END $$;

CREATE OR REPLACE FUNCTION public.av_place_bet(p_panel integer, p_amount numeric, p_auto_cashout numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_uid uuid := auth.uid(); p av_profiles; l av_limits; r av_rounds;
        v_min numeric; v_max numeric; v_net numeric; v_bal numeric; v_id uuid; v_label text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in to place a bet'; END IF;
  IF p_panel NOT IN (1, 2) THEN RAISE EXCEPTION 'Unknown bet panel'; END IF;
  IF p_amount IS NULL OR p_amount <> trunc(p_amount, 2) THEN RAISE EXCEPTION 'Enter a valid bet amount'; END IF;
  SELECT (value #>> '{}')::numeric INTO v_min FROM av_config WHERE key = 'min_bet';
  SELECT (value #>> '{}')::numeric INTO v_max FROM av_config WHERE key = 'max_bet';
  IF p_amount < v_min THEN RAISE EXCEPTION 'Minimum bet is %', v_min; END IF;
  IF p_amount > v_max THEN RAISE EXCEPTION 'Maximum bet is %', v_max; END IF;
  IF p_auto_cashout IS NOT NULL AND (p_auto_cashout < 1.01 OR p_auto_cashout > 1000 OR p_auto_cashout <> trunc(p_auto_cashout, 2)) THEN
    RAISE EXCEPTION 'Auto cashout must be between 1.01x and 1000x';
  END IF;

  SELECT * INTO p FROM av_profiles WHERE id = v_uid;
  IF NOT FOUND OR p.status <> 'active' THEN RAISE EXCEPTION 'Your account cannot place av_bets right now'; END IF;
  IF p.age_confirmed_at IS NULL THEN RAISE EXCEPTION 'Confirm that you are 18 or older in your account first'; END IF;
  SELECT * INTO l FROM av_limits WHERE user_id = v_uid;
  IF l.self_excluded_until IS NOT NULL AND l.self_excluded_until > now() THEN
    RAISE EXCEPTION 'You are self-excluded until %', to_char(l.self_excluded_until, 'DD Mon YYYY');
  END IF;
  IF l.max_bet IS NOT NULL AND p_amount > l.max_bet THEN RAISE EXCEPTION 'This is above your personal bet limit of %', l.max_bet; END IF;
  IF l.daily_loss_limit IS NOT NULL THEN
    SELECT coalesce(sum(amount), 0) INTO v_net FROM av_transactions
      WHERE user_id = v_uid AND type IN ('bet','win','refund') AND created_at > now() - interval '24 hours';
    IF (-v_net) + p_amount > l.daily_loss_limit THEN RAISE EXCEPTION 'This bet would pass your daily loss limit of %', l.daily_loss_limit; END IF;
  END IF;

  PERFORM av_engine_tick(true);
  SELECT * INTO r FROM av_rounds ORDER BY id DESC LIMIT 1;
  IF r.status <> 'betting' OR clock_timestamp() >= r.starts_at THEN RAISE EXCEPTION 'Betting is closed for this round'; END IF;
  IF EXISTS (SELECT 1 FROM av_bets WHERE round_id = r.id AND user_id = v_uid AND panel = p_panel AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'You already have a bet on this panel';
  END IF;

  UPDATE av_wallets SET balance = balance - p_amount, updated_at = now() WHERE user_id = v_uid AND balance >= p_amount RETURNING balance INTO v_bal;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not enough balance'; END IF;
  v_label := CASE WHEN p.show_name_in_bets THEN p.display_name
                  ELSE left(p.display_name, 1) || '***' || right(p.display_name, 1) END;
  INSERT INTO av_bets (round_id, user_id, panel, player_label, amount, auto_cashout)
    VALUES (r.id, v_uid, p_panel, v_label, p_amount, p_auto_cashout) RETURNING id INTO v_id;
  INSERT INTO av_transactions (user_id, type, amount, balance_after, round_id, bet_id) VALUES (v_uid, 'bet', -p_amount, v_bal, r.id, v_id);
  RETURN jsonb_build_object('bet_id', v_id, 'round_id', r.id, 'balance', v_bal);
END $function$;

-- ========== PLAYER SETUP (instead of a signup trigger: Aviator is one game of the platform) ==========
-- The signed-in person calls this once when opening Aviator: creates their Aviator profile, a 10,000 DEMO-credit wallet and limits (idempotent).
CREATE OR REPLACE FUNCTION public.av_ensure_player(p_name text DEFAULT NULL, p_currency text DEFAULT 'INR', p_age_confirmed boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_uid uuid := auth.uid(); v_name text; v_cur text; v_pf text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF EXISTS (SELECT 1 FROM av_profiles WHERE id = v_uid) THEN RETURN jsonb_build_object('created', false); END IF;
  SELECT display_name INTO v_pf FROM public.profiles WHERE id = v_uid;
  v_name := left(btrim(regexp_replace(coalesce(nullif(p_name,''), v_pf, ''), '[^A-Za-z0-9_ ]', '', 'g')), 24);
  IF char_length(v_name) < 3 THEN v_name := 'Player' || left(replace(v_uid::text,'-',''), 6); END IF;
  v_cur := upper(coalesce(p_currency,'INR'));
  IF v_cur NOT IN ('USD','EUR','GBP','INR') THEN v_cur := 'INR'; END IF;
  INSERT INTO av_profiles (id, display_name, client_seed, currency, age_confirmed_at)
  VALUES (v_uid, v_name, encode(extensions.gen_random_bytes(10),'hex'), v_cur, CASE WHEN p_age_confirmed THEN now() END);
  INSERT INTO av_wallets (user_id, balance) VALUES (v_uid, 10000);
  INSERT INTO av_transactions (user_id, type, amount, balance_after) VALUES (v_uid, 'demo_credit', 10000, 10000);
  INSERT INTO av_limits (user_id) VALUES (v_uid);
  RETURN jsonb_build_object('created', true);
END $$;
REVOKE ALL ON FUNCTION public.av_ensure_player(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.av_ensure_player(text, text, boolean) TO authenticated;
