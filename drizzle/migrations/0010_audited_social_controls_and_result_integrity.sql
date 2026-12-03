CREATE OR REPLACE FUNCTION public.manage_social_operations(actor uuid,payload jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
IF coalesce(auth.role(),'')<>'service_role' OR NOT public.has_role(actor,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
IF payload->>'action'='suspend' THEN
IF length(trim(payload->>'reason'))<5 THEN RAISE EXCEPTION 'A reason is required'; END IF;
IF public.has_role((payload->>'user_id')::uuid,'admin') THEN RAISE EXCEPTION 'Admin accounts cannot be suspended here'; END IF;
INSERT INTO public.player_restrictions(user_id,suspended,reason,admin_id) VALUES((payload->>'user_id')::uuid,(payload->>'suspended')::boolean,payload->>'reason',actor) ON CONFLICT(user_id) DO UPDATE SET suspended=excluded.suspended,reason=excluded.reason,admin_id=actor,updated_at=now();
ELSIF payload->>'action'='countdown' THEN UPDATE public.app_settings SET result_seconds=(payload->>'seconds')::integer WHERE id=1;
ELSE RAISE EXCEPTION 'Invalid action'; END IF;
INSERT INTO public.admin_audit(admin_id,action,details) VALUES(actor,'social_'||(payload->>'action'),payload); END $$;
REVOKE ALL ON FUNCTION public.manage_social_operations(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_social_operations(uuid,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.preserve_voluntary_break() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN IF OLD.break_until>now() AND (NEW.break_until IS NULL OR NEW.break_until<OLD.break_until) THEN RAISE EXCEPTION 'An active voluntary break cannot be shortened'; END IF; RETURN NEW; END $$;
CREATE TRIGGER preserve_break BEFORE UPDATE ON public.player_session_limits FOR EACH ROW EXECUTE FUNCTION public.preserve_voluntary_break();
CREATE OR REPLACE FUNCTION public.record_game_results() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m jsonb:=NEW.state; p jsonb; s record; points integer; w integer; won boolean; final boolean; pos integer; mode_id integer; pid text;
BEGIN
IF NOT coalesce((m->>'settled')::boolean,false) THEN RETURN NEW; END IF;
mode_id:=(m->>'deals')::integer;
SELECT status='finished' INTO final FROM public.rooms WHERE id=NEW.room_id;
FOR s IN SELECT * FROM public.room_players WHERE room_id=NEW.room_id LOOP
p:=m->'table'->'players'->s.seat;pid:=p->>'id';
IF pid IS NULL THEN CONTINUE; END IF;
points:=CASE WHEN mode_id IN (101,201) THEN coalesce((m->'totals'->>pid)::integer,0) ELSE coalesce((m->'penalties'->>pid)::integer,0) END;
w:=coalesce((m->'wins'->>pid)::integer,0);
INSERT INTO public.deal_score_history(room_id,round,user_id,alias,mode,score,total_points,wins,winner) VALUES(NEW.room_id,(m->>'round')::integer,s.user_id,p->>'name',mode_id,coalesce((p->>'score')::integer,0),points,w,pid=(m->'table'->>'winner')) ON CONFLICT DO NOTHING;
IF final THEN
IF coalesce(m->'left' ? pid,false) THEN won:=false;
ELSIF mode_id IN (101,201) THEN won:=points<mode_id;
ELSIF mode_id=300 THEN won:=w>=2;
ELSIF mode_id=1 THEN won:=pid=(m->'table'->>'winner');
ELSE won:=coalesce((m->'totals'->>pid)::integer,0)=(SELECT max(value::integer) FROM jsonb_each_text(m->'totals')); END IF;
SELECT 1+count(*) INTO pos FROM jsonb_array_elements(m->'table'->'players') op WHERE NOT coalesce(m->'left' ? (op->>'id'),false) AND CASE WHEN coalesce(m->'left' ? pid,false) THEN true WHEN mode_id=300 THEN coalesce((m->'wins'->>(op->>'id'))::integer,0)>w WHEN mode_id IN (101,201) THEN coalesce((m->'totals'->>(op->>'id'))::integer,0)<points ELSE coalesce((m->'totals'->>(op->>'id'))::integer,0)>coalesce((m->'totals'->>pid)::integer,0) END;
INSERT INTO public.game_result_statements(room_id,user_id,alias,mode,player_count,result,total_points,wins,position,duration_seconds) VALUES(NEW.room_id,s.user_id,p->>'name',mode_id,jsonb_array_length(m->'table'->'players'),CASE WHEN won THEN 'Won' WHEN coalesce(m->'left' ? pid,false) THEN 'Left' ELSE 'Lost' END,points,w,pos,greatest(0,(extract(epoch FROM now())-coalesce((m->>'startedAt')::numeric/1000,extract(epoch FROM now())))::integer)) ON CONFLICT DO NOTHING;
UPDATE public.player_session_history SET ended_at=now(),last_seen_at=now() WHERE room_id=NEW.room_id AND user_id=s.user_id AND ended_at IS NULL;
END IF;
END LOOP; RETURN NEW;
END $$;
REVOKE UPDATE,DELETE ON public.game_result_statements,public.deal_score_history FROM service_role;
COMMENT ON FUNCTION public.join_coin_table(uuid,text,text,integer,integer,integer) IS 'DEPRECATED: use join_social_table with privacy and session controls';