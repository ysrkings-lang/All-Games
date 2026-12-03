-- 0032: ONE coin wallet for all four games. NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor. Needs 0014, 0025, 0026, 0028, 0029, 0030.
-- Decision (owner): option (c) FRESH START. Every player starts with 100 coins in the one wallet; old game balances are NOT carried over (they are saved).
--
--   WHAT CHANGES
--   1. wallets.coins is the ONE balance (free coins only) for Rummy, Teen Patti, Aviator and Roulette. Every change is a coin_ledger row with a unique reference.
--   2. wallets.locked_paid_coins (new): coins a player BOUGHT and had not spent. They cannot be used in any game; only an admin can release them back
--      into the balance or mark them refunded, and every release/refund writes an admin_audit row (release_locked_paid_coins).
--   3. game_coin_move(uid, delta, ref, game[, reason]): the only way the games change a balance. Locks the wallet row FOR UPDATE, never below 0,
--      the same reference only once. Not callable by players (only by other database functions and the server).
--   4. Aviator, Roulette and Teen Patti now pay and take coins through it. Their own welcome grants are gone (one welcome only).
--      Aviator bets are whole coins and payouts are rounded down to whole coins; the old per-game wallets stay as history and are no longer used.
--   5. One shared daily reward (20 coins) and a once-a-day free top-up TO 100 when the balance is below 100 (both unique ledger references per UTC day).
--   6. The welcome credit for NEW accounts is 100 coins (credit_signup_bonus).
--   6. wallet_reset_0032 keeps every player's old balances (all four games) so nothing is lost for good, and the reset itself is a ledger row.
--
--   BEFORE YOU RUN IT (read-only numbers taken on 1 Dec 2026): 24 real players + 19 test-named accounts are reset; 4 players have 20,414 bought coins
--   that move to locked_paid_coins (all of it unspent). Players keep their old game balances only in wallet_reset_0032.
--   Re-running is safe: the reset is guarded by the ledger reference 'reset:<user>'.
-- Rollback (before players use it): restore wallets.coins from wallet_reset_0032.old_coins, then re-run the old function definitions from 0025/0026/0028/0029/0030.

-- ========== 1. schema ==========
ALTER TABLE public.wallets ADD COLUMN IF NOT EXISTS locked_paid_coins integer NOT NULL DEFAULT 0 CHECK (locked_paid_coins >= 0);

CREATE TABLE IF NOT EXISTS public.wallet_reset_0032 (
  user_id uuid PRIMARY KEY,
  old_coins integer NOT NULL, old_teenpatti bigint, old_aviator numeric, old_roulette bigint,
  locked_paid_coins integer NOT NULL, new_coins integer NOT NULL, reset_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.wallet_reset_0032 ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.wallet_reset_0032 TO service_role;
DROP POLICY IF EXISTS wallet_reset_0032_admin_read ON public.wallet_reset_0032;
CREATE POLICY wallet_reset_0032_admin_read ON public.wallet_reset_0032 FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
GRANT SELECT ON public.wallet_reset_0032 TO authenticated;
-- the snapshot is read-only for everybody, the server included: no update, no delete
CREATE OR REPLACE FUNCTION public.wallet_reset_0032_readonly() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$ BEGIN RAISE EXCEPTION 'wallet_reset_0032 is a read-only snapshot'; END $$;
DROP TRIGGER IF EXISTS wallet_reset_0032_immutable ON public.wallet_reset_0032;
CREATE TRIGGER wallet_reset_0032_immutable BEFORE UPDATE OR DELETE ON public.wallet_reset_0032 FOR EACH ROW EXECUTE FUNCTION public.wallet_reset_0032_readonly();

-- ========== 2. game_coin_move ==========
CREATE OR REPLACE FUNCTION public.game_coin_move(uid uuid, delta bigint, ref text, game text, reason text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE bal integer; nb integer; why text;
BEGIN
  IF game NOT IN ('rummy', 'teenpatti', 'aviator', 'roulette', 'admin', 'wallet') THEN RAISE EXCEPTION 'Unknown game'; END IF;
  IF ref IS NULL OR ref = '' THEN RAISE EXCEPTION 'A unique reference is required'; END IF;
  IF delta IS NULL OR delta = 0 OR abs(delta) > 2000000000 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  SELECT coins INTO bal FROM public.wallets WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_wallet'); END IF;
  -- the same reference again: already done, change nothing
  IF EXISTS (SELECT 1 FROM public.coin_ledger WHERE reference = ref) THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'balance', bal);
  END IF;
  IF bal + delta < 0 THEN RETURN jsonb_build_object('ok', false, 'reason', 'insufficient', 'balance', bal); END IF;
  why := coalesce(reason, CASE game WHEN 'teenpatti' THEN 'Teen Patti' WHEN 'aviator' THEN 'Aviator' WHEN 'roulette' THEN 'Roulette' WHEN 'rummy' THEN 'Rummy' WHEN 'wallet' THEN 'Wallet' ELSE 'Admin' END
                                    || CASE WHEN delta < 0 THEN ' bet' ELSE ' win' END);
  UPDATE public.wallets SET coins = coins + delta::integer WHERE user_id = uid RETURNING coins INTO nb;
  INSERT INTO public.coin_ledger (user_id, amount, reason, reference) VALUES (uid, delta::integer, why, ref);
  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'balance', nb);
