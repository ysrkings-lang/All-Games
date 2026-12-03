CREATE TABLE public.payment_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  upi_id text NOT NULL DEFAULT 'yeedishyamsaikumar@okicici',
  payee_name text NOT NULL DEFAULT 'JSK Rummy',
  qr_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.payment_settings TO authenticated;
GRANT UPDATE ON public.payment_settings TO authenticated;
GRANT ALL ON public.payment_settings TO service_role;
ALTER TABLE public.payment_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_payment_settings ON public.payment_settings FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY admin_payment_settings ON public.payment_settings FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(),'admin'::public.app_role));
INSERT INTO public.payment_settings(id) VALUES (1) ON CONFLICT DO NOTHING;

ALTER TABLE public.payment_requests ADD COLUMN method text CHECK (method IN ('qr','upi'));
ALTER TABLE public.payment_requests ADD COLUMN payment_reference text UNIQUE;

CREATE TABLE public.room_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  display_name text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX room_messages_room ON public.room_messages(room_id, created_at);
GRANT SELECT ON public.room_messages TO authenticated;
GRANT ALL ON public.room_messages TO service_role;
ALTER TABLE public.room_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY member_messages ON public.room_messages FOR SELECT TO authenticated USING (public.is_room_member(room_id, auth.uid()));

CREATE OR REPLACE FUNCTION public.charge_table_coins(uid uuid, amount integer, ref text, note text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE paid integer;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF amount<=0 THEN RETURN 0; END IF;
IF EXISTS(SELECT 1 FROM public.coin_ledger WHERE reference=ref) THEN RETURN 0; END IF;
UPDATE public.wallets SET coins=coins-LEAST(coins,amount) WHERE user_id=uid RETURNING amount INTO paid;
SELECT LEAST(amount, amount) INTO paid;
INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(uid,-amount,note,ref);
RETURN amount;
END $$;

CREATE OR REPLACE FUNCTION public.settle_table_coins(rid uuid, winner uuid, losers uuid[], extra_losers integer, amount integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l uuid; pot integer := 0;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('settle:'||rid));
IF EXISTS(SELECT 1 FROM public.coin_ledger WHERE reference LIKE 'match:'||rid||':%') THEN RETURN; END IF;
FOREACH l IN ARRAY coalesce(losers,'{}') LOOP
  IF NOT EXISTS(SELECT 1 FROM public.coin_ledger WHERE reference='forfeit:'||rid||':'||l) THEN
    UPDATE public.wallets SET coins=coins-amount WHERE user_id=l AND coins>=amount;
    IF FOUND THEN INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(l,-amount,'Table lost','match:'||rid||':'||l); END IF;
  END IF;
  pot := pot + amount;
END LOOP;
pot := pot + amount * greatest(extra_losers,0);
IF winner IS NOT NULL AND pot>0 THEN
  UPDATE public.wallets SET coins=coins+pot WHERE user_id=winner;
  INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(winner,pot,'Table won','match:'||rid||':'||winner);
ELSE
  INSERT INTO public.coin_ledger(user_id,amount,reason,reference) SELECT l2,0,'Table settled','match:'||rid||':'||l2 FROM unnest(coalesce(losers,'{}')) l2 LIMIT 1;
END IF;
END $$;
REVOKE ALL ON FUNCTION public.charge_table_coins(uuid,integer,text,text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_table_coins(uuid,uuid,uuid[],integer,integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.charge_table_coins(uuid,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_table_coins(uuid,uuid,uuid[],integer,integer) TO service_role;