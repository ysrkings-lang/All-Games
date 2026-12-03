-- 0021 Virtual chip wallets and chip sessions (part A of "Some Changes").
-- NOT applied automatically: run this file once in the Supabase SQL editor. Safe to read first.
--
-- What it adds (new tables only; no existing table or row is changed or deleted):
--   virtual_wallets (game / bonus / reserved coins), virtual_entry_tiers (5..2000 chips), virtual_sessions, virtual_reservations,
--   virtual_coin_movements (before/after statement), virtual_internal_allocations (10% allocation and computer-won prize).
--   Main wallet = the existing wallets.coins. Players can only READ these tables; every write goes through the service-role functions below.
-- Functions: virtual_wallet_operation (fund / return / bonus_to_game / admin grant / admin tier on-off), join_virtual_session (atomic reserve),
--   settle_virtual_session (pays the verified winner, once, from game_state), cancel_virtual_session, virtual_reconciliation,
--   admin_release_virtual_session (admin force close: gives reserved chips back).
-- Changed on purpose: expire_idle_rooms() now skips chip rooms, so a long game cannot be closed with chips still reserved.
-- NOT included from the zip: its 0012 (it replaced join_social_table with an older 1000..50000 coin rule and would undo our table levels).
-- Rollback (only while no chip session exists): DROP TRIGGER zz_virtual_result ON public.game_state; DROP TRIGGER virtual_reserved_seat ON public.room_players;
--   then DROP the functions and tables above.
CREATE TABLE public.virtual_wallets (user_id uuid PRIMARY KEY REFERENCES public.profiles(id), game_coins integer NOT NULL DEFAULT 0 CHECK(game_coins>=0), bonus_coins integer NOT NULL DEFAULT 0 CHECK(bonus_coins>=0), reserved_coins integer NOT NULL DEFAULT 0 CHECK(reserved_coins>=0));
GRANT SELECT ON public.virtual_wallets TO authenticated; GRANT ALL ON public.virtual_wallets TO service_role;
ALTER TABLE public.virtual_wallets ENABLE ROW LEVEL SECURITY;
CREATE POLICY virtual_wallet_read ON public.virtual_wallets FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE TABLE public.virtual_entry_tiers (chips integer PRIMARY KEY CHECK(chips IN (5,10,20,50,100,200,500,1000,1500,2000)), active boolean NOT NULL DEFAULT true);
GRANT SELECT ON public.virtual_entry_tiers TO authenticated; GRANT ALL ON public.virtual_entry_tiers TO service_role;
ALTER TABLE public.virtual_entry_tiers ENABLE ROW LEVEL SECURITY;
CREATE POLICY virtual_tier_read ON public.virtual_entry_tiers FOR SELECT TO authenticated USING(active OR public.has_role(auth.uid(),'admin'));
INSERT INTO public.virtual_entry_tiers(chips) VALUES(5),(10),(20),(50),(100),(200),(500),(1000),(1500),(2000);
CREATE TABLE public.virtual_sessions (room_id uuid PRIMARY KEY REFERENCES public.rooms(id), entry_chips integer NOT NULL REFERENCES public.virtual_entry_tiers(chips), status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','playing','settled','cancelled')), allocation_percent integer NOT NULL DEFAULT 10 CHECK(allocation_percent=10), pool integer NOT NULL DEFAULT 0 CHECK(pool>=0), allocation integer NOT NULL DEFAULT 0 CHECK(allocation>=0), human_prize integer NOT NULL DEFAULT 0 CHECK(human_prize>=0), computer_prize integer NOT NULL DEFAULT 0 CHECK(computer_prize>=0), settlement_reference uuid UNIQUE, completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.virtual_sessions TO authenticated; GRANT ALL ON public.virtual_sessions TO service_role;
ALTER TABLE public.virtual_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY virtual_session_read ON public.virtual_sessions FOR SELECT TO authenticated USING(public.is_room_member(room_id,auth.uid()) OR public.has_role(auth.uid(),'admin'));
CREATE TABLE public.virtual_reservations (room_id uuid NOT NULL REFERENCES public.virtual_sessions(room_id), user_id uuid NOT NULL REFERENCES public.profiles(id), amount integer NOT NULL CHECK(amount>0), status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','consumed','released')), prize integer NOT NULL DEFAULT 0 CHECK(prize>=0), settlement_reference uuid, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(room_id,user_id));
GRANT SELECT ON public.virtual_reservations TO authenticated; GRANT ALL ON public.virtual_reservations TO service_role;
ALTER TABLE public.virtual_reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY virtual_reservation_read ON public.virtual_reservations FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE TABLE public.virtual_coin_movements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id), pocket text NOT NULL CHECK(pocket IN ('main','game','bonus','reserved')), amount integer NOT NULL, balance_before integer NOT NULL CHECK(balance_before>=0), balance_after integer NOT NULL CHECK(balance_after>=0), kind text NOT NULL, reference text NOT NULL UNIQUE, room_id uuid REFERENCES public.rooms(id), created_at timestamptz NOT NULL DEFAULT now(), CHECK(balance_after=balance_before+amount));
GRANT SELECT ON public.virtual_coin_movements TO authenticated; GRANT ALL ON public.virtual_coin_movements TO service_role;
ALTER TABLE public.virtual_coin_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY virtual_movement_read ON public.virtual_coin_movements FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE INDEX virtual_movements_owner_date ON public.virtual_coin_movements(user_id,created_at DESC,id DESC);
CREATE TABLE public.virtual_internal_allocations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), room_id uuid NOT NULL REFERENCES public.virtual_sessions(room_id), kind text NOT NULL CHECK(kind IN ('allocation','computer_prize')), amount integer NOT NULL CHECK(amount>=0), settlement_reference uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(room_id,kind));
GRANT SELECT ON public.virtual_internal_allocations TO authenticated; GRANT ALL ON public.virtual_internal_allocations TO service_role;
ALTER TABLE public.virtual_internal_allocations ENABLE ROW LEVEL SECURITY;
CREATE POLICY virtual_internal_admin ON public.virtual_internal_allocations FOR SELECT TO authenticated USING(public.has_role(auth.uid(),'admin'));
CREATE FUNCTION public.virtual_wallet_operation(actor uuid, operation_id uuid, payload jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=actor; action text:=payload->>'action'; n integer:=(payload->>'amount')::integer; m integer; g integer; b integer; ref text:='virtual:'||actor||':'||operation_id; reason text:=payload->>'reason';
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(ref));
 IF EXISTS(SELECT 1 FROM public.virtual_coin_movements WHERE reference LIKE ref||':%') OR EXISTS(SELECT 1 FROM public.admin_audit WHERE details->>'operation_id'=operation_id::text AND admin_id=actor) THEN RETURN; END IF;
 IF action='tier' THEN
  IF NOT public.has_role(actor,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  UPDATE public.virtual_entry_tiers SET active=(payload->>'active')::boolean WHERE chips=(payload->>'chips')::integer;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown entry tier'; END IF;
  INSERT INTO public.admin_audit(admin_id,action,details) VALUES(actor,'virtual_tier',payload||jsonb_build_object('operation_id',operation_id)); RETURN;
 END IF;
 IF action NOT IN ('fund','return','bonus_to_game','grant') OR n IS NULL OR n<1 OR n>1000000 THEN RAISE EXCEPTION 'Choose a valid coin amount'; END IF;
 IF action='grant' THEN
  IF NOT public.has_role(actor,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  uid:=(payload->>'user_id')::uuid;
  IF length(trim(coalesce(reason,'')))<5 THEN RAISE EXCEPTION 'A promotion reason is required'; END IF;
 END IF;
 SELECT coins INTO m FROM public.wallets WHERE user_id=uid FOR UPDATE;
 IF m IS NULL THEN RAISE EXCEPTION 'Wallet missing'; END IF;
 INSERT INTO public.virtual_wallets(user_id) VALUES(uid) ON CONFLICT DO NOTHING;
 SELECT game_coins,bonus_coins INTO g,b FROM public.virtual_wallets WHERE user_id=uid FOR UPDATE;
 IF action='fund' THEN
  IF m<n THEN RAISE EXCEPTION 'Insufficient coins'; END IF;
  UPDATE public.wallets SET coins=coins-n WHERE user_id=uid;
  UPDATE public.virtual_wallets SET game_coins=game_coins+n WHERE user_id=uid;
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference) VALUES(uid,'main',-n,m,m-n,'Game wallet funding',ref||':main'),(uid,'game',n,g,g+n,'Game wallet funding',ref||':game');
  INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(uid,-n,'Funded virtual Game Wallet',ref||':main');
 ELSIF action='return' THEN
  IF g<n THEN RAISE EXCEPTION 'Only unused, unreserved game coins can be returned'; END IF;
  UPDATE public.wallets SET coins=coins+n WHERE user_id=uid;
  UPDATE public.virtual_wallets SET game_coins=game_coins-n WHERE user_id=uid;
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference) VALUES(uid,'main',n,m,m+n,'Unused coins returned',ref||':main'),(uid,'game',-n,g,g-n,'Unused coins returned',ref||':game');
  INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(uid,n,'Returned unused virtual Game Wallet coins',ref||':main');
 ELSIF action='bonus_to_game' THEN
  IF b<n THEN RAISE EXCEPTION 'Insufficient bonus coins'; END IF;
  UPDATE public.virtual_wallets SET bonus_coins=bonus_coins-n,game_coins=game_coins+n WHERE user_id=uid;
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference) VALUES(uid,'bonus',-n,b,b-n,'Bonus wallet funding',ref||':bonus'),(uid,'game',n,g,g+n,'Bonus wallet funding',ref||':game');
 ELSE
  UPDATE public.virtual_wallets SET bonus_coins=bonus_coins+n WHERE user_id=uid;
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference) VALUES(uid,'bonus',n,b,b+n,'Free promotion: '||reason,ref||':bonus');
  INSERT INTO public.admin_audit(admin_id,action,details) VALUES(actor,'virtual_promotion',payload||jsonb_build_object('operation_id',operation_id));
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.virtual_wallet_operation(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.virtual_wallet_operation(uuid,uuid,jsonb) TO service_role;
CREATE FUNCTION public.join_virtual_session(uid uuid, chips integer, game_mode integer, seats integer, speed integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rid uuid; n integer; g integer; res integer; lim public.player_session_limits; played numeric; pname text;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.virtual_entry_tiers WHERE virtual_entry_tiers.chips=join_virtual_session.chips AND active) OR game_mode NOT IN (1,2,3,101,201,300) OR seats NOT IN (2,4,6) OR speed NOT IN (30,60) THEN RAISE EXCEPTION 'Choose an active entry tier and valid table'; END IF;
 IF EXISTS(SELECT 1 FROM public.player_restrictions WHERE user_id=uid AND suspended) THEN RAISE EXCEPTION 'Account suspended'; END IF;
 SELECT * INTO lim FROM public.player_session_limits WHERE user_id=uid;
 IF lim.break_until>now() THEN RAISE EXCEPTION 'Your voluntary break is active'; END IF;
 SELECT coalesce(sum(extract(epoch FROM (least(coalesce(ended_at,last_seen_at),now())-greatest(started_at,date_trunc('day',now())))))/60,0) INTO played FROM public.player_session_history WHERE user_id=uid AND coalesce(ended_at,last_seen_at)>date_trunc('day',now());
 IF played>=coalesce(lim.daily_minutes,120) THEN RAISE EXCEPTION 'Daily playtime limit reached'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('virtualjoin:'||chips||':'||game_mode||':'||seats||':'||speed));
 SELECT r.id INTO rid FROM public.rooms r JOIN public.virtual_sessions s ON s.room_id=r.id JOIN public.virtual_reservations v ON v.room_id=r.id WHERE v.user_id=uid AND s.status IN ('reserved','playing') AND r.status IN ('waiting','playing') ORDER BY r.created_at DESC LIMIT 1;
 IF rid IS NOT NULL THEN RETURN rid; END IF;
 PERFORM coins FROM public.wallets WHERE user_id=uid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wallet missing'; END IF;
 INSERT INTO public.virtual_wallets(user_id) VALUES(uid) ON CONFLICT DO NOTHING;
 SELECT game_coins,reserved_coins INTO g,res FROM public.virtual_wallets WHERE user_id=uid FOR UPDATE;
 IF g<chips THEN RAISE EXCEPTION 'Insufficient game wallet coins'; END IF;
 SELECT r.id INTO rid FROM public.rooms r JOIN public.virtual_sessions s ON s.room_id=r.id WHERE r.kind='friends' AND r.status='waiting' AND s.status='reserved' AND s.entry_chips=chips AND r.mode=game_mode AND r.capacity=seats AND r.turn_seconds=speed AND r.created_at>now()-interval '20 seconds' AND (SELECT count(*) FROM public.room_players p WHERE p.room_id=r.id)<seats ORDER BY r.created_at LIMIT 1 FOR UPDATE OF r;
 IF rid IS NULL THEN
  INSERT INTO public.rooms(host_id,kind,mode,capacity,match_coins,turn_seconds) VALUES(uid,'friends',game_mode,seats,50000,speed) RETURNING id INTO rid;
  INSERT INTO public.virtual_sessions(room_id,entry_chips) VALUES(rid,chips);
 END IF;
 SELECT display_name INTO pname FROM public.profiles WHERE id=uid;
 SELECT count(*) INTO n FROM public.room_players WHERE room_id=rid;
 INSERT INTO public.room_players(room_id,user_id,seat,display_name) VALUES(rid,uid,n,pname);
 INSERT INTO public.virtual_reservations(room_id,user_id,amount) VALUES(rid,uid,chips);
 UPDATE public.virtual_wallets SET game_coins=game_coins-chips,reserved_coins=reserved_coins+chips WHERE user_id=uid;
 INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference,room_id) VALUES(uid,'game',-chips,g,g-chips,'Entry reservation','reserve:'||rid||':'||uid||':game',rid),(uid,'reserved',chips,res,res+chips,'Entry reservation','reserve:'||rid||':'||uid||':reserved',rid);
 UPDATE public.rooms SET version=version+1 WHERE id=rid; RETURN rid;
