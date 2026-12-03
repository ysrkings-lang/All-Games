-- Welcome credit for NEW accounts: 100 coins (was 50,000).
-- Only the amount changes; the trigger wallet_signup_bonus on public.wallets stays. Existing wallets are not touched.
-- Applied by hand on the project's own Supabase database (not through drizzle-kit).
--
-- Rollback: run this file again with both 100 values set back to 50000.

CREATE OR REPLACE FUNCTION public.credit_signup_bonus() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.wallets SET coins = coins + 100 WHERE user_id = NEW.user_id;
  INSERT INTO public.coin_ledger (user_id, amount, reason, reference) VALUES (NEW.user_id, 100, 'Signup bonus', 'signup:' || NEW.user_id);
  RETURN NEW;
END $$;
