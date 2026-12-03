-- 0017: withdrawal requests (a player cashes out coins; an admin pays the money by hand).
--
-- STATUS: NOT APPLIED. Review first, then apply in one transaction:
--   psql -1 -v ON_ERROR_STOP=1 -f drizzle/migrations/0017_withdrawals.sql
--   (or paste the whole file into the Supabase SQL Editor and run it)
--
-- The rule (same numbers as src/features/withdrawal.ts, which the tests compare with this file)
--   - 2 coins = ₹1, whole rupees, ₹200 to ₹50,000 per request (400 to 100,000 coins). One waiting request per player.
--   - The coins LEAVE the wallet when the request is made (coin_ledger row 'withdraw:<id>', unique, so it cannot be taken twice).
--   - Admin marks it PAID (with the bank transfer reference) or REJECTED (coins go back, ledger row 'withdraw-refund:<id>', unique).
--   - Only the server (service role) can call the two functions; the browser has no write access to anything here.
--
-- What it does NOT change
--   - Existing wallets, ledger rows, payment requests, or the old payout_details table (its 'no_bank_collection' block stays;
--     bank details for withdrawals live only in withdrawal_requests).
--
-- Rollback (only if no request exists yet; otherwise keep the table):
--   DROP FUNCTION public.review_withdrawal(uuid, uuid, text, text);
--   DROP FUNCTION public.request_withdrawal(uuid, integer, text, text, text);
--   DROP TABLE public.withdrawal_requests;

CREATE TABLE public.withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  coins integer NOT NULL CHECK (coins >= 400 AND coins <= 100000 AND coins % 2 = 0),
  amount_paise integer NOT NULL CHECK (amount_paise = coins / 2 * 100),
  holder_name text NOT NULL CHECK (length(trim(holder_name)) BETWEEN 2 AND 80),
  account_number text NOT NULL CHECK (account_number ~ '^\d{9,18}$'),
  ifsc text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected')),
  payout_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX withdrawal_one_pending_per_user ON public.withdrawal_requests (user_id) WHERE status = 'pending';
CREATE INDEX withdrawal_created_idx ON public.withdrawal_requests (created_at DESC);
ALTER TABLE public.withdrawal_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.withdrawal_requests TO authenticated;
GRANT ALL ON public.withdrawal_requests TO service_role;
CREATE POLICY own_or_admin_reads_withdrawals ON public.withdrawal_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 1) Player asks to withdraw: checks, takes the coins, records the request, all in one transaction.
CREATE FUNCTION public.request_withdrawal(p_user uuid, p_coins integer, p_holder text, p_account text, p_ifsc text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_balance integer;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_coins < 400 OR p_coins > 100000 OR p_coins % 2 <> 0 THEN RAISE EXCEPTION 'Invalid withdrawal amount'; END IF;
  IF p_account !~ '^\d{9,18}$' OR p_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' OR length(trim(p_holder)) < 2 THEN RAISE EXCEPTION 'Invalid bank details'; END IF;
  SELECT coins INTO v_balance FROM public.wallets WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet missing'; END IF;
  IF v_balance < p_coins THEN RAISE EXCEPTION 'Not enough coins'; END IF;
  IF EXISTS (SELECT 1 FROM public.withdrawal_requests WHERE user_id = p_user AND status = 'pending') THEN RAISE EXCEPTION 'You already have a withdrawal waiting'; END IF;
  INSERT INTO public.withdrawal_requests (id, user_id, coins, amount_paise, holder_name, account_number, ifsc)
    VALUES (v_id, p_user, p_coins, p_coins / 2 * 100, trim(p_holder), p_account, p_ifsc);
  INSERT INTO public.coin_ledger (user_id, amount, reason, reference) VALUES (p_user, -p_coins, 'Withdrawal requested', 'withdraw:' || v_id);
  UPDATE public.wallets SET coins = coins - p_coins WHERE user_id = p_user;
  RETURN v_id;
END $$;

-- 2) Admin marks a waiting request paid (with the bank reference) or rejects it (coins go back).
CREATE FUNCTION public.review_withdrawal(p_admin uuid, p_id uuid, p_action text, p_reference text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  w public.withdrawal_requests%ROWTYPE;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT public.has_role(p_admin, 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT * INTO w FROM public.withdrawal_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR w.status <> 'pending' THEN RAISE EXCEPTION 'Only waiting requests can be reviewed'; END IF;
  IF p_action = 'paid' THEN
    IF length(trim(coalesce(p_reference, ''))) < 6 THEN RAISE EXCEPTION 'Enter the bank transfer reference'; END IF;
    UPDATE public.withdrawal_requests SET status = 'paid', payout_reference = trim(p_reference), reviewed_at = now(), reviewed_by = p_admin WHERE id = p_id;
  ELSIF p_action = 'rejected' THEN
    PERFORM 1 FROM public.wallets WHERE user_id = w.user_id FOR UPDATE;
    INSERT INTO public.coin_ledger (user_id, amount, reason, reference) VALUES (w.user_id, w.coins, 'Withdrawal rejected: coins returned', 'withdraw-refund:' || p_id);
    UPDATE public.wallets SET coins = coins + w.coins WHERE user_id = w.user_id;
    UPDATE public.withdrawal_requests SET status = 'rejected', reviewed_at = now(), reviewed_by = p_admin WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'Unknown action';
  END IF;
  INSERT INTO public.admin_audit (admin_id, action, details)
    VALUES (p_admin, 'withdrawal_' || p_action, jsonb_build_object('id', p_id, 'user', w.user_id, 'coins', w.coins, 'amount_paise', w.amount_paise));
END $$;

REVOKE ALL ON FUNCTION public.request_withdrawal(uuid, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_withdrawal(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_withdrawal(uuid, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.review_withdrawal(uuid, uuid, text, text) TO service_role;