END $$;
REVOKE ALL ON FUNCTION public.join_virtual_session(uuid,integer,integer,integer,integer) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.join_virtual_session(uuid,integer,integer,integer,integer) TO service_role;
CREATE FUNCTION public.guard_virtual_seat() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN IF EXISTS(SELECT 1 FROM public.virtual_sessions WHERE room_id=NEW.room_id) AND NOT EXISTS(SELECT 1 FROM public.virtual_reservations WHERE room_id=NEW.room_id AND user_id=NEW.user_id) THEN RAISE EXCEPTION 'Use the virtual chip lobby to enter this session'; END IF; RETURN NEW; END $$;
CREATE CONSTRAINT TRIGGER virtual_reserved_seat AFTER INSERT ON public.room_players DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.guard_virtual_seat();
CREATE FUNCTION public.settle_virtual_session(rid uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.virtual_sessions; m jsonb; winners text[]:='{}'; remaining text[]; pid text; high integer; total integer; fee integer; prize integer; share integer; extra integer; human integer:=0; computer integer:=0; i integer:=0; uid uuid; amount integer; w integer; r record; reference uuid:=gen_random_uuid();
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
  amount:=share+CASE WHEN i<extra THEN 1 ELSE 0 END;i:=i+1;
  SELECT rp.user_id INTO uid FROM public.room_players rp WHERE rp.room_id=rid AND (m->'table'->'players'->rp.seat->>'id')=pid;
  IF uid IS NULL THEN computer:=computer+amount; CONTINUE; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.game_result_statements gs WHERE gs.room_id=rid AND gs.user_id=uid AND gs.result='Won') THEN RAISE EXCEPTION 'Winner scoreboard mismatch'; END IF;
  SELECT coins INTO w FROM public.wallets WHERE user_id=uid FOR UPDATE;
  UPDATE public.wallets SET coins=coins+amount WHERE user_id=uid;
  INSERT INTO public.coin_ledger(user_id,amount,reason,reference) VALUES(uid,amount,'Virtual chip session prize','virtual-prize:'||rid||':'||uid);
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference,room_id) VALUES(uid,'main',amount,w,w+amount,'Winner credit','settlement:'||rid||':'||uid||':main',rid);
  UPDATE public.virtual_reservations SET prize=amount WHERE room_id=rid AND user_id=uid;human:=human+amount;
 END LOOP;
 INSERT INTO public.virtual_internal_allocations(room_id,kind,amount,settlement_reference) VALUES(rid,'allocation',fee,reference),(rid,'computer_prize',computer,reference);
 UPDATE public.virtual_sessions SET status='settled',pool=total,allocation=fee,human_prize=human,computer_prize=computer,settlement_reference=reference,completed_at=now() WHERE room_id=rid;
