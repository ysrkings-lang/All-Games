-- 0016: automatic payments through the CBS payment service.
--
-- STATUS: NOT APPLIED. Needs 0015 first (that one lets payment requests be created and restores the coin-crediting function).
-- Review, then apply in one transaction:
--   psql -1 -v ON_ERROR_STOP=1 -f drizzle/migrations/0016_gateway_payments.sql
--   (or paste the whole file into the Supabase SQL Editor and run it)
--
-- What it changes
--   1. payment_requests.method may now also be 'gateway' (a payment made on the payment service's page).
--      The existing values 'qr' and 'upi' (manual UPI + reference, approved by an admin) stay allowed.
--   2. New table gateway_events: one row for every message the payment service sends to our webhook, with whether its signature
--      was valid, what we did with it (paid, unmatched, amount_mismatch, bad_signature ...) and the body (cut at 8000 characters).
--      It is the audit trail, and the way to see the real format of the service's "paid" message. Only admins can read it;
--      only the server can write it.
--
-- What it does NOT change
--   - Wallets, the coin ledger, the coin-crediting function (0015) or any existing payment request.
--   - Who can write payments: players still cannot. Coins are added only when the server marks a PENDING payment paid.
--   - Withdrawals / bank details: still blocked.
--
-- Rollback:
--   DROP TABLE public.gateway_events;
--   ALTER TABLE public.payment_requests DROP CONSTRAINT payment_requests_method_check;
--   ALTER TABLE public.payment_requests ADD CONSTRAINT payment_requests_method_check CHECK (method IN ('qr', 'upi'));
--   (the rollback of the constraint fails if a 'gateway' payment already exists: close or remove those rows first)

-- 1) A new way of paying.
ALTER TABLE public.payment_requests DROP CONSTRAINT payment_requests_method_check;
ALTER TABLE public.payment_requests ADD CONSTRAINT payment_requests_method_check CHECK (method IN ('qr', 'upi', 'gateway'));

-- 2) Log of what the payment service sends us.
CREATE TABLE public.gateway_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  received_at timestamptz NOT NULL DEFAULT now(),
  signature_ok boolean NOT NULL,
  outcome text NOT NULL,
  payment_id uuid,
  body text
);
CREATE INDEX gateway_events_received_idx ON public.gateway_events (received_at DESC);
ALTER TABLE public.gateway_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.gateway_events TO authenticated;
GRANT ALL ON public.gateway_events TO service_role;
CREATE POLICY admin_reads_gateway_events ON public.gateway_events FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
