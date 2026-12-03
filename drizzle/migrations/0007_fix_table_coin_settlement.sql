CREATE OR REPLACE FUNCTION public.charge_table_coins(uid uuid, amount integer, ref text, note text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE before integer; paid integer;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF amount<=0 OR EXISTS(SELECT 1 FROM public.coin_ledger WHERE reference=ref) THEN RETURN 0; END IF;
SELECT coins INTO before FROM public.wallets WHERE user_id=uid FOR UPDATE;
paid := LEAST(coalesce(before,0), amount);
UPDATE public.wallets SET coins=coins-paid WHERE user_id=uid;
INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(uid,-paid,note,ref);
RETURN paid;
END $$;

CREATE OR REPLACE FUNCTION public.settle_table_coins(rid uuid, winner uuid, losers uuid[], extra_losers integer, amount integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE l uuid; pot integer := 0; got integer; f integer;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('settle:'||rid));
IF EXISTS(SELECT 1 FROM public.coin_ledger WHERE reference='settled:'||rid) THEN RETURN; END IF;
FOREACH l IN ARRAY coalesce(losers,'{}') LOOP
  SELECT -amount INTO f FROM public.coin_ledger WHERE reference='forfeit:'||rid||':'||l;
  IF FOUND THEN pot := pot + coalesce(f,0);
  ELSE
    SELECT LEAST(coins, amount) INTO got FROM public.wallets WHERE user_id=l FOR UPDATE;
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

CREATE OR REPLACE FUNCTION public.join_coin_table(uid uuid, room_code text, room_kind text, deal_mode integer, seats integer, coins integer)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE r public.rooms; n integer; pname text; bal integer;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF room_kind NOT IN ('online','friends') OR deal_mode NOT IN (1,2,3,101,201) OR seats NOT IN (2,4,6) OR coins NOT BETWEEN 1000 AND 50000 OR coins % 1000 <> 0 THEN RAISE EXCEPTION 'Choose a valid table.'; END IF;
SELECT display_name INTO pname FROM public.profiles WHERE id=uid; IF pname IS NULL THEN RAISE EXCEPTION 'Profile missing'; END IF;
SELECT w.coins INTO bal FROM public.wallets w WHERE w.user_id=uid;
IF room_code<>'' THEN SELECT * INTO r FROM public.rooms WHERE code=upper(room_code) FOR UPDATE; IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
ELSE
IF coalesce(bal,0) < coins THEN RAISE EXCEPTION 'Insufficient coins'; END IF;
IF room_kind='online' THEN
PERFORM pg_advisory_xact_lock(hashtext('rummy:'||deal_mode||':'||seats||':'||coins));
SELECT x.* INTO r FROM public.rooms x JOIN public.room_players p ON p.room_id=x.id WHERE p.user_id=uid AND x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.status IN ('waiting','playing') ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE OF x;
IF r.id IS NOT NULL THEN RETURN r.id; END IF;
SELECT x.* INTO r FROM public.rooms x WHERE x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.status='waiting' AND x.created_at > now()-interval '20 seconds' AND (SELECT count(*) FROM public.room_players WHERE room_id=x.id)<seats ORDER BY x.created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
END IF;
IF r.id IS NULL THEN INSERT INTO public.rooms(host_id,kind,mode,capacity,match_coins) VALUES(uid,room_kind,deal_mode,seats,coins) RETURNING * INTO r; END IF;
END IF;
IF EXISTS(SELECT 1 FROM public.room_players WHERE room_id=r.id AND user_id=uid) THEN RETURN r.id; END IF;
IF coalesce(bal,0) < r.match_coins THEN RAISE EXCEPTION 'Insufficient coins'; END IF;
IF r.status<>'waiting' THEN RAISE EXCEPTION 'Game already started'; END IF;
SELECT count(*) INTO n FROM public.room_players WHERE room_id=r.id; IF n>=r.capacity THEN RAISE EXCEPTION 'Room is full'; END IF;
INSERT INTO public.room_players(room_id,user_id,seat,display_name) VALUES(r.id,uid,n,pname); UPDATE public.rooms SET version=version+1 WHERE id=r.id; RETURN r.id;
END $function$;