END $$;
REVOKE ALL ON FUNCTION public.settle_virtual_session(uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.settle_virtual_session(uuid) TO service_role;
CREATE FUNCTION public.consume_virtual_result() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN PERFORM public.settle_virtual_session(NEW.room_id); RETURN NEW; END $$;
CREATE TRIGGER zz_virtual_result AFTER INSERT OR UPDATE ON public.game_state FOR EACH ROW EXECUTE FUNCTION public.consume_virtual_result();
CREATE FUNCTION public.cancel_virtual_session(actor uuid,rid uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.virtual_sessions; r record; g integer; res integer;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT * INTO s FROM public.virtual_sessions WHERE room_id=rid FOR UPDATE;
 IF s.room_id IS NULL THEN RAISE EXCEPTION 'Session missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.virtual_reservations WHERE room_id=rid AND user_id=actor) AND NOT public.has_role(actor,'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 IF s.status='cancelled' THEN RETURN; END IF;
 PERFORM id FROM public.rooms WHERE id=rid AND status='waiting' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.game_state WHERE room_id=rid) THEN RAISE EXCEPTION 'An active game cannot be cancelled'; END IF;
 FOR r IN SELECT * FROM public.virtual_reservations WHERE room_id=rid AND status='reserved' ORDER BY user_id LOOP
  PERFORM coins FROM public.wallets WHERE user_id=r.user_id FOR UPDATE;
  SELECT game_coins,reserved_coins INTO g,res FROM public.virtual_wallets WHERE user_id=r.user_id FOR UPDATE;
  UPDATE public.virtual_wallets SET game_coins=game_coins+r.amount,reserved_coins=reserved_coins-r.amount WHERE user_id=r.user_id;
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference,room_id) VALUES(r.user_id,'game',r.amount,g,g+r.amount,'Reservation released','release:'||rid||':'||r.user_id||':game',rid),(r.user_id,'reserved',-r.amount,res,res-r.amount,'Reservation released','release:'||rid||':'||r.user_id||':reserved',rid);
  UPDATE public.virtual_reservations SET status='released' WHERE room_id=rid AND user_id=r.user_id;
 END LOOP;
 UPDATE public.virtual_sessions SET status='cancelled',completed_at=now() WHERE room_id=rid;
 UPDATE public.rooms SET status='finished' WHERE id=rid;
 INSERT INTO public.admin_audit(admin_id,action,details) SELECT actor,'virtual_cancel',jsonb_build_object('room_id',rid) WHERE public.has_role(actor,'admin');
