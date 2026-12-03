CREATE TABLE public.social_tournaments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),host_id uuid NOT NULL REFERENCES public.profiles(id),title text NOT NULL,capacity integer NOT NULL DEFAULT 4 CHECK(capacity IN (4,8)),status text NOT NULL DEFAULT 'registration' CHECK(status IN ('registration','playing','finished')),winner_id uuid REFERENCES public.profiles(id),created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.social_tournaments TO authenticated; GRANT ALL ON public.social_tournaments TO service_role;
ALTER TABLE public.social_tournaments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tournament_list ON public.social_tournaments FOR SELECT TO authenticated USING(status IN ('registration','playing','finished'));
CREATE TABLE public.tournament_entries (tournament_id uuid NOT NULL REFERENCES public.social_tournaments(id),user_id uuid NOT NULL REFERENCES public.profiles(id),alias text NOT NULL,seed integer NOT NULL,status text NOT NULL DEFAULT 'Registered',PRIMARY KEY(tournament_id,user_id),UNIQUE(tournament_id,seed));
GRANT SELECT ON public.tournament_entries TO authenticated; GRANT ALL ON public.tournament_entries TO service_role;
ALTER TABLE public.tournament_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY tournament_entry_read ON public.tournament_entries FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE TABLE public.tournament_matches (tournament_id uuid NOT NULL REFERENCES public.social_tournaments(id),round integer NOT NULL,slot integer NOT NULL,room_id uuid NOT NULL UNIQUE REFERENCES public.rooms(id),player_a uuid REFERENCES public.profiles(id),player_b uuid REFERENCES public.profiles(id),winner_id uuid REFERENCES public.profiles(id),PRIMARY KEY(tournament_id,round,slot));
GRANT SELECT ON public.tournament_matches TO authenticated; GRANT ALL ON public.tournament_matches TO service_role;
ALTER TABLE public.tournament_matches ENABLE ROW LEVEL SECURITY;
CREATE POLICY tournament_match_read ON public.tournament_matches FOR SELECT TO authenticated USING(player_a=auth.uid() OR player_b=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE OR REPLACE FUNCTION public.tournament_action(uid uuid,payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.social_tournaments; tid uuid; n integer; a text; r integer; j integer; num integer; rid uuid; pa uuid; pb uuid; tm public.tournament_matches;
BEGIN
IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF EXISTS(SELECT 1 FROM public.player_restrictions WHERE user_id=uid AND suspended) OR EXISTS(SELECT 1 FROM public.player_session_limits WHERE user_id=uid AND break_until>now()) THEN RAISE EXCEPTION 'Your account cannot enter a tournament now'; END IF;
IF payload->>'action'='create' THEN
IF length(trim(payload->>'title')) NOT BETWEEN 3 AND 60 OR (payload->>'capacity')::integer NOT IN (4,8) THEN RAISE EXCEPTION 'Choose a valid tournament'; END IF;
INSERT INTO public.social_tournaments(host_id,title,capacity) VALUES(uid,payload->>'title',(payload->>'capacity')::integer) RETURNING id INTO tid;
ELSE tid:=(payload->>'id')::uuid; END IF;
SELECT * INTO t FROM public.social_tournaments WHERE id=tid FOR UPDATE; IF t.id IS NULL THEN RAISE EXCEPTION 'Tournament not found'; END IF;
IF payload->>'action' IN ('create','join') THEN
IF t.status<>'registration' THEN RAISE EXCEPTION 'Registration closed'; END IF;
IF EXISTS(SELECT 1 FROM public.tournament_entries WHERE tournament_id=tid AND user_id=uid) THEN RETURN tid; END IF;
SELECT count(*) INTO n FROM public.tournament_entries WHERE tournament_id=tid; IF n>=t.capacity THEN RAISE EXCEPTION 'Tournament full'; END IF;
INSERT INTO public.player_aliases(user_id) VALUES(uid) ON CONFLICT DO NOTHING; SELECT alias INTO a FROM public.player_aliases WHERE user_id=uid;
INSERT INTO public.tournament_entries(tournament_id,user_id,alias,seed) VALUES(tid,uid,a,n);
ELSIF payload->>'action'='start' THEN
IF t.host_id<>uid OR t.status<>'registration' THEN RAISE EXCEPTION 'Only the host can start registration'; END IF;
SELECT count(*) INTO n FROM public.tournament_entries WHERE tournament_id=tid; IF n<>t.capacity THEN RAISE EXCEPTION 'Wait for all registered players'; END IF;
r:=1;num:=t.capacity/2;
WHILE num>=1 LOOP
FOR j IN 0..num-1 LOOP
INSERT INTO public.rooms(host_id,kind,mode,capacity,match_coins,turn_seconds) VALUES(uid,'friends',1,2,1000,30) RETURNING id INTO rid;
pa:=NULL;pb:=NULL;
IF r=1 THEN SELECT user_id INTO pa FROM public.tournament_entries WHERE tournament_id=tid AND seed=j*2; SELECT user_id INTO pb FROM public.tournament_entries WHERE tournament_id=tid AND seed=j*2+1; END IF;
INSERT INTO public.tournament_matches(tournament_id,round,slot,room_id,player_a,player_b) VALUES(tid,r,j,rid,pa,pb);
END LOOP;r:=r+1;num:=num/2;END LOOP;
UPDATE public.social_tournaments SET status='playing' WHERE id=tid;
UPDATE public.tournament_entries SET status='Playing' WHERE tournament_id=tid;
ELSIF payload->>'action'='enter' THEN
SELECT * INTO tm FROM public.tournament_matches WHERE tournament_id=tid AND room_id=(payload->>'room_id')::uuid FOR UPDATE;
IF tm.room_id IS NULL OR (uid IS DISTINCT FROM tm.player_a AND uid IS DISTINCT FROM tm.player_b) OR tm.winner_id IS NOT NULL OR tm.player_a IS NULL OR tm.player_b IS NULL THEN RAISE EXCEPTION 'Your next table is not ready'; END IF;
SELECT alias INTO a FROM public.player_aliases WHERE user_id=uid;
INSERT INTO public.room_players(room_id,user_id,seat,display_name) VALUES(tm.room_id,uid,CASE WHEN uid=tm.player_a THEN 0 ELSE 1 END,a) ON CONFLICT DO NOTHING;
UPDATE public.rooms SET version=version+1 WHERE id=tm.room_id AND status='waiting'; RETURN tm.room_id;
ELSE RAISE EXCEPTION 'Invalid tournament action'; END IF;RETURN tid;END $$;
REVOKE ALL ON FUNCTION public.tournament_action(uuid,jsonb) FROM PUBLIC,anon,authenticated;GRANT EXECUTE ON FUNCTION public.tournament_action(uuid,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.advance_tournament_winner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tm public.tournament_matches; next_room uuid;
BEGIN
IF NEW.result<>'Won' THEN RETURN NEW; END IF;
SELECT * INTO tm FROM public.tournament_matches WHERE room_id=NEW.room_id FOR UPDATE;
IF tm.room_id IS NULL OR tm.winner_id IS NOT NULL THEN RETURN NEW; END IF;
UPDATE public.tournament_matches SET winner_id=NEW.user_id WHERE room_id=NEW.room_id;
UPDATE public.tournament_entries SET status='Eliminated' WHERE tournament_id=tm.tournament_id AND user_id IN (tm.player_a,tm.player_b) AND user_id<>NEW.user_id;
SELECT room_id INTO next_room FROM public.tournament_matches WHERE tournament_id=tm.tournament_id AND round=tm.round+1 AND slot=tm.slot/2 FOR UPDATE;
IF next_room IS NULL THEN UPDATE public.social_tournaments SET status='finished',winner_id=NEW.user_id WHERE id=tm.tournament_id; UPDATE public.tournament_entries SET status='Champion' WHERE tournament_id=tm.tournament_id AND user_id=NEW.user_id;
ELSE
IF tm.slot%2=0 THEN UPDATE public.tournament_matches SET player_a=NEW.user_id WHERE room_id=next_room; ELSE UPDATE public.tournament_matches SET player_b=NEW.user_id WHERE room_id=next_room; END IF;
END IF;RETURN NEW;END $$;
CREATE TRIGGER verified_tournament_winner AFTER INSERT ON public.game_result_statements FOR EACH ROW EXECUTE FUNCTION public.advance_tournament_winner();
CREATE TABLE public.player_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES public.profiles(id),kind text NOT NULL CHECK(kind IN ('complaint','game_error')),body text NOT NULL,room_id uuid REFERENCES public.rooms(id),status text NOT NULL DEFAULT 'open',resolution text,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.player_reports TO authenticated;GRANT ALL ON public.player_reports TO service_role;
ALTER TABLE public.player_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_report ON public.player_reports FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE OR REPLACE FUNCTION public.resolve_player_report(actor uuid,rid uuid,note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN IF coalesce(auth.role(),'')<>'service_role' OR NOT public.has_role(actor,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;IF length(trim(note))<5 THEN RAISE EXCEPTION 'Resolution required'; END IF; UPDATE public.player_reports SET status='resolved',resolution=note WHERE id=rid;IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;INSERT INTO public.admin_audit(admin_id,action,details) VALUES(actor,'resolve_report',jsonb_build_object('report_id',rid,'resolution',note));END $$;
REVOKE ALL ON FUNCTION public.resolve_player_report(uuid,uuid,text) FROM PUBLIC,anon,authenticated;GRANT EXECUTE ON FUNCTION public.resolve_player_report(uuid,uuid,text) TO service_role;