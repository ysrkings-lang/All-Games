-- 0026 Roulette (European, 37 numbers), merged into the JSK platform (from the separate "Roulette" project).
-- NOT applied automatically: run once in the Supabase SQL editor.
--
-- Roulette is played with FREE PRACTICE CHIPS (100 on first open). It is NOT the Rummy coin wallet: no deposit, no withdrawal, no cash value.
-- Everything is new and prefixed rl_ so nothing of Rummy, Teen Patti or Aviator is touched:
--   tables rl_wallets, rl_transactions (append-only), rl_config, rl_rounds, rl_bets (append-only), rl_sessions (private seeds), rl_results,
--          rl_settlements, rl_stats, rl_limits (daily chip limit, cooling-off, self-exclusion)
--   functions rl_open_session, rl_lock_spin (the spin result is fixed on the server from a hidden seed whose hash is shown first),
--            rl_settle_due, rl_bet_numbers (bet geometry checks), rl_uniform_number (fair 0-36), rl_ensure_player, guards.
-- Not included from the original: its CMS, support tickets, admin panel pages, notifications and bonus-settings tables.
-- Rollback (only while nobody has played): DROP the rl_ functions and tables listed above.

-- 4. Practice Wallets
create table public.rl_wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  available_coins bigint not null default 0 check (available_coins >= 0),
  reserved_coins bigint not null default 0 check (reserved_coins >= 0),
  total_won bigint not null default 0,
  total_wagered bigint not null default 0,
  updated_at timestamptz not null default now()
);

grant select on public.rl_wallets to authenticated;

grant all on public.rl_wallets to service_role;

alter table public.rl_wallets enable row level security;

create policy "Owners and admins can view wallets"
on public.rl_wallets for select to authenticated
using ((select auth.uid()) = user_id or (select public.has_role((select auth.uid()), 'admin')));

-- 7. Wallet Transactions
create table public.rl_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  tx_type text not null check (tx_type in ('registration_bonus', 'daily_bonus', 'bet_reserve', 'bet_win', 'bet_loss', 'table_return', 'admin_credit')),
  amount bigint not null,
  balance_after bigint not null,
  reference_id text,
  description text not null default '',
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create index rl_wallet_transactions_user_idx on public.rl_transactions (user_id, created_at desc);

grant select on public.rl_transactions to authenticated;

grant all on public.rl_transactions to service_role;

alter table public.rl_transactions enable row level security;

create policy "Owners and admins can view wallet transactions"
on public.rl_transactions for select to authenticated
using ((select auth.uid()) = user_id or (select public.has_role((select auth.uid()), 'admin')));

