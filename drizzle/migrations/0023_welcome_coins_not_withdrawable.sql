-- 0023 The free welcome coins cannot be withdrawn until the player has bought coins once.
-- NOT applied automatically: run once in the Supabase SQL editor. (The app already enforces the same rule in code, so this only adds the
-- database-level guard; the app works the same before and after you apply it.)
--
-- Rule: locked = the player's 'signup:' ledger credit (the 100 welcome coins) while they have NO ledger row with reference 'purchase:...'
--       (a verified coin purchase). A withdrawal may only take coins above the locked amount.
-- Only request_withdrawal() changes (same name and arguments); nothing else, no table, no data.
-- Rollback: re-run the request_withdrawal() definition from 0017_withdrawals.sql.

CREATE OR REPLACE FUNCTION public.request_withdrawal(p_user uuid, p_coins integer, p_holder text, p_account text, p_ifsc text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_balance integer;
  v_locked integer;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_coins < 400 OR p_coins > 100000 OR p_coins % 2 <> 0 THEN RAISE EXCEPTION 'Invalid withdrawal amount'; END IF;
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