END $function$;
REVOKE ALL ON FUNCTION public.game_coin_move(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.game_coin_move(uuid, bigint, text, text, text) TO service_role;

-- ========== 3. welcome for new accounts ==========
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

-- ========== 4. the fresh start (option c) ==========
-- Paid coins first: what a player bought and still holds (never more than the current balance). Then every wallet is set to the welcome balance;
-- the old numbers are written to wallet_reset_0032 and the change to coin_ledger ('reset:<user>').
-- SAFE TO RUN AGAIN, also on top of an earlier run of this file that used a 10,000-coin welcome (ledger reference 'onewallet:reset:<user>'):
--   * a wallet that was never reset: snapshot + paid coins locked + balance set to 100
--   * a wallet an earlier run set to 10,000 and nobody has spent from: only the balance goes down to 100 (nothing is locked a second time)
--   * a wallet that already has its 'reset:<user>' row, or whose balance changed since: left alone
DO $reset$
DECLARE w record; bought integer; lock_amt integer; ins uuid; earlier boolean;
BEGIN
  FOR w IN SELECT user_id, coins FROM public.wallets ORDER BY user_id LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.coin_ledger WHERE reference = 'reset:' || w.user_id::text);
    earlier := EXISTS (SELECT 1 FROM public.coin_ledger WHERE reference = 'onewallet:reset:' || w.user_id::text);
    IF earlier AND w.coins <> 10000 THEN CONTINUE; END IF;      -- an earlier run, and the player has played since: keep what they have
    ins := NULL;
    INSERT INTO public.coin_ledger (user_id, amount, reason, reference)
      VALUES (w.user_id, 100 - w.coins, 'Reset: one wallet, everyone starts with 100 coins', 'reset:' || w.user_id::text)
      ON CONFLICT (reference) DO NOTHING RETURNING id INTO ins;
    IF ins IS NULL THEN CONTINUE; END IF;
    IF earlier THEN
      UPDATE public.wallets SET coins = 100 WHERE user_id = w.user_id;
    ELSE
      SELECT coalesce(sum(amount), 0) INTO bought FROM public.coin_ledger WHERE user_id = w.user_id AND reference LIKE 'purchase:%';
      lock_amt := least(greatest(bought, 0), w.coins);
      INSERT INTO public.wallet_reset_0032 (user_id, old_coins, old_teenpatti, old_aviator, old_roulette, locked_paid_coins, new_coins)
        VALUES (w.user_id, w.coins,
                (SELECT chips FROM public.tp_players WHERE id = w.user_id),
                (SELECT balance FROM public.av_wallets WHERE user_id = w.user_id),
                (SELECT available_coins + reserved_coins FROM public.rl_wallets WHERE user_id = w.user_id),
                lock_amt, 100)
        ON CONFLICT (user_id) DO NOTHING;
      UPDATE public.wallets SET coins = 100, locked_paid_coins = locked_paid_coins + lock_amt WHERE user_id = w.user_id;
    END IF;
  END LOOP;
