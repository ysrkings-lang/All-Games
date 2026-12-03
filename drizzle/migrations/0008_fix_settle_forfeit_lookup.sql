CREATE OR REPLACE FUNCTION public.settle_table_coins(rid uuid, winner uuid, losers uuid[], extra_losers integer, amount integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l uuid; pot integer := 0; got integer; f integer;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('settle:'||rid));
IF EXISTS(SELECT 1 FROM public.coin_ledger cl WHERE cl.reference='settled:'||rid) THEN RETURN; END IF;
FOREACH l IN ARRAY coalesce(losers,'{}') LOOP
  SELECT -cl.amount INTO f FROM public.coin_ledger cl WHERE cl.reference='forfeit:'||rid||':'||l;
  IF FOUND THEN pot := pot + coalesce(f,0);
  ELSE
    SELECT LEAST(w.coins, amount) INTO got FROM public.wallets w WHERE w.user_id=l FOR UPDATE;
    got := coalesce(got,0);
    UPDATE public.wallets SET coins=coins-got WHERE user_id=l;
    INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(l,-got,'Table lost','match:'||rid||':'||l);
    pot := pot + got;
  END IF;
END LOOP;
pot := pot + amount * greatest(extra_losers,0);
IF winner IS NOT NULL AND pot>0 THEN
  UPDATE public.wallets SET coins=coins+pot WHERE user_id=winner;
  INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(winner,pot,'Table won','match:'||rid||':'||winner);
END IF;
INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(coalesce(winner,losers[1]),0,'Table settled','settled:'||rid);
END $$;