-- 8. Roulette Config (singleton)
create table public.rl_config (
  id int primary key default 1 check (id = 1),
  table_name text not null default 'Royal Palace European Table',
  betting_duration_sec int not null default 20 check (betting_duration_sec >= 5 and betting_duration_sec <= 120),
  spin_duration_sec int not null default 10 check (spin_duration_sec >= 5 and spin_duration_sec <= 20),
  result_display_sec int not null default 5 check (result_display_sec >= 3 and result_display_sec <= 20),
  min_bet int not null default 1 check (min_bet >= 1),
  max_bet int not null default 500 check (max_bet >= 10),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

grant select on public.rl_config to anon, authenticated;

grant update on public.rl_config to authenticated;

grant all on public.rl_config to service_role;

alter table public.rl_config enable row level security;

create policy "Anyone can view roulette config"
on public.rl_config for select to anon, authenticated using (true);

create policy "Admins can update roulette config"
on public.rl_config for update to authenticated
using ((select public.has_role((select auth.uid()), 'admin')))
with check ((select public.has_role((select auth.uid()), 'admin')));

insert into public.rl_config (id) values (1) on conflict (id) do nothing;

-- 9. Roulette Rounds (immutable results + provably fair seeds)
create table public.rl_rounds (
  id uuid primary key default gen_random_uuid(),
  round_number bigserial unique,
  status text not null default 'completed',
  winning_number int not null check (winning_number >= 0 and winning_number <= 36),
  winning_color text not null check (winning_color in ('green', 'red', 'black')),
  server_seed_hash text not null,
  server_seed text not null,
  client_seed text not null,
  nonce bigint not null default 1,
  total_wagered bigint not null default 0,
  total_payout bigint not null default 0,
  created_at timestamptz not null default now()
);

create index rl_roulette_rounds_created_idx on public.rl_rounds (created_at desc);

grant select on public.rl_rounds to anon, authenticated;

grant all on public.rl_rounds to service_role;

alter table public.rl_rounds enable row level security;

create policy "Anyone can view roulette rounds"
on public.rl_rounds for select to anon, authenticated using (true);

-- 10. Roulette Bets
create table public.rl_bets (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rl_rounds(id) on delete cascade,
  user_id uuid not null,
  bet_type text not null,
  bet_label text not null,
  numbers int[] not null,
  stake bigint not null check (stake > 0),
  payout_multiplier int not null,
  payout bigint not null default 0,
  status text not null default 'settled' check (status in ('won', 'lost', 'settled')),
  created_at timestamptz not null default now()
);

create index rl_roulette_bets_user_idx on public.rl_bets (user_id, created_at desc);

create index rl_roulette_bets_round_idx on public.rl_bets (round_id);

grant select on public.rl_bets to authenticated;

grant all on public.rl_bets to service_role;

alter table public.rl_bets enable row level security;

create policy "Owners and admins can view roulette bets"
on public.rl_bets for select to authenticated
using ((select auth.uid()) = user_id or (select public.has_role((select auth.uid()), 'admin')));

-- 12. Responsible Play Settings
create table public.rl_limits (
  user_id uuid primary key,
  daily_chip_limit int not null default 1000 check (daily_chip_limit >= 10),
  session_reminder_minutes int not null default 60 check (session_reminder_minutes >= 10),
  cool_off_until timestamptz,
  self_excluded boolean not null default false,
  updated_at timestamptz not null default now()
);

grant select, insert, update on public.rl_limits to authenticated;

grant all on public.rl_limits to service_role;

alter table public.rl_limits enable row level security;

create policy "Owners and admins can view responsible play"
on public.rl_limits for select to authenticated
using ((select auth.uid()) = user_id or (select public.has_role((select auth.uid()), 'admin')));

create policy "Owners can insert responsible play"
on public.rl_limits for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Owners and admins can update responsible play"
on public.rl_limits for update to authenticated
using ((select auth.uid()) = user_id or (select public.has_role((select auth.uid()), 'admin')))
with check ((select auth.uid()) = user_id or (select public.has_role((select auth.uid()), 'admin')));

ALTER TABLE public.rl_rounds ADD COLUMN user_id uuid, ADD COLUMN request_key text, ADD COLUMN spin_ends_at timestamptz, ADD COLUMN completed_at timestamptz, ADD COLUMN rng_version int NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX rl_roulette_round_request_idx ON public.rl_rounds(user_id,request_key);

CREATE INDEX rl_roulette_round_user_idx ON public.rl_rounds(user_id,created_at desc);

ALTER POLICY "Anyone can view roulette rounds" ON public.rl_rounds USING (status='completed');

CREATE TABLE public.rl_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, server_seed text NOT NULL, server_seed_hash text NOT NULL, opened_at timestamptz NOT NULL DEFAULT now(), closes_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'betting_open', round_id uuid REFERENCES public.rl_rounds(id));

GRANT ALL ON public.rl_sessions TO service_role;

ALTER TABLE public.rl_sessions ENABLE ROW LEVEL SECURITY;

CREATE INDEX rl_roulette_sessions_user_idx ON public.rl_sessions(user_id,opened_at desc);

