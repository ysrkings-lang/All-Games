-- 0022 Fix: settle_virtual_session failed with 'column reference "amount" is ambiguous' (its variable "amount" clashed with the column
-- virtual_reservations.amount). Found by the end-to-end chip test. The variable is renamed to win_amt; nothing else changes.
-- No chip session had settled before this (the failed commit rolled back), so no money moved wrongly.
-- NOT applied automatically: run once in the Supabase SQL editor after 0021.
CREATE OR REPLACE FUNCTION public.settle_virtual_session(rid uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.virtual_sessions; m jsonb; winners text[]:='{}'; remaining text[]; pid text; high integer; total integer; fee integer; prize integer; share integer; extra integer; human integer:=0; computer integer:=0; i integer:=0; uid uuid; win_amt integer; w integer; r record; reference uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO s FROM public.virtual_sessions WHERE room_id=rid FOR UPDATE;
 IF s.room_id IS NULL OR s.status IN ('settled','cancelled') THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.rooms WHERE id=rid AND status='finished') THEN RETURN; END IF;
 SELECT state INTO m FROM public.game_state WHERE room_id=rid;
 IF NOT coalesce((m->>'settled')::boolean,false) OR m->'table'->>'phase'<>'over' THEN RETURN; END IF;
 SELECT array_agg(x->>'id' ORDER BY ord) INTO remaining FROM jsonb_array_elements(m->'table'->'players') WITH ORDINALITY t(x,ord) WHERE NOT coalesce(m->'left' ? (x->>'id'),false);
 IF coalesce(array_length(remaining,1),0)=1 THEN winners:=remaining;
 ELSIF (m->>'deals')::integer=1 THEN winners:=ARRAY[m->'table'->>'winner'];
 ELSIF (m->>'deals')::integer=300 THEN SELECT array_agg(x->>'id' ORDER BY ord) INTO winners FROM jsonb_array_elements(m->'table'->'players') WITH ORDINALITY t(x,ord) WHERE x->>'id'=ANY(remaining) AND coalesce((m->'wins'->>(x->>'id'))::integer,0)>=2;
 ELSIF (m->>'deals')::integer IN (101,201) THEN SELECT array_agg(x->>'id' ORDER BY ord) INTO winners FROM jsonb_array_elements(m->'table'->'players') WITH ORDINALITY t(x,ord) WHERE x->>'id'=ANY(remaining) AND coalesce((m->'totals'->>(x->>'id'))::integer,0)<(m->>'deals')::integer;
 ELSE
  SELECT max((m->'totals'->>x)::integer) INTO high FROM unnest(remaining) x;
  SELECT array_agg(x->>'id' ORDER BY ord) INTO winners FROM jsonb_array_elements(m->'table'->'players') WITH ORDINALITY t(x,ord) WHERE x->>'id'=ANY(remaining) AND (m->'totals'->>(x->>'id'))::integer=high;
 END IF;
 IF coalesce(array_length(winners,1),0)=0 OR winners[1] IS NULL THEN RAISE EXCEPTION 'Verified winner missing'; END IF;
 IF EXISTS(SELECT 1 FROM public.virtual_reservations v WHERE v.room_id=rid AND NOT EXISTS(SELECT 1 FROM public.game_result_statements gs WHERE gs.room_id=rid AND gs.user_id=v.user_id)) THEN RAISE EXCEPTION 'Verified statements missing'; END IF;
 SELECT coalesce(sum(v.amount),0) INTO total FROM public.virtual_reservations v WHERE v.room_id=rid AND v.status='reserved';
 fee:=total/10; prize:=total-fee; share:=prize/array_length(winners,1); extra:=prize%array_length(winners,1);
 FOR r IN SELECT v.* FROM public.virtual_reservations v WHERE v.room_id=rid ORDER BY user_id LOOP
  PERFORM coins FROM public.wallets WHERE user_id=r.user_id FOR UPDATE;
  SELECT reserved_coins INTO w FROM public.virtual_wallets WHERE user_id=r.user_id FOR UPDATE;
  IF w<r.amount THEN RAISE EXCEPTION 'Reservation mismatch'; END IF;
  UPDATE public.virtual_wallets SET reserved_coins=reserved_coins-r.amount WHERE user_id=r.user_id;
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference,room_id) VALUES(r.user_id,'reserved',-r.amount,w,w-r.amount,'Entry settled','settlement:'||rid||':'||r.user_id||':reserved',rid);
  UPDATE public.virtual_reservations SET status='consumed',settlement_reference=reference WHERE room_id=rid AND user_id=r.user_id;
 END LOOP;
 FOREACH pid IN ARRAY winners LOOP
  win_amt:=share+CASE WHEN i<extra THEN 1 ELSE 0 END;i:=i+1;
  SELECT rp.user_id INTO uid FROM public.room_players rp WHERE rp.room_id=rid AND (m->'table'->'players'->rp.seat->>'id')=pid;
  IF uid IS NULL THEN computer:=computer+win_amt; CONTINUE; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.game_result_statements gs WHERE gs.room_id=rid AND gs.user_id=uid AND gs.result='Won') THEN RAISE EXCEPTION 'Winner scoreboard mismatch'; END IF;
  SELECT coins INTO w FROM public.wallets WHERE user_id=uid FOR UPDATE;
  UPDATE public.wallets SET coins=coins+win_amt WHERE user_id=uid;
  INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(uid,win_amt,'Virtual chip session prize','virtual-prize:'||rid||':'||uid);
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference,room_id) VALUES(uid,'main',win_amt,w,w+win_amt,'Winner credit','settlement:'||rid||':'||uid||':main',rid);
  UPDATE public.virtual_reservations SET prize=win_amt WHERE room_id=rid AND user_id=uid;human:=human+win_amt;
 END LOOP;
 INSERT INTO public.virtual_internal_allocations(room_id,kind,amount,settlement_reference) VALUES(rid,'allocation',fee,reference),(rid,'computer_prize',computer,reference);
 UPDATE public.virtual_sessions SET status='settled',pool=total,allocation=fee,human_prize=human,computer_prize=computer,settlement_reference=reference,completed_at=now() WHERE room_id=rid;
END $$;