END $reset$;

-- ========== 5. Aviator: bets and wins move through game_coin_move (whole coins) ==========
CREATE OR REPLACE FUNCTION public.av_engine_pay_bet(p_bet uuid, p_mult numeric, p_kind text) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b av_bets; v_pay numeric; v_bal numeric; v_mv jsonb;
BEGIN
  SELECT * INTO b FROM av_bets WHERE id = p_bet AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_pay := trunc(b.amount * p_mult, CASE WHEN b.user_id IS NULL THEN 2 ELSE 0 END); -- people are paid whole coins (rounded down)
  UPDATE av_bets SET status = 'cashed_out', cashout_multiplier = p_mult, payout = v_pay, settled_at = clock_timestamp() WHERE id = b.id;
  INSERT INTO av_cashouts (bet_id, round_id, user_id, multiplier, payout, kind) VALUES (b.id, b.round_id, b.user_id, p_mult, v_pay, p_kind);
  IF b.user_id IS NOT NULL THEN
    IF v_pay > 0 THEN
      v_mv := public.game_coin_move(b.user_id, v_pay::bigint, 'av-win:' || b.id::text, 'aviator');
      v_bal := (v_mv->>'balance')::numeric;
    ELSE SELECT coins INTO v_bal FROM public.wallets WHERE user_id = b.user_id; END IF;
    INSERT INTO av_transactions (user_id, type, amount, balance_after, round_id, bet_id) VALUES (b.user_id, 'win', v_pay, v_bal, b.round_id, b.id);
  END IF;
  RETURN v_pay;
END $$;

CREATE OR REPLACE FUNCTION public.av_cancel_bet(p_bet uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); b av_bets; r av_rounds; v_bal numeric; v_mv jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  PERFORM av_engine_tick(true);
  SELECT * INTO b FROM av_bets WHERE id = p_bet AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR b.status <> 'active' THEN RAISE EXCEPTION 'This bet can no longer be cancelled'; END IF;
  SELECT * INTO r FROM av_rounds WHERE id = b.round_id;
  IF r.status <> 'betting' OR clock_timestamp() >= r.starts_at THEN RAISE EXCEPTION 'The round has already started'; END IF;
  UPDATE av_bets SET status = 'cancelled', settled_at = clock_timestamp() WHERE id = b.id;
  v_mv := public.game_coin_move(v_uid, b.amount::bigint, 'av-refund:' || b.id::text, 'aviator', 'Aviator refund');
  v_bal := (v_mv->>'balance')::numeric;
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
    RETURN jsonb_build_object('multiplier', b.cashout_multiplier, 'payout', b.payout, 'balance', (SELECT coins FROM public.wallets WHERE user_id = v_uid));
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
  RETURN jsonb_build_object('multiplier', v_m, 'payout', v_pay, 'balance', (SELECT coins FROM public.wallets WHERE user_id = v_uid));
END $$;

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
    'balance', (SELECT coins FROM public.wallets WHERE user_id = v_uid),
    'currency', (SELECT currency FROM av_profiles WHERE id = v_uid)
  );
END $$;

-- The old "top up when below 100" button gave free play credits: one welcome only now, so it is closed (same name and arguments).
CREATE OR REPLACE FUNCTION public.av_claim_demo() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Free coins are in your main wallet now; there is no separate top-up';
END $$;

