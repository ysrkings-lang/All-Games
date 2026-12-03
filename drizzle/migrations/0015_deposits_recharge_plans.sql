-- 0015: deposits with recharge plans (manual UPI payments approved by an admin).
--
-- STATUS: NOT APPLIED. Review first, then apply in one transaction:
--   psql -1 -v ON_ERROR_STOP=1 -f drizzle/migrations/0015_deposits_recharge_plans.sql
--   (or paste the whole file into the Supabase SQL Editor and run it)
--
-- What it changes
--   1. fulfil_verified_purchase(): when the server (service role) moves a PENDING payment request to 'paid', the coins are added
--      to the player's wallet and exactly one coin_ledger row ("Verified coin purchase") is written. This is the original logic from
--      migration 0001, restored, WITHOUT its old referral-cash part (cash referrals stay disabled).
--      Safety checks kept from 0001: the request must be pending, carry a verification reference and time, and have a real amount
--      and coin count. The ledger reference is 'purchase:<payment id>' and is unique, so one payment can never credit twice.
--      A paid request cannot go back to pending.
--   2. DROP TRIGGER no_new_payments: lets the server create pending payment requests again.
--
-- What it does NOT change
--   - Who may write: players still have SELECT only on payment_requests, wallets and coin_ledger (row level security + grants).
--     Only the server (service role) creates requests, and only an admin-checked server function approves or rejects them.
--   - Withdrawals / bank details: the no_bank_collection trigger on payout_details stays, so no bank details can be stored.
--   - Cash referral rewards: block_cash_referral stays.
--   - The recharge amounts: they are fixed in the code (200 to 50,000 rupees, 2 coins per rupee, worked out by the server), so the
--     old coin_packs plans (Starter / Value / Royal) are no longer used. payment_settings (UPI id, payee name, QR) is not touched.
--     No wallet or ledger row is touched when this file runs.
--   - The 2 payments already marked 'paid' in the past.
--
-- Rollback (back to "payments disabled"):
--   CREATE OR REPLACE FUNCTION public.fulfil_verified_purchase() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $f$
--     BEGIN IF NEW.status = 'paid' AND OLD.status <> 'paid' THEN RAISE EXCEPTION 'Payments disabled for social gaming'; END IF; RETURN NEW; END $f$;
--   CREATE TRIGGER no_new_payments BEFORE INSERT ON public.payment_requests FOR EACH ROW EXECUTE FUNCTION public.block_financial_write();
-- Requests already paid by then keep their coins; nothing is taken back automatically.

-- 1) Credit coins when a verified payment is marked paid.
CREATE OR REPLACE FUNCTION public.fulfil_verified_purchase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'paid' AND OLD.status <> 'paid' THEN
    IF OLD.status <> 'pending' OR NEW.verified_at IS NULL OR NEW.provider_id IS NULL OR NEW.amount_paise <= 0 OR NEW.coins <= 0 THEN
      RAISE EXCEPTION 'Payment verification required';
    END IF;
    PERFORM 1 FROM public.wallets WHERE user_id = NEW.user_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Wallet missing';
    END IF;
    -- The ledger row first: its reference is unique per payment, so a repeat fails here and the wallet is not touched.
    INSERT INTO public.coin_ledger (user_id, amount, reason, reference) VALUES (NEW.user_id, NEW.coins, 'Verified coin purchase', 'purchase:' || NEW.id);
    UPDATE public.wallets SET coins = coins + NEW.coins WHERE user_id = NEW.user_id;
  ELSIF OLD.status = 'paid' AND NEW.status NOT IN ('paid', 'refunded') THEN
    RAISE EXCEPTION 'Paid orders cannot revert to pending';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.fulfil_verified_purchase() FROM PUBLIC, anon, authenticated;

-- 2) Let the server create pending payment requests again.
DROP TRIGGER IF EXISTS no_new_payments ON public.payment_requests;