END $$;
REVOKE ALL ON FUNCTION public.cancel_virtual_session(uuid,uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.cancel_virtual_session(uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.virtual_session_user_lock() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN PERFORM pg_advisory_xact_lock(hashtext('virtual-user:'||NEW.user_id)); IF EXISTS(SELECT 1 FROM public.virtual_reservations v JOIN public.virtual_sessions s ON s.room_id=v.room_id WHERE v.user_id=NEW.user_id AND v.room_id<>NEW.room_id AND v.status='reserved' AND s.status IN ('reserved','playing')) THEN RAISE EXCEPTION 'Rejoin your existing chip session'; END IF; RETURN NEW; END $$;
CREATE TRIGGER virtual_single_reservation BEFORE INSERT ON public.virtual_reservations FOR EACH ROW EXECUTE FUNCTION public.virtual_session_user_lock();
CREATE FUNCTION public.virtual_reconciliation(actor uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' OR NOT public.has_role(actor,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT jsonb_build_object('pool',coalesce(sum(pool),0),'allocation',coalesce(sum(allocation),0),'human_prize',coalesce(sum(human_prize),0),'computer_prize',coalesce(sum(computer_prize),0),'settlement_mismatches',count(*) FILTER(WHERE pool<>allocation+human_prize+computer_prize)) INTO result FROM public.virtual_sessions WHERE status='settled';
 RETURN result||jsonb_build_object('reserved',coalesce((SELECT sum(amount) FROM public.virtual_reservations WHERE status='reserved'),0),'reservation_mismatches',(SELECT count(*) FROM public.virtual_wallets w WHERE w.reserved_coins<>coalesce((SELECT sum(amount) FROM public.virtual_reservations v WHERE v.user_id=w.user_id AND v.status='reserved'),0)),'allocation_mismatches',(SELECT count(*) FROM public.virtual_sessions s WHERE s.status='settled' AND (s.allocation<>coalesce((SELECT sum(amount) FROM public.virtual_internal_allocations WHERE room_id=s.room_id AND kind='allocation'),0) OR s.computer_prize<>coalesce((SELECT sum(amount) FROM public.virtual_internal_allocations WHERE room_id=s.room_id AND kind='computer_prize'),0))));
END $$;
REVOKE ALL ON FUNCTION public.virtual_reconciliation(uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.virtual_reconciliation(uuid) TO service_role;
REVOKE ALL ON public.virtual_wallets,public.virtual_entry_tiers,public.virtual_sessions,public.virtual_reservations,public.virtual_coin_movements,public.virtual_internal_allocations FROM anon,authenticated;
GRANT SELECT ON public.virtual_wallets,public.virtual_entry_tiers,public.virtual_sessions,public.virtual_reservations,public.virtual_coin_movements,public.virtual_internal_allocations TO authenticated;
GRANT ALL ON public.virtual_wallets,public.virtual_entry_tiers,public.virtual_sessions,public.virtual_reservations,public.virtual_coin_movements,public.virtual_internal_allocations TO service_role;
CREATE OR REPLACE FUNCTION public.consume_virtual_result() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN PERFORM public.settle_virtual_session(NEW.room_id); UPDATE public.virtual_sessions SET status='playing' WHERE room_id=NEW.room_id AND status='reserved' AND EXISTS(SELECT 1 FROM public.rooms WHERE id=NEW.room_id AND status='playing'); RETURN NEW; END $$;

-- Chip rooms are never idle-closed (their entries are reserved until the verified result or an explicit cancel).
CREATE OR REPLACE FUNCTION public.expire_idle_rooms() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  UPDATE public.rooms r SET status = 'finished', version = version + 1
  WHERE r.kind = 'friends'
    AND NOT EXISTS (SELECT 1 FROM public.virtual_sessions s WHERE s.room_id = r.id)
    AND ((r.status = 'waiting' AND r.last_active_at < now() - interval '30 minutes')
      OR (r.status = 'playing' AND coalesce((SELECT g.updated_at FROM public.game_state g WHERE g.room_id = r.id), r.last_active_at) < now() - interval '30 minutes'));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Admin force close of a chip room: every unspent reservation goes back to the player's Game Wallet, once, and the session is marked cancelled.
CREATE FUNCTION public.admin_release_virtual_session(actor uuid, rid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.virtual_sessions; r record; g integer; res integer; released integer := 0;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' OR NOT public.has_role(actor,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT * INTO s FROM public.virtual_sessions WHERE room_id=rid FOR UPDATE;
 IF s.room_id IS NULL OR s.status IN ('settled','cancelled') THEN RETURN 0; END IF;
 FOR r IN SELECT * FROM public.virtual_reservations WHERE room_id=rid AND status='reserved' ORDER BY user_id LOOP
  PERFORM coins FROM public.wallets WHERE user_id=r.user_id FOR UPDATE;
  SELECT game_coins,reserved_coins INTO g,res FROM public.virtual_wallets WHERE user_id=r.user_id FOR UPDATE;
  UPDATE public.virtual_wallets SET game_coins=game_coins+r.amount,reserved_coins=reserved_coins-r.amount WHERE user_id=r.user_id;
  INSERT INTO public.virtual_coin_movements(user_id,pocket,amount,balance_before,balance_after,kind,reference,room_id) VALUES(r.user_id,'game',r.amount,g,g+r.amount,'Reservation released (table closed)','release:'||rid||':'||r.user_id||':game',rid),(r.user_id,'reserved',-r.amount,res,res-r.amount,'Reservation released (table closed)','release:'||rid||':'||r.user_id||':reserved',rid);
  UPDATE public.virtual_reservations SET status='released' WHERE room_id=rid AND user_id=r.user_id;
  released := released + 1;
 END LOOP;
 UPDATE public.virtual_sessions SET status='cancelled',completed_at=now() WHERE room_id=rid;
 INSERT INTO public.admin_audit(admin_id,action,details) VALUES(actor,'virtual_release',jsonb_build_object('room_id',rid,'released',released));
 RETURN released;
END $$;
REVOKE ALL ON FUNCTION public.admin_release_virtual_session(uuid,uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.admin_release_virtual_session(uuid,uuid) TO service_role;