CREATE OR REPLACE FUNCTION public.av_place_bet(p_panel integer, p_amount numeric, p_auto_cashout numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_uid uuid := auth.uid(); p av_profiles; l av_limits; r av_rounds;
        v_min numeric; v_max numeric; v_net numeric; v_bal numeric; v_id uuid; v_label text; v_mv jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in to place a bet'; END IF;
  IF p_panel NOT IN (1, 2) THEN RAISE EXCEPTION 'Unknown bet panel'; END IF;
  IF p_amount IS NULL OR p_amount <> trunc(p_amount, 0) THEN RAISE EXCEPTION 'Bets are in whole coins'; END IF;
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

  v_label := CASE WHEN p.show_name_in_bets THEN p.display_name
                  ELSE left(p.display_name, 1) || '***' || right(p.display_name, 1) END;
  INSERT INTO av_bets (round_id, user_id, panel, player_label, amount, auto_cashout)
    VALUES (r.id, v_uid, p_panel, v_label, p_amount, p_auto_cashout) RETURNING id INTO v_id;
  -- the stake leaves the one wallet (locked row, never below 0, once per bet); if it cannot be paid the whole call is undone
  v_mv := public.game_coin_move(v_uid, (-p_amount)::bigint, 'av-bet:' || v_id::text, 'aviator');
  IF NOT coalesce((v_mv->>'ok')::boolean, false) THEN RAISE EXCEPTION 'Not enough coins'; END IF;
  v_bal := (v_mv->>'balance')::numeric;
  INSERT INTO av_transactions (user_id, type, amount, balance_after, round_id, bet_id) VALUES (v_uid, 'bet', -p_amount, v_bal, r.id, v_id);
  RETURN jsonb_build_object('bet_id', v_id, 'round_id', r.id, 'balance', v_bal);
END $function$;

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
  INSERT INTO av_limits (user_id) VALUES (v_uid);
  RETURN jsonb_build_object('created', true);
END $$;

-- ========== 6. Roulette: the bet leaves the one wallet when the spin is locked, the win comes back when it is settled ==========
CREATE OR REPLACE FUNCTION public.rl_lock_spin(p_session uuid,p_bets jsonb,p_client text,p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); w rl_wallets%rowtype; mv jsonb; bal bigint; s rl_sessions%rowtype; c rl_config%rowtype; rp rl_limits%rowtype; r rl_rounds%rowtype; item jsonb; nums int[]; stake bigint; total bigint:=0; payout bigint:=0; mul int; win int; color text; used bigint; nonce_value bigint;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 PERFORM public.rl_settle_due();
 SELECT * INTO w FROM rl_wallets WHERE user_id=u FOR UPDATE;
 SELECT * INTO r FROM rl_rounds WHERE user_id=u AND request_key=p_key;
 IF r.id IS NOT NULL THEN RETURN jsonb_build_object('round',to_jsonb(r),'winningNumber',r.winning_number,'winningColor',r.winning_color,'totalStake',r.total_wagered,'totalPayout',r.total_payout,'netResult',r.total_payout-r.total_wagered,'newBalance',w.available_coins,'bets','[]'::jsonb); END IF;
 IF length(p_key)<8 OR length(p_key)>100 OR length(p_client)<1 OR length(p_client)>64 THEN RAISE EXCEPTION 'Invalid request'; END IF;
 SELECT * INTO s FROM rl_sessions WHERE id=p_session AND user_id=u FOR UPDATE;
 IF s.id IS NULL OR s.status<>'betting_open' OR now()>s.closes_at THEN RAISE EXCEPTION 'Betting has closed. Start the next round.'; END IF;
 SELECT * INTO c FROM rl_config WHERE id=1;
 SELECT * INTO rp FROM rl_limits WHERE user_id=u;
 IF NOT c.is_active THEN RAISE EXCEPTION 'Roulette table is paused'; END IF;
 IF rp.self_excluded OR rp.cool_off_until>now() THEN RAISE EXCEPTION 'Responsible play pause is active'; END IF;
 IF jsonb_typeof(p_bets)<>'array' OR jsonb_array_length(p_bets)<1 OR jsonb_array_length(p_bets)>40 THEN RAISE EXCEPTION 'Place between 1 and 40 bets'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_bets) LOOP
  stake:=(item->>'stake')::bigint;
  IF stake IS NULL OR stake<c.min_bet OR stake>c.max_bet THEN RAISE EXCEPTION 'Bet outside configured chip limits'; END IF;
  nums:=public.rl_bet_numbers(item->>'betType',ARRAY(SELECT jsonb_array_elements_text(item->'numbers')::int));
  total:=total+stake;
 END LOOP;
 SELECT coalesce(sum(total_wagered),0) INTO used FROM rl_rounds WHERE user_id=u AND created_at>=date_trunc('day',now());
 IF used+total>coalesce(rp.daily_chip_limit,1000) THEN RAISE EXCEPTION 'Daily practice chip limit reached'; END IF;
 IF coalesce((SELECT coins FROM public.wallets WHERE user_id=u),0)<total THEN RAISE EXCEPTION 'Insufficient coins'; END IF;
 nonce_value:=(extract(epoch from s.opened_at)*1000)::bigint;
 win:=public.rl_uniform_number(s.server_seed,p_client,nonce_value);
 color:=CASE WHEN win=0 THEN 'green' WHEN win=ANY(ARRAY[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]) THEN 'red' ELSE 'black' END;
 INSERT INTO rl_rounds(user_id,request_key,status,winning_number,winning_color,server_seed_hash,server_seed,client_seed,nonce,total_wagered,spin_ends_at,rng_version) VALUES(u,p_key,'spinning',win,color,s.server_seed_hash,s.server_seed,p_client,nonce_value,total,now()+make_interval(secs=>c.spin_duration_sec),2) RETURNING * INTO r;
 FOR item IN SELECT value FROM jsonb_array_elements(p_bets) LOOP
  stake:=(item->>'stake')::bigint; nums:=public.rl_bet_numbers(item->>'betType',ARRAY(SELECT jsonb_array_elements_text(item->'numbers')::int));
  mul:=CASE item->>'betType' WHEN 'straight' THEN 35 WHEN 'split' THEN 17 WHEN 'street' THEN 11 WHEN 'corner' THEN 8 WHEN 'six_line' THEN 5 WHEN 'dozen_1' THEN 2 WHEN 'dozen_2' THEN 2 WHEN 'dozen_3' THEN 2 WHEN 'column_1' THEN 2 WHEN 'column_2' THEN 2 WHEN 'column_3' THEN 2 ELSE 1 END;
  INSERT INTO rl_bets(round_id,user_id,bet_type,bet_label,numbers,stake,payout_multiplier,payout,status) VALUES(r.id,u,item->>'betType',left(coalesce(item->>'betLabel','Practice bet'),60),nums,stake,mul,CASE WHEN win=ANY(nums) THEN stake*(mul+1) ELSE 0 END,CASE WHEN win=ANY(nums) THEN 'won' ELSE 'lost' END);
  IF win=ANY(nums) THEN payout:=payout+stake*(mul+1); END IF;
 END LOOP;
 UPDATE rl_rounds SET total_payout=payout WHERE id=r.id RETURNING * INTO r;
 mv:=public.game_coin_move(u,-total,'rl-bet:'||r.id::text,'roulette');
 IF NOT coalesce((mv->>'ok')::boolean,false) THEN RAISE EXCEPTION 'Insufficient coins'; END IF;
 bal:=(mv->>'balance')::bigint;
 UPDATE rl_wallets SET total_wagered=total_wagered+total,updated_at=now() WHERE user_id=u RETURNING * INTO w;
 INSERT INTO rl_transactions(user_id,tx_type,amount,balance_after,reference_id,description,idempotency_key) VALUES(u,'bet_reserve',-total,bal,r.id::text,'Round #'||r.round_number||' bet placed','reserve-'||r.id);
 UPDATE rl_sessions SET status='spinning',round_id=r.id WHERE id=s.id;
 RETURN jsonb_build_object('round',to_jsonb(r),'winningNumber',win,'winningColor',color,'totalStake',total,'totalPayout',payout,'netResult',payout-total,'newBalance',bal,'bets','[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.rl_settle_due() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r rl_rounds%rowtype; w rl_wallets%rowtype; mv jsonb; bal bigint; u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 SELECT * INTO w FROM rl_wallets WHERE user_id=u FOR UPDATE;
 FOR r IN SELECT * FROM rl_rounds WHERE user_id=u AND status='spinning' AND spin_ends_at<=now() ORDER BY created_at FOR UPDATE LOOP
  IF r.total_payout>0 THEN mv:=public.game_coin_move(u,r.total_payout,'rl-win:'||r.id::text,'roulette'); END IF;
  UPDATE rl_wallets SET total_won=total_won+r.total_payout,updated_at=now() WHERE user_id=u RETURNING * INTO w;
  SELECT coins INTO bal FROM public.wallets WHERE user_id=u;
  INSERT INTO rl_transactions(user_id,tx_type,amount,balance_after,reference_id,description,idempotency_key) VALUES(u,CASE WHEN r.total_payout>0 THEN 'bet_win' ELSE 'bet_loss' END,r.total_payout,bal,r.id::text,'Round #'||r.round_number||' settled: '||r.winning_number,'settle-'||r.id);
  INSERT INTO rl_settlements(round_id,user_id,stake,payout,balance_after) VALUES(r.id,u,r.total_wagered,r.total_payout,bal);
  INSERT INTO rl_results(round_id,winning_number,winning_color) VALUES(r.id,r.winning_number,r.winning_color);
  INSERT INTO rl_stats(user_id,rounds_played,bets_placed,bets_won,chips_used,chips_won) SELECT u,1,count(*),count(*) FILTER(WHERE payout>0),r.total_wagered,r.total_payout FROM rl_bets WHERE round_id=r.id ON CONFLICT(user_id) DO UPDATE SET rounds_played=rl_stats.rounds_played+1,bets_placed=rl_stats.bets_placed+excluded.bets_placed,bets_won=rl_stats.bets_won+excluded.bets_won,chips_used=rl_stats.chips_used+excluded.chips_used,chips_won=rl_stats.chips_won+excluded.chips_won,updated_at=now();
  UPDATE rl_rounds SET status='completed',completed_at=now() WHERE id=r.id;
  UPDATE rl_sessions SET status='completed' WHERE round_id=r.id;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.rl_settle_user(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r rl_rounds%rowtype; w rl_wallets%rowtype; mv jsonb; bal bigint; u uuid:=p_user;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT * INTO w FROM rl_wallets WHERE user_id=u FOR UPDATE;
 FOR r IN SELECT * FROM rl_rounds WHERE user_id=u AND status='spinning' AND spin_ends_at<=now() ORDER BY created_at FOR UPDATE LOOP
  IF r.total_payout>0 THEN mv:=public.game_coin_move(u,r.total_payout,'rl-win:'||r.id::text,'roulette'); END IF;
  UPDATE rl_wallets SET total_won=total_won+r.total_payout,updated_at=now() WHERE user_id=u RETURNING * INTO w;
  SELECT coins INTO bal FROM public.wallets WHERE user_id=u;
  INSERT INTO rl_transactions(user_id,tx_type,amount,balance_after,reference_id,description,idempotency_key) VALUES(u,CASE WHEN r.total_payout>0 THEN 'bet_win' ELSE 'bet_loss' END,r.total_payout,bal,r.id::text,'Round #'||r.round_number||' settled: '||r.winning_number,'settle-'||r.id);
  INSERT INTO rl_settlements(round_id,user_id,stake,payout,balance_after) VALUES(r.id,u,r.total_wagered,r.total_payout,bal);
  INSERT INTO rl_results(round_id,winning_number,winning_color) VALUES(r.id,r.winning_number,r.winning_color);
  INSERT INTO rl_stats(user_id,rounds_played,bets_placed,bets_won,chips_used,chips_won) SELECT u,1,count(*),count(*) FILTER(WHERE payout>0),r.total_wagered,r.total_payout FROM rl_bets WHERE round_id=r.id ON CONFLICT(user_id) DO UPDATE SET rounds_played=rl_stats.rounds_played+1,bets_placed=rl_stats.bets_placed+excluded.bets_placed,bets_won=rl_stats.bets_won+excluded.bets_won,chips_used=rl_stats.chips_used+excluded.chips_used,chips_won=rl_stats.chips_won+excluded.chips_won,updated_at=now();
  UPDATE rl_rounds SET status='completed',completed_at=now() WHERE id=r.id;
  UPDATE rl_sessions SET status='completed' WHERE round_id=r.id;
 END LOOP;
END $$;

-- One welcome only: the practice wallet row is created (for the stats) but holds no chips of its own any more.
CREATE OR REPLACE FUNCTION public.rl_ensure_player() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  INSERT INTO rl_wallets (user_id, available_coins) VALUES (u, 0) ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO rl_limits (user_id) VALUES (u) ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('balance', (SELECT coins FROM public.wallets WHERE user_id = u));
END $$;


-- ========== 7. Teen Patti: bets, the pot and the daily reward move through game_coin_move ==========
-- Lock order everywhere: wallets first, then the game's own rows (so two transactions can never wait on each other).
CREATE OR REPLACE FUNCTION public.tp_debit_chips(p_user uuid, p_amount bigint, p_desc text, p_round uuid, p_ref text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE mv jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'The amount must be above 0'; END IF;
  IF p_ref IS NULL OR p_ref = '' THEN RAISE EXCEPTION 'A unique reference is required'; END IF;
  mv := public.game_coin_move(p_user, -p_amount, 'tp:' || p_ref, 'teenpatti');
  IF NOT coalesce((mv->>'ok')::boolean, false) THEN RETURN mv; END IF;
  IF NOT coalesce((mv->>'duplicate')::boolean, false) THEN
    INSERT INTO public.tp_wallet_transactions (user_id, type, amount, balance_after, description, reference_id, reference)
      VALUES (p_user, 'table_bet', -p_amount, (mv->>'balance')::bigint, p_desc, p_round::text, p_ref) ON CONFLICT DO NOTHING;
  END IF;
  RETURN mv;
END $function$;

CREATE OR REPLACE FUNCTION public.tp_pay_pot(p_user uuid, p_round uuid, p_amount bigint, p_desc text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE mv jsonb; ref text := 'win:' || p_round::text || ':' || p_user::text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_amount IS NULL OR p_amount < 0 THEN RAISE EXCEPTION 'The amount cannot be negative'; END IF;
  IF p_amount = 0 THEN RETURN jsonb_build_object('ok', true, 'paid', false); END IF;
  mv := public.game_coin_move(p_user, p_amount, 'tp:' || ref, 'teenpatti');
  IF NOT coalesce((mv->>'ok')::boolean, false) THEN RETURN mv; END IF;
  IF coalesce((mv->>'duplicate')::boolean, false) THEN RETURN jsonb_build_object('ok', true, 'paid', false, 'balance', (mv->>'balance')::bigint); END IF;
  UPDATE public.tp_players SET total_winnings = total_winnings + p_amount, updated_at = now() WHERE id = p_user;
  INSERT INTO public.tp_wallet_transactions (user_id, type, amount, balance_after, description, reference_id, reference)
    VALUES (p_user, 'table_win', p_amount, (mv->>'balance')::bigint, p_desc, p_round::text, ref) ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('ok', true, 'paid', true, 'balance', (mv->>'balance')::bigint);
END $function$;

-- ONE shared daily reward for all four games (once per calendar day, UTC) and a free top-up (once a day, when the balance is below 100, up TO 100). Both are ledger rows with a
-- unique reference, so a double click or two tabs pay once. The amounts are the two constants below; change them here (and in src/game/coin-policy.ts).
CREATE OR REPLACE FUNCTION public.claim_daily_reward(uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE reward constant integer := 20; mv jsonb; ref text := 'daily:' || uid::text || ':' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD');
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  mv := public.game_coin_move(uid, reward, ref, 'wallet', 'Daily reward');
  IF NOT coalesce((mv->>'ok')::boolean, false) THEN RAISE EXCEPTION 'Wallet not found'; END IF;
  IF coalesce((mv->>'duplicate')::boolean, false) THEN RAISE EXCEPTION 'Daily reward already claimed. Come back tomorrow!'; END IF;
  RETURN jsonb_build_object('reward', reward, 'balance', (mv->>'balance')::integer);
END $function$;

CREATE OR REPLACE FUNCTION public.claim_empty_topup(uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE topup_to constant integer := 100; bal integer; add_coins integer; mv jsonb; ref text := 'topup:' || uid::text || ':' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD');
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT coins INTO bal FROM public.wallets WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
  IF bal >= topup_to THEN RAISE EXCEPTION 'The free top-up is only for a balance below 100'; END IF;
  add_coins := topup_to - bal;                                   -- tops the balance UP TO 100 (60 -> +40, 0 -> +100)
  mv := public.game_coin_move(uid, add_coins, ref, 'wallet', 'Free top-up to 100');
  IF coalesce((mv->>'duplicate')::boolean, false) THEN RAISE EXCEPTION 'You already used today''s free top-up. Come back tomorrow!'; END IF;
  RETURN jsonb_build_object('topup', add_coins, 'balance', (mv->>'balance')::integer);
END $function$;
REVOKE ALL ON FUNCTION public.claim_daily_reward(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_empty_topup(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_daily_reward(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_empty_topup(uuid) TO service_role;

-- Teen Patti's own day-by-day reward is replaced by the shared one (same name and arguments so the server keeps working; the schedule argument is ignored).
-- The streak counters stay for the Teen Patti screen.
CREATE OR REPLACE FUNCTION public.tp_claim_daily_reward(uid uuid, rewards bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r jsonb; streak integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  PERFORM 1 FROM public.wallets WHERE user_id = uid FOR UPDATE;            -- wallet first (same order as every game)
  r := public.claim_daily_reward(uid);
  UPDATE public.tp_players SET daily_streak = daily_streak + 1, last_daily_claim_at = now(), updated_at = now() WHERE id = uid RETURNING daily_streak INTO streak;
  RETURN jsonb_build_object('reward', (r->>'reward')::bigint, 'newBalance', (r->>'balance')::bigint, 'newStreak', coalesce(streak, 0));
END $function$;

-- ========== 8. admin: release or refund locked paid coins (always with an audit row) ==========
-- mode 'release': the coins join the player's normal balance (a coin_ledger row). mode 'refund': they leave locked_paid_coins because the admin paid the
-- money back by hand outside the app. Server only.
CREATE OR REPLACE FUNCTION public.release_locked_paid_coins(actor uuid, uid uuid, amount integer, mode text, note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE locked integer; nb integer; ref text := 'locked:' || mode || ':' || gen_random_uuid()::text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF mode NOT IN ('release', 'refund') THEN RAISE EXCEPTION 'Mode must be release or refund'; END IF;
  IF amount IS NULL OR amount <= 0 THEN RAISE EXCEPTION 'The amount must be above 0'; END IF;
  IF note IS NULL OR char_length(btrim(note)) < 5 THEN RAISE EXCEPTION 'Write a reason (at least 5 characters)'; END IF;
  SELECT locked_paid_coins INTO locked FROM public.wallets WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
  IF locked < amount THEN RAISE EXCEPTION 'Only % locked paid coins are held', locked; END IF;
  UPDATE public.wallets SET locked_paid_coins = locked_paid_coins - amount WHERE user_id = uid;
  IF mode = 'release' THEN
    UPDATE public.wallets SET coins = coins + amount WHERE user_id = uid RETURNING coins INTO nb;
    INSERT INTO public.coin_ledger (user_id, amount, reason, reference) VALUES (uid, amount, 'Admin released paid coins', ref);
  ELSE
    SELECT coins INTO nb FROM public.wallets WHERE user_id = uid;
  END IF;
  INSERT INTO public.admin_audit (admin_id, action, details)
    VALUES (actor, 'locked_paid_coins_' || mode, jsonb_build_object('user_id', uid, 'amount', amount, 'note', btrim(note), 'locked_left', locked - amount, 'balance', nb));
  RETURN jsonb_build_object('locked_left', locked - amount, 'balance', nb);
END $function$;
REVOKE ALL ON FUNCTION public.release_locked_paid_coins(uuid, uuid, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_locked_paid_coins(uuid, uuid, integer, text, text) TO service_role;
