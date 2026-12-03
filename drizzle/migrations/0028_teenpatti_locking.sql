-- 0028: Teen Patti safety (free chips). NOT APPLIED by Claude: review it, then run it once in the Supabase SQL editor.
--   1. tp_rounds.version: every action on a round first "claims" the round (version N -> N+1 only if it is still N), so two actions that
--      read the same state cannot both be applied. The second one is told "Table changed, retry".
--   2. tp_wallet_transactions.reference (unique when set): a bet or a payout with the same reference can never be written twice.
--   3. tp_debit_chips(user, amount, description, round, reference): takes chips off a player in ONE statement block with the player's row
--      locked FOR UPDATE. Never below 0; the same reference twice changes nothing.
--   4. tp_pay_pot(user, round, amount, description): pays the pot to the winner once ('win:<round>:<user>') and adds the win to the stats.
--   The server calls these two functions instead of "read the balance, then write the new balance". The app also keeps working before this
--   file is applied (it falls back to the old way), so the order does not matter, but apply it before relying on the protection.
-- Rollback: DROP FUNCTION public.tp_debit_chips(uuid,bigint,text,uuid,text); DROP FUNCTION public.tp_pay_pot(uuid,uuid,bigint,text);
--           DROP INDEX public.tp_wallet_reference_unique; ALTER TABLE public.tp_wallet_transactions DROP COLUMN reference;
--           ALTER TABLE public.tp_rounds DROP COLUMN version;

ALTER TABLE public.tp_rounds ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 0;
ALTER TABLE public.tp_wallet_transactions ADD COLUMN IF NOT EXISTS reference text;
CREATE UNIQUE INDEX IF NOT EXISTS tp_wallet_reference_unique ON public.tp_wallet_transactions (reference) WHERE reference IS NOT NULL;

CREATE OR REPLACE FUNCTION public.tp_debit_chips(p_user uuid, p_amount bigint, p_desc text, p_round uuid, p_ref text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE bal bigint;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'The amount must be above 0'; END IF;
  IF p_ref IS NULL OR p_ref = '' THEN RAISE EXCEPTION 'A unique reference is required'; END IF;
  SELECT chips INTO bal FROM public.tp_players WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_player'); END IF;
  -- the same reference again: already taken, change nothing
  IF EXISTS (SELECT 1 FROM public.tp_wallet_transactions WHERE reference = p_ref) THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'balance', bal);
  END IF;
  IF bal < p_amount THEN RETURN jsonb_build_object('ok', false, 'reason', 'insufficient', 'balance', bal); END IF;
  UPDATE public.tp_players SET chips = chips - p_amount, updated_at = now() WHERE id = p_user RETURNING chips INTO bal;
  INSERT INTO public.tp_wallet_transactions (user_id, type, amount, balance_after, description, reference_id, reference)
    VALUES (p_user, 'table_bet', -p_amount, bal, p_desc, p_round::text, p_ref);
  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'balance', bal);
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
    RETURN jsonb_build_object('ok', true, 'paid', false, 'balance', bal);   -- already paid once
  END IF;
  UPDATE public.tp_players
     SET chips = chips + p_amount, games_played = games_played + 1, games_won = games_won + 1,
         total_winnings = total_winnings + p_amount, updated_at = now()
   WHERE id = p_user RETURNING chips INTO bal;
  INSERT INTO public.tp_wallet_transactions (user_id, type, amount, balance_after, description, reference_id, reference)
    VALUES (p_user, 'table_win', p_amount, bal, p_desc, p_round::text, ref);
  RETURN jsonb_build_object('ok', true, 'paid', true, 'balance', bal);
END $function$;

REVOKE ALL ON FUNCTION public.tp_debit_chips(uuid, bigint, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tp_pay_pot(uuid, uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tp_debit_chips(uuid, bigint, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.tp_pay_pot(uuid, uuid, bigint, text) TO service_role;
