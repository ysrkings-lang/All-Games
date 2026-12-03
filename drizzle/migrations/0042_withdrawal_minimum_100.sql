-- 0042 Minimum withdrawal becomes ₹100 (200 coins). The maximum stays ₹50,000 (100,000 coins); 2 coins = ₹1 as before.
-- NOT applied automatically: run once in the Supabase SQL editor, BEFORE the app update that shows ₹100 as the minimum.
-- Two things change, nothing else (no data, no wallets, no existing requests):
--   1. the table rule on withdrawal_requests.coins (was coins >= 400)
--   2. request_withdrawal() (same as 0023, only the lower limit changes from 400 to 200)
-- Rollback: put 400 back in both places (the table rule below, and the function from 0023_welcome_coins_not_withdrawable.sql).

DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.withdrawal_requests'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%coins >= 400%' LOOP
    EXECUTE format('ALTER TABLE public.withdrawal_requests DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE public.withdrawal_requests ADD CONSTRAINT withdrawal_requests_coins_range CHECK (coins >= 200 AND coins <= 100000 AND coins % 2 = 0);

CREATE OR REPLACE FUNCTION public.request_withdrawal(p_user uuid, p_coins integer, p_holder text, p_account text, p_ifsc text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_balance integer;
  v_locked integer;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_coins < 200 OR p_coins > 100000 OR p_coins % 2 <> 0 THEN RAISE EXCEPTION 'Invalid withdrawal amount'; END IF;
  IF p_account !~ '^\d{9,18}$' OR p_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' OR length(trim(p_holder)) < 2 THEN RAISE EXCEPTION 'Invalid bank details'; END IF;
  SELECT coins INTO v_balance FROM public.wallets WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet missing'; END IF;
  IF v_balance < p_coins THEN RAISE EXCEPTION 'Not enough coins'; END IF;
  IF EXISTS (SELECT 1 FROM public.coin_ledger WHERE user_id = p_user AND reference LIKE 'purchase:%') THEN
    v_locked := 0;
  ELSE
    SELECT coalesce(sum(amount), 0) INTO v_locked FROM public.coin_ledger WHERE user_id = p_user AND reference LIKE 'signup:%';
  END IF;
  IF v_balance - p_coins < v_locked THEN RAISE EXCEPTION 'The free welcome coins cannot be withdrawn until you buy coins once'; END IF;
  IF EXISTS (SELECT 1 FROM public.withdrawal_requests WHERE user_id = p_user AND status = 'pending') THEN RAISE EXCEPTION 'You already have a withdrawal waiting'; END IF;
  INSERT INTO public.withdrawal_requests (id, user_id, coins, amount_paise, holder_name, account_number, ifsc)
    VALUES (v_id, p_user, p_coins, p_coins / 2 * 100, trim(p_holder), p_account, p_ifsc);
  INSERT INTO public.coin_ledger (user_id, amount, reason, reference) VALUES (p_user, -p_coins, 'Withdrawal requested', 'withdraw:' || v_id);
  UPDATE public.wallets SET coins = coins - p_coins WHERE user_id = p_user;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.request_withdrawal(uuid, integer, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_withdrawal(uuid, integer, text, text, text) TO service_role;