CREATE TABLE public.rl_results (round_id uuid PRIMARY KEY REFERENCES public.rl_rounds(id), winning_number int NOT NULL, winning_color text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

GRANT SELECT ON public.rl_results TO anon,authenticated;

GRANT ALL ON public.rl_results TO service_role;

ALTER TABLE public.rl_results ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Completed results are public" ON public.rl_results FOR SELECT TO anon,authenticated USING (true);

CREATE TABLE public.rl_settlements (round_id uuid PRIMARY KEY REFERENCES public.rl_rounds(id), user_id uuid NOT NULL, stake bigint NOT NULL, payout bigint NOT NULL, balance_after bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

GRANT SELECT ON public.rl_settlements TO authenticated;

GRANT ALL ON public.rl_settlements TO service_role;

ALTER TABLE public.rl_settlements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Own or admin settlements" ON public.rl_settlements FOR SELECT TO authenticated USING (user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));

CREATE INDEX rl_roulette_settlements_user_idx ON public.rl_settlements(user_id,created_at desc);

CREATE TABLE public.rl_stats (user_id uuid PRIMARY KEY, rounds_played bigint NOT NULL DEFAULT 0, bets_placed bigint NOT NULL DEFAULT 0, bets_won bigint NOT NULL DEFAULT 0, chips_used bigint NOT NULL DEFAULT 0, chips_won bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());

GRANT SELECT ON public.rl_stats TO authenticated;

GRANT ALL ON public.rl_stats TO service_role;

ALTER TABLE public.rl_stats ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Own or admin statistics" ON public.rl_stats FOR SELECT TO authenticated USING (user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));

CREATE OR REPLACE FUNCTION public.rl_uniform_number(p_server text,p_client text,p_nonce bigint) RETURNS int LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE v_digest bytea; v_value bigint; v_counter int:=0;
BEGIN
 LOOP
  v_digest:=extensions.digest(p_server||':'||p_client||':'||p_nonce||CASE WHEN v_counter=0 THEN '' ELSE ':'||v_counter END,'sha256');
  v_value:=get_byte(v_digest,0)::bigint*16777216+get_byte(v_digest,1)::bigint*65536+get_byte(v_digest,2)::bigint*256+get_byte(v_digest,3);
  IF v_value<4294967289 THEN RETURN (v_value%37)::int; END IF;
  v_counter:=v_counter+1;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.rl_bet_numbers(p_type text,p_numbers int[]) RETURNS int[] LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE v int[]; a int; b int; n int;
BEGIN
 SELECT array_agg(x ORDER BY x) INTO v FROM (SELECT DISTINCT unnest(p_numbers) x) t;
 n:=coalesce(cardinality(v),0); a:=v[1]; b:=v[2];
 IF p_type IN ('straight','split','street','corner','six_line') THEN
  IF n<>cardinality(p_numbers) OR EXISTS(SELECT 1 FROM unnest(v) x WHERE x<0 OR x>36) THEN RAISE EXCEPTION 'Invalid bet numbers'; END IF;
  IF p_type='straight' AND n=1 THEN RETURN v; END IF;
  IF p_type='split' AND n=2 AND ((a=0 AND b IN(1,2,3)) OR (a>0 AND (b=a+3 OR (b=a+1 AND (a-1)/3=(b-1)/3)))) THEN RETURN v; END IF;
  IF p_type='street' AND n=3 AND ((v=ARRAY[0,1,2]) OR (v=ARRAY[0,2,3]) OR (a>0 AND (a-1)%3=0 AND v=ARRAY[a,a+1,a+2])) THEN RETURN v; END IF;
  IF p_type='corner' AND n=4 AND ((v=ARRAY[0,1,2,3]) OR (a>0 AND (a-1)%3<2 AND v=ARRAY[a,a+1,a+3,a+4])) THEN RETURN v; END IF;
  IF p_type='six_line' AND n=6 AND a>0 AND (a-1)%3=0 AND v=ARRAY[a,a+1,a+2,a+3,a+4,a+5] THEN RETURN v; END IF;
  RAISE EXCEPTION 'Invalid inside bet geometry';
 END IF;
 SELECT array_agg(x ORDER BY x) INTO v FROM generate_series(1,36) x WHERE
 CASE p_type WHEN 'red' THEN x=ANY(ARRAY[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36])
 WHEN 'black' THEN NOT x=ANY(ARRAY[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36])
 WHEN 'odd' THEN x%2=1 WHEN 'even' THEN x%2=0 WHEN 'low' THEN x<=18 WHEN 'high' THEN x>=19
 WHEN 'dozen_1' THEN x<=12 WHEN 'dozen_2' THEN x BETWEEN 13 AND 24 WHEN 'dozen_3' THEN x>=25
 WHEN 'column_1' THEN x%3=1 WHEN 'column_2' THEN x%3=2 WHEN 'column_3' THEN x%3=0 ELSE false END;
 IF v IS NULL THEN RAISE EXCEPTION 'Unknown bet category'; END IF;
 RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.rl_settle_due() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r rl_rounds%rowtype; w rl_wallets%rowtype; u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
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

REVOKE ALL ON FUNCTION public.rl_settle_due() FROM PUBLIC,anon;

GRANT EXECUTE ON FUNCTION public.rl_settle_due() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.rl_open_session() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); s rl_sessions%rowtype; c rl_config%rowtype; seed text;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 PERFORM public.rl_settle_due();
 PERFORM 1 FROM rl_wallets WHERE user_id=u FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=u AND email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'Verify your email before playing'; END IF;
 IF EXISTS(SELECT 1 FROM rl_rounds WHERE user_id=u AND status='spinning') THEN RAISE EXCEPTION 'Your current round is still spinning'; END IF;
 SELECT * INTO c FROM rl_config WHERE id=1;
 IF NOT c.is_active THEN RAISE EXCEPTION 'Roulette table is paused'; END IF;
 SELECT * INTO s FROM rl_sessions WHERE user_id=u AND status='betting_open' AND closes_at>now() ORDER BY opened_at DESC LIMIT 1;
 IF s.id IS NULL THEN
  UPDATE rl_sessions SET status='expired' WHERE user_id=u AND status='betting_open';
  seed:=encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO rl_sessions(user_id,server_seed,server_seed_hash,closes_at) VALUES(u,seed,encode(extensions.digest(seed,'sha256'),'hex'),now()+make_interval(secs=>c.betting_duration_sec)) RETURNING * INTO s;
 END IF;
 RETURN jsonb_build_object('id',s.id,'closesAt',s.closes_at,'serverTime',now(),'seedHash',s.server_seed_hash);
END $$;

REVOKE ALL ON FUNCTION public.rl_open_session() FROM PUBLIC,anon;

GRANT EXECUTE ON FUNCTION public.rl_open_session() TO authenticated;

CREATE OR REPLACE FUNCTION public.rl_lock_spin(p_session uuid,p_bets jsonb,p_client text,p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); w rl_wallets%rowtype; s rl_sessions%rowtype; c rl_config%rowtype; rp rl_limits%rowtype; r rl_rounds%rowtype; item jsonb; nums int[]; stake bigint; total bigint:=0; payout bigint:=0; mul int; win int; color text; used bigint; nonce_value bigint;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 PERFORM public.rl_settle_due();
 SELECT * INTO w FROM rl_wallets WHERE user_id=u FOR UPDATE;
 SELECT * INTO r FROM rl_rounds WHERE user_id=u AND request_key=p_key;
 IF r.id IS NOT NULL THEN RETURN jsonb_build_object('round',to_jsonb(r),'winningNumber',r.winning_number,'winningColor',r.winning_color,'totalStake',r.total_wagered,'totalPayout',r.total_payout,'netResult',r.total_payout-r.total_wagered,'newBalance',w.available_coins,'bets','[]'::jsonb); END IF;
 IF length(p_key)<8 OR length(p_key)>100 OR length(p_client)<1 OR length(p_client)>64 THEN RAISE EXCEPTION 'Invalid request'; END IF;
 SELECT * INTO s FROM rl_sessions WHERE id=p_session AND user_id=u FOR UPDATE;
 IF s.id IS NULL OR s.status<>'betting_open' OR now()>s.closes_at THEN RAISE EXCEPTION 'Betting has closed. Start the next round.'; END IF;
 SELECT * INTO c FROM rl_config WHERE id=1;
 SELECT * INTO rp FROM rl_limits WHERE user_id=u;
 IF NOT c.is_active THEN RAISE EXCEPTION 'Roulette table is paused'; END IF;
 IF rp.self_excluded OR rp.cool_off_until>now() THEN RAISE EXCEPTION 'Responsible play pause is active'; END IF;
 IF jsonb_typeof(p_bets)<>'array' OR jsonb_array_length(p_bets)<1 OR jsonb_array_length(p_bets)>40 THEN RAISE EXCEPTION 'Place between 1 and 40 bets'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_bets) LOOP
  stake:=(item->>'stake')::bigint;
  IF stake IS NULL OR stake<c.min_bet OR stake>c.max_bet THEN RAISE EXCEPTION 'Bet outside configured chip limits'; END IF;
  nums:=public.rl_bet_numbers(item->>'betType',ARRAY(SELECT jsonb_array_elements_text(item->'numbers')::int));
  total:=total+stake;
 END LOOP;
 SELECT coalesce(sum(total_wagered),0) INTO used FROM rl_rounds WHERE user_id=u AND created_at>=date_trunc('day',now());
 IF used+total>coalesce(rp.daily_chip_limit,1000) THEN RAISE EXCEPTION 'Daily practice chip limit reached'; END IF;
 IF w.available_coins<total THEN RAISE EXCEPTION 'Insufficient practice chips'; END IF;
 nonce_value:=(extract(epoch from s.opened_at)*1000)::bigint;
 win:=public.rl_uniform_number(s.server_seed,p_client,nonce_value);
 color:=CASE WHEN win=0 THEN 'green' WHEN win=ANY(ARRAY[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]) THEN 'red' ELSE 'black' END;
 INSERT INTO rl_rounds(user_id,request_key,status,winning_number,winning_color,server_seed_hash,server_seed,client_seed,nonce,total_wagered,spin_ends_at,rng_version) VALUES(u,p_key,'spinning',win,color,s.server_seed_hash,s.server_seed,p_client,nonce_value,total,now()+make_interval(secs=>c.spin_duration_sec),2) RETURNING * INTO r;
 FOR item IN SELECT value FROM jsonb_array_elements(p_bets) LOOP
  stake:=(item->>'stake')::bigint; nums:=public.rl_bet_numbers(item->>'betType',ARRAY(SELECT jsonb_array_elements_text(item->'numbers')::int));
  mul:=CASE item->>'betType' WHEN 'straight' THEN 35 WHEN 'split' THEN 17 WHEN 'street' THEN 11 WHEN 'corner' THEN 8 WHEN 'six_line' THEN 5 WHEN 'dozen_1' THEN 2 WHEN 'dozen_2' THEN 2 WHEN 'dozen_3' THEN 2 WHEN 'column_1' THEN 2 WHEN 'column_2' THEN 2 WHEN 'column_3' THEN 2 ELSE 1 END;
  INSERT INTO rl_bets(round_id,user_id,bet_type,bet_label,numbers,stake,payout_multiplier,payout,status) VALUES(r.id,u,item->>'betType',left(coalesce(item->>'betLabel','Practice bet'),60),nums,stake,mul,CASE WHEN win=ANY(nums) THEN stake*(mul+1) ELSE 0 END,CASE WHEN win=ANY(nums) THEN 'won' ELSE 'lost' END);
  IF win=ANY(nums) THEN payout:=payout+stake*(mul+1); END IF;
 END LOOP;
 UPDATE rl_rounds SET total_payout=payout WHERE id=r.id RETURNING * INTO r;
 UPDATE rl_wallets SET available_coins=available_coins-total,reserved_coins=reserved_coins+total,total_wagered=total_wagered+total,updated_at=now() WHERE user_id=u RETURNING * INTO w;
 INSERT INTO rl_transactions(user_id,tx_type,amount,balance_after,reference_id,description,idempotency_key) VALUES(u,'bet_reserve',-total,w.available_coins,r.id::text,'Round #'||r.round_number||' chips reserved','reserve-'||r.id);
 UPDATE rl_sessions SET status='spinning',round_id=r.id WHERE id=s.id;
 RETURN jsonb_build_object('round',to_jsonb(r),'winningNumber',win,'winningColor',color,'totalStake',total,'totalPayout',payout,'netResult',payout-total,'newBalance',w.available_coins,'bets','[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.rl_lock_spin(uuid,jsonb,text,text) FROM PUBLIC,anon;

GRANT EXECUTE ON FUNCTION public.rl_lock_spin(uuid,jsonb,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rl_reject_changes() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN RAISE EXCEPTION 'Completed results and audit records are immutable'; END $$;

CREATE OR REPLACE FUNCTION public.rl_guard_round() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF old.status='completed' OR TG_OP='DELETE' THEN RAISE EXCEPTION 'Completed rounds cannot be changed'; END IF;
 IF new.winning_number<>old.winning_number OR new.server_seed<>old.server_seed OR new.client_seed<>old.client_seed OR new.nonce<>old.nonce OR new.server_seed_hash<>old.server_seed_hash OR new.winning_color<>old.winning_color THEN RAISE EXCEPTION 'Winning results cannot be changed'; END IF;
 RETURN new;
END $$;

CREATE TRIGGER roulette_round_immutable BEFORE UPDATE OR DELETE ON public.rl_rounds FOR EACH ROW EXECUTE FUNCTION public.rl_guard_round();

CREATE TRIGGER roulette_result_immutable BEFORE UPDATE OR DELETE ON public.rl_results FOR EACH ROW EXECUTE FUNCTION public.rl_reject_changes();

CREATE TRIGGER roulette_settlement_immutable BEFORE UPDATE OR DELETE ON public.rl_settlements FOR EACH ROW EXECUTE FUNCTION public.rl_reject_changes();

CREATE INDEX rl_roulette_sessions_round_idx ON public.rl_sessions(round_id);

ALTER POLICY "Anyone can view roulette rounds" ON public.rl_rounds USING (status='completed' OR user_id=(select auth.uid()));

CREATE POLICY "Service manages private sessions" ON public.rl_sessions FOR ALL TO service_role USING(true) WITH CHECK(true);

CREATE OR REPLACE FUNCTION public.rl_guard_cooling() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF old.cool_off_until>now() AND (new.cool_off_until IS NULL OR new.cool_off_until<old.cool_off_until) THEN RAISE EXCEPTION 'An active cooling-off period cannot be shortened'; END IF;
 IF new.daily_chip_limit<10 OR new.daily_chip_limit>50000 OR new.session_reminder_minutes<10 OR new.session_reminder_minutes>240 THEN RAISE EXCEPTION 'Responsible play limit outside supported range'; END IF;
 RETURN new;
END $$;

CREATE TRIGGER roulette_cooling_guard BEFORE UPDATE ON public.rl_limits FOR EACH ROW EXECUTE FUNCTION public.rl_guard_cooling();

CREATE OR REPLACE FUNCTION public.rl_guard_config() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF new.spin_duration_sec<8 OR new.spin_duration_sec>12 OR new.min_bet>new.max_bet OR new.min_bet>100 OR new.max_bet>5000 THEN RAISE EXCEPTION 'Invalid Roulette timing or bet limits'; END IF;
 RETURN new;
END $$;

CREATE TRIGGER roulette_configuration_guard BEFORE INSERT OR UPDATE ON public.rl_config FOR EACH ROW EXECUTE FUNCTION public.rl_guard_config();

CREATE TRIGGER roulette_ledger_immutable BEFORE UPDATE OR DELETE ON public.rl_transactions FOR EACH ROW EXECUTE FUNCTION public.rl_reject_changes();

CREATE TRIGGER roulette_bets_immutable BEFORE UPDATE OR DELETE ON public.rl_bets FOR EACH ROW EXECUTE FUNCTION public.rl_reject_changes();

-- ========== PLAYER SETUP (instead of a signup trigger: Roulette is one game of the platform) ==========
-- Called once when the signed-in person opens Roulette: creates the practice wallet with 100 free practice chips (once) and the play limits.
CREATE OR REPLACE FUNCTION public.rl_ensure_player() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid := auth.uid(); v_bal bigint;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  INSERT INTO rl_wallets (user_id, available_coins) VALUES (u, 100) ON CONFLICT (user_id) DO NOTHING;
  IF FOUND THEN
    SELECT available_coins INTO v_bal FROM rl_wallets WHERE user_id = u;
    INSERT INTO rl_transactions (user_id, tx_type, amount, balance_after, description, idempotency_key)
      VALUES (u, 'registration_bonus', 100, v_bal, 'Welcome practice chips - no monetary value', 'rl-welcome:' || u);
  END IF;
  INSERT INTO rl_limits (user_id) VALUES (u) ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('balance', (SELECT available_coins FROM rl_wallets WHERE user_id = u));
END $$;
REVOKE ALL ON FUNCTION public.rl_ensure_player() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rl_ensure_player() TO authenticated;
