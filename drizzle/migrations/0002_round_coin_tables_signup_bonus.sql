ALTER TABLE public.rooms ADD COLUMN match_coins integer NOT NULL DEFAULT 10000 CHECK(match_coins BETWEEN 1000 AND 50000 AND match_coins % 1000 = 0);
CREATE INDEX waiting_coin_tables ON public.rooms(kind,mode,capacity,match_coins,created_at) WHERE status='waiting';
CREATE FUNCTION public.credit_signup_bonus() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN UPDATE public.wallets SET coins=coins+50000 WHERE user_id=NEW.user_id; INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(NEW.user_id,50000,'Signup bonus','signup:'||NEW.user_id); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.credit_signup_bonus() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER wallet_signup_bonus AFTER INSERT ON public.wallets FOR EACH ROW EXECUTE FUNCTION public.credit_signup_bonus();
CREATE FUNCTION public.join_coin_table(uid uuid,room_code text,room_kind text,deal_mode integer,seats integer,coins integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.rooms; n integer; pname text;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF room_kind NOT IN ('online','friends') OR deal_mode NOT IN (1,2,3) OR seats NOT BETWEEN 2 AND 4 OR coins NOT BETWEEN 1000 AND 50000 OR coins % 1000 <> 0 THEN RAISE EXCEPTION 'Choose a valid round-number coin table up to 50,000.'; END IF;
SELECT display_name INTO pname FROM public.profiles WHERE id=uid; IF pname IS NULL THEN RAISE EXCEPTION 'Profile missing'; END IF;
IF room_code<>'' THEN SELECT * INTO r FROM public.rooms WHERE code=upper(room_code) FOR UPDATE; IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
ELSE
IF room_kind='online' THEN
PERFORM pg_advisory_xact_lock(hashtext('rummy:'||deal_mode||':'||seats||':'||coins));
SELECT x.* INTO r FROM public.rooms x JOIN public.room_players p ON p.room_id=x.id WHERE p.user_id=uid AND x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.status IN ('waiting','playing') ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE OF x;
IF r.id IS NOT NULL THEN RETURN r.id; END IF;
SELECT x.* INTO r FROM public.rooms x WHERE x.kind='online' AND x.mode=deal_mode AND x.capacity=seats AND x.match_coins=coins AND x.status='waiting' AND x.created_at > now()-interval '20 seconds' AND (SELECT count(*) FROM public.room_players WHERE room_id=x.id)<seats ORDER BY x.created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
END IF;
IF r.id IS NULL THEN INSERT INTO public.rooms(host_id,kind,mode,capacity,match_coins) VALUES(uid,room_kind,deal_mode,seats,coins) RETURNING * INTO r; END IF;
END IF;
IF EXISTS(SELECT 1 FROM public.room_players WHERE room_id=r.id AND user_id=uid) THEN RETURN r.id; END IF;
IF r.status<>'waiting' THEN RAISE EXCEPTION 'Game already started'; END IF;
SELECT count(*) INTO n FROM public.room_players WHERE room_id=r.id; IF n>=r.capacity THEN RAISE EXCEPTION 'Room is full'; END IF;
INSERT INTO public.room_players(room_id,user_id,seat,display_name) VALUES(r.id,uid,n,pname); UPDATE public.rooms SET version=version+1 WHERE id=r.id; RETURN r.id;
END $$;
REVOKE ALL ON FUNCTION public.join_coin_table(uuid,text,text,integer,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.join_coin_table(uuid,text,text,integer,integer,integer) TO service_role;