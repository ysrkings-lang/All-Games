-- 0029: Teen Patti daily reward and player stats, done inside the database. NOT APPLIED by Claude: review it, then run it once in the Supabase SQL editor.
-- Needs 0024 and 0028 first.
--   1. tp_claim_daily_reward(uid, rewards): locks the player row FOR UPDATE, enforces the 24 hour rule, pays the reward, moves the streak and the
--      claim time and writes the ledger row (reference 'daily:<uid>:<yyyy-mm-dd>', unique) in one step. Two claims at once pay once.
--      "rewards" is the day-by-day schedule sent by the server (the same list the lobby shows), so the numbers live in one place.
--   2. tp_record_round_stats(round): games_played / games_won / games_lost go up by 1 in SQL for every person who was dealt in. One time per round
--      (guard table tp_round_stats_done). Call it after the round has its winner.
--   3. tp_pay_pot is replaced (same name and arguments as 0028): it still pays the pot once and adds total_winnings, but no longer touches
--      games_played / games_won, because tp_record_round_stats does that now (otherwise the winner would be counted twice).
-- Rollback: DROP FUNCTION public.tp_claim_daily_reward(uuid, bigint[]); DROP FUNCTION public.tp_record_round_stats(uuid); DROP TABLE public.tp_round_stats_done;
--           and re-run tp_pay_pot from 0028.

CREATE TABLE IF NOT EXISTS public.tp_round_stats_done (
  round_id uuid PRIMARY KEY REFERENCES public.tp_rounds(id) ON DELETE CASCADE,
  done_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tp_round_stats_done ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.tp_round_stats_done TO service_role;

CREATE OR REPLACE FUNCTION public.tp_claim_daily_reward(uid uuid, rewards bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.tp_players; n integer; idx integer; reward bigint; bal bigint; streak integer; ref text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  n := coalesce(array_length(rewards, 1), 0);
  IF n < 1 OR n > 31 THEN RAISE EXCEPTION 'Invalid reward schedule'; END IF;
  SELECT * INTO p FROM public.tp_players WHERE id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;
  IF p.status <> 'active' THEN RAISE EXCEPTION 'Account is currently restricted'; END IF;
  IF p.last_daily_claim_at IS NOT NULL AND now() - p.last_daily_claim_at < interval '24 hours' THEN
    RAISE EXCEPTION 'Daily reward already claimed. Come back tomorrow!';
  END IF;
  idx := p.daily_streak % n;
  reward := rewards[idx + 1];
  IF reward IS NULL OR reward < 0 OR reward > 1000000 THEN RAISE EXCEPTION 'Invalid reward'; END IF;
  ref := 'daily:' || uid::text || ':' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD');
  IF EXISTS (SELECT 1 FROM public.tp_wallet_transactions WHERE reference = ref) THEN
    RAISE EXCEPTION 'Daily reward already claimed. Come back tomorrow!';
  END IF;
  UPDATE public.tp_players
     SET chips = chips + reward, daily_streak = daily_streak + 1, last_daily_claim_at = now(), updated_at = now()
   WHERE id = uid RETURNING chips, daily_streak INTO bal, streak;
  INSERT INTO public.tp_wallet_transactions (user_id, type, amount, balance_after, description, reference)
    VALUES (uid, 'daily_reward', reward, bal, 'Day ' || (idx + 1)::text || ' Daily Royal Reward', ref);
  RETURN jsonb_build_object('reward', reward, 'newBalance', bal, 'newStreak', streak);
END $function$;

CREATE OR REPLACE FUNCTION public.tp_record_round_stats(p_round uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE first_time uuid; win uuid; rec record;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  INSERT INTO public.tp_round_stats_done (round_id) VALUES (p_round) ON CONFLICT (round_id) DO NOTHING RETURNING round_id INTO first_time;
  IF first_time IS NULL THEN RETURN jsonb_build_object('recorded', false); END IF;   -- this round was counted before
  SELECT winner_user_id INTO win FROM public.tp_rounds WHERE id = p_round;
  FOR rec IN SELECT DISTINCT user_id FROM public.tp_hands WHERE round_id = p_round AND user_id IS NOT NULL ORDER BY user_id LOOP
    UPDATE public.tp_players
       SET games_played = games_played + 1,
           games_won = games_won + CASE WHEN rec.user_id = win THEN 1 ELSE 0 END,
           games_lost = games_lost + CASE WHEN rec.user_id IS DISTINCT FROM win THEN 1 ELSE 0 END,
           updated_at = now()
     WHERE id = rec.user_id;
  END LOOP;
  RETURN jsonb_build_object('recorded', true);
END $function$;

CREATE OR REPLACE FUNCTION public.tp_pay_pot(p_user uuid, p_round uuid, p_amount bigint, p_desc text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE bal bigint; ref text := 'win:' || p_round::text || ':' || p_user::text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_amount IS NULL OR p_amount < 0 THEN RAISE EXCEPTION 'The amount cannot be negative'; END IF;
  SELECT chips INTO bal FROM public.tp_players WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_player'); END IF;
  IF EXISTS (SELECT 1 FROM public.tp_wallet_transactions WHERE reference = ref) THEN
    RETURN jsonb_build_object('ok', true, 'paid', false, 'balance', bal);
  END IF;
  UPDATE public.tp_players SET chips = chips + p_amount, total_winnings = total_winnings + p_amount, updated_at = now()
   WHERE id = p_user RETURNING chips INTO bal;
  INSERT INTO public.tp_wallet_transactions (user_id, type, amount, balance_after, description, reference_id, reference)
    VALUES (p_user, 'table_win', p_amount, bal, p_desc, p_round::text, ref);
  RETURN jsonb_build_object('ok', true, 'paid', true, 'balance', bal);
END $function$;

REVOKE ALL ON FUNCTION public.tp_claim_daily_reward(uuid, bigint[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tp_record_round_stats(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tp_claim_daily_reward(uuid, bigint[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.tp_record_round_stats(uuid) TO service_role;
