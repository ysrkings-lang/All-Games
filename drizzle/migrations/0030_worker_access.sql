-- 0030: lets the background worker (src/server/worker.ts) advance Aviator and settle Roulette. NOT APPLIED by Claude: review it, then run it once in the Supabase SQL editor.
-- Found by testing with the service role: av_engine_tick answers "permission denied", and rl_settle_due() only settles the signed-in player's own rounds
-- ("Authentication required" without a player). Nothing about how players play changes.
--   1. av_engine_tick(boolean): EXECUTE for service_role (it keeps its own advisory lock, so a worker tick and a player tick never overlap).
--   2. rl_settle_user(user): the settlement of rl_settle_due() for ONE named player (same statements, same row locks, same unique keys). service_role only.
--   3. rl_settle_all_due(): for every player with a spin that has finished, calls rl_settle_user. service_role only. Returns how many players it settled.
-- Rollback: DROP FUNCTION public.rl_settle_all_due(); DROP FUNCTION public.rl_settle_user(uuid); REVOKE EXECUTE ON FUNCTION public.av_engine_tick(boolean) FROM service_role;

GRANT EXECUTE ON FUNCTION public.av_engine_tick(boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.rl_settle_user(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r rl_rounds%rowtype; w rl_wallets%rowtype; u uuid:=p_user;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT * INTO w FROM rl_wallets WHERE user_id=u FOR UPDATE;
 FOR r IN SELECT * FROM rl_rounds WHERE user_id=u AND status='spinning' AND spin_ends_at<=now() ORDER BY created_at FOR UPDATE LOOP
  UPDATE rl_wallets SET available_coins=available_coins+r.total_payout,reserved_coins=reserved_coins-r.total_wagered,total_won=total_won+r.total_payout,updated_at=now() WHERE user_id=u RETURNING * INTO w;
  INSERT INTO rl_transactions(user_id,tx_type,amount,balance_after,reference_id,description,idempotency_key) VALUES(u,CASE WHEN r.total_payout>0 THEN 'bet_win' ELSE 'bet_loss' END,r.total_payout,w.available_coins,r.id::text,'Round #'||r.round_number||' settled: '||r.winning_number,'settle-'||r.id);
  INSERT INTO rl_settlements(round_id,user_id,stake,payout,balance_after) VALUES(r.id,u,r.total_wagered,r.total_payout,w.available_coins);
  INSERT INTO rl_results(round_id,winning_number,winning_color) VALUES(r.id,r.winning_number,r.winning_color);
  INSERT INTO rl_stats(user_id,rounds_played,bets_placed,bets_won,chips_used,chips_won) SELECT u,1,count(*),count(*) FILTER(WHERE payout>0),r.total_wagered,r.total_payout FROM rl_bets WHERE round_id=r.id ON CONFLICT(user_id) DO UPDATE SET rounds_played=rl_stats.rounds_played+1,bets_placed=rl_stats.bets_placed+excluded.bets_placed,bets_won=rl_stats.bets_won+excluded.bets_won,chips_used=rl_stats.chips_used+excluded.chips_used,chips_won=rl_stats.chips_won+excluded.chips_won,updated_at=now();
  UPDATE rl_rounds SET status='completed',completed_at=now() WHERE id=r.id;
  UPDATE rl_sessions SET status='completed' WHERE round_id=r.id;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.rl_settle_all_due() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid; n integer:=0;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 FOR u IN SELECT DISTINCT user_id FROM rl_rounds WHERE status='spinning' AND spin_ends_at<=now() LOOP
  PERFORM public.rl_settle_user(u); n:=n+1;
 END LOOP;
 RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.rl_settle_user(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.rl_settle_all_due() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rl_settle_user(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rl_settle_all_due() TO service_role;
