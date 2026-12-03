-- 0024 Teen Patti, merged into the JSK platform (from the separate "jskteenpatti" project).
-- NOT applied automatically: run once in the Supabase SQL editor.
--
-- Teen Patti keeps its own FREE virtual chips (25,000 welcome chips, daily rewards): they are NOT the Rummy coin wallet and have no cash value.
-- Everything is new and prefixed tp_ so nothing of Rummy is touched:
--   tp_players (chips and stats per player), tp_wallet_transactions, tp_modes, tp_tables, tp_seats, tp_rounds, tp_hands (server only),
--   tp_events, tp_history, tp_announcements, tp_support, tp_alerts.
-- Login, roles (has_role) and the profiles table are the platform's own; the project's old Teen Patti login/profile tables are not used.
-- A player row is created by the server the first time the player opens Teen Patti (welcome chips credited once).
-- Rollback (only while no table has been played): DROP the tp_ tables listed above (children first).

CREATE TABLE public.tp_players (
  id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  username text UNIQUE NOT NULL,
  display_name text NOT NULL,
  avatar_id text NOT NULL DEFAULT 'royal-king',
  chips bigint NOT NULL DEFAULT 25000 CHECK (chips >= 0),
  games_played integer NOT NULL DEFAULT 0,
  games_won integer NOT NULL DEFAULT 0,
  games_lost integer NOT NULL DEFAULT 0,
  total_winnings bigint NOT NULL DEFAULT 0,
  daily_streak integer NOT NULL DEFAULT 0,
  last_daily_claim_at timestamptz,
  sound_enabled boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'banned')),
  ban_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.tp_players TO authenticated;
GRANT ALL ON public.tp_players TO service_role;
ALTER TABLE public.tp_players ENABLE ROW LEVEL SECURITY;
CREATE POLICY tp_players_read ON public.tp_players FOR SELECT TO authenticated USING (true);

CREATE TABLE public.tp_wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('welcome_bonus', 'daily_reward', 'promo_bonus', 'table_bet', 'table_win', 'admin_credit', 'admin_debit')),
  amount bigint NOT NULL,
  balance_after bigint NOT NULL,
  description text NOT NULL,
  reference_id text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.tp_wallet_transactions TO authenticated;
GRANT ALL ON public.tp_wallet_transactions TO service_role;
ALTER TABLE public.tp_wallet_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tp_wallet_read ON public.tp_wallet_transactions FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
CREATE INDEX idx_tp_wallet_user_created ON public.tp_wallet_transactions(user_id, created_at DESC);
CREATE UNIQUE INDEX tp_welcome_once ON public.tp_wallet_transactions(user_id) WHERE type = 'welcome_bonus';

-- 4. Game modes
CREATE TABLE public.tp_modes (
  id text PRIMARY KEY,
  name text NOT NULL,
  tagline text NOT NULL,
  description text NOT NULL,
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  min_boot bigint NOT NULL DEFAULT 100,
  max_boot bigint NOT NULL DEFAULT 10000,
  max_players integer NOT NULL DEFAULT 6 CHECK (max_players BETWEEN 2 AND 6),
  cards_per_player integer NOT NULL DEFAULT 3 CHECK (cards_per_player IN (3, 6)),
  turn_seconds integer NOT NULL DEFAULT 25 CHECK (turn_seconds BETWEEN 10 AND 60),
  enabled boolean NOT NULL DEFAULT true,
  featured boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.tp_modes TO anon, authenticated;
GRANT ALL ON public.tp_modes TO service_role;

ALTER TABLE public.tp_modes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view game modes"
  ON public.tp_modes FOR SELECT TO anon, authenticated
  USING (true);

INSERT INTO public.tp_modes (id, name, tagline, description, rules, min_boot, max_boot, max_players, cards_per_player, turn_seconds, enabled, featured, sort_order) VALUES
  ('classic', 'Classic Teen Patti', 'Pure 3-Card Royal Standard', 'Traditional Indian 3-card Teen Patti with Blind, Seen, Chaal, Side Show, and Show. Highest hand takes the pot.', '{"jokers":[],"lowestWins":false,"target999":false,"sixCardSplit":false}', 100, 10000, 6, 3, 25, true, true, 1),
  ('joker', 'Joker Teen Patti', 'Wild Card Majesty', 'One random rank is drawn as a live Joker each round and substitutes for any card to complete your strongest 3-card hand.', '{"jokers":["random"],"lowestWins":false,"target999":false,"sixCardSplit":false}', 200, 10000, 6, 3, 25, true, true, 2),
  ('muflis', 'Muflis', 'Lowest Hand Wins', 'Reverse rankings! The weakest traditional Teen Patti hand wins the entire pot. Avoid pairs and sequences.', '{"jokers":[],"lowestWins":true,"target999":false,"sixCardSplit":false}', 100, 5000, 6, 3, 25, true, true, 3),
  ('ak47', 'AK47', 'A, K, 4 & 7 Are Wild', 'Every Ace, King, 4, and 7 in your hand acts as a wild joker, creating explosive Trails and Pure Sequences.', '{"jokers":["A","K","4","7"],"lowestWins":false,"target999":false,"sixCardSplit":false}', 250, 10000, 6, 3, 25, true, true, 4),
  ('999', '999 Royal', 'Closest to 9-9-9 Wins', 'Cards form a 3-digit number (A=1, 10/J/Q/K=0, 2-9=face value) arranged highest first. Closest to 999 wins!', '{"jokers":[],"lowestWins":false,"target999":true,"sixCardSplit":false}', 200, 5000, 6, 3, 25, true, false, 5),
  ('6patti', '6 Patti', 'Six Cards, Best Three', 'Each player is dealt 6 cards and the server automatically evaluates their strongest 3-card combination at Showdown.', '{"jokers":[],"lowestWins":false,"target999":false,"sixCardSplit":true}', 500, 10000, 6, 6, 30, true, true, 6),
  ('private', 'Private Table', 'Invite Friends by Room Code', 'Host a private room with custom boot stakes, game rules, and a 6-character invite code for friends.', '{"jokers":[],"lowestWins":false,"target999":false,"sixCardSplit":false,"privateOnly":true}', 100, 10000, 6, 3, 30, true, false, 7);

-- 5. Game tables
CREATE TABLE public.tp_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  mode_id text NOT NULL REFERENCES public.tp_modes(id),
  is_private boolean NOT NULL DEFAULT false,
  room_code text UNIQUE,
  boot_amount bigint NOT NULL DEFAULT 100 CHECK (boot_amount > 0),
  min_entry_chips bigint NOT NULL DEFAULT 1000 CHECK (min_entry_chips >= 0),
  max_players integer NOT NULL DEFAULT 6 CHECK (max_players BETWEEN 2 AND 6),
  chaal_limit bigint NOT NULL DEFAULT 3200,
  pot_limit bigint NOT NULL DEFAULT 25600,
  turn_seconds integer NOT NULL DEFAULT 25,
  joker_rank text,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'showdown', 'closed')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  current_round_id uuid,
  round_number integer NOT NULL DEFAULT 0,
  dealer_seat integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.tp_tables TO anon, authenticated;
GRANT ALL ON public.tp_tables TO service_role;

ALTER TABLE public.tp_tables ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view active public tables or joined private tables"
  ON public.tp_tables FOR SELECT TO anon, authenticated
  USING (status <> 'closed' OR (auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin')));

INSERT INTO public.tp_tables (name, mode_id, is_private, boot_amount, min_entry_chips, max_players, chaal_limit, pot_limit, turn_seconds, status) VALUES
  ('Royal Emerald Lounge', 'classic', false, 100, 1000, 6, 3200, 25600, 25, 'waiting'),
  ('Maharaja Gold Classic', 'classic', false, 500, 5000, 6, 16000, 128000, 25, 'waiting'),
  ('Crown Joker Salon', 'joker', false, 200, 2000, 6, 6400, 51200, 25, 'waiting'),
  ('Muflis Velvet Room', 'muflis', false, 100, 1000, 6, 3200, 25600, 25, 'waiting'),
  ('AK47 High Stakes', 'ak47', false, 250, 2500, 6, 8000, 64000, 25, 'waiting'),
  ('Triple Nine Imperial', '999', false, 200, 2000, 6, 6400, 51200, 25, 'waiting'),
  ('6 Patti Grand Table', '6patti', false, 500, 5000, 6, 16000, 128000, 30, 'waiting');

-- 6. Table seats
CREATE TABLE public.tp_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id uuid NOT NULL REFERENCES public.tp_tables(id) ON DELETE CASCADE,
  seat_index integer NOT NULL CHECK (seat_index BETWEEN 0 AND 5),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_bot boolean NOT NULL DEFAULT false,
  bot_name text,
  bot_avatar text,
  bot_chips bigint NOT NULL DEFAULT 50000,
  status text NOT NULL DEFAULT 'seated' CHECK (status IN ('seated', 'playing', 'packed', 'disconnected')),
  is_seen boolean NOT NULL DEFAULT false,
  total_bet bigint NOT NULL DEFAULT 0,
  last_action text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (table_id, seat_index)
);

GRANT SELECT ON public.tp_seats TO anon, authenticated;
GRANT ALL ON public.tp_seats TO service_role;

ALTER TABLE public.tp_seats ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view table seats"
  ON public.tp_seats FOR SELECT TO anon, authenticated
  USING (true);

CREATE INDEX idx_tp_seats_table ON public.tp_seats(table_id);
CREATE INDEX idx_tp_seats_user ON public.tp_seats(user_id);

-- 7. Game rounds
CREATE TABLE public.tp_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id uuid NOT NULL REFERENCES public.tp_tables(id) ON DELETE CASCADE,
  mode_id text NOT NULL REFERENCES public.tp_modes(id),
  round_number integer NOT NULL,
  boot_amount bigint NOT NULL,
  current_stake bigint NOT NULL,
  pot bigint NOT NULL DEFAULT 0,
  joker_card jsonb,
  dealer_seat integer NOT NULL DEFAULT 0,
  current_turn_seat integer,
  turn_deadline_at timestamptz,
  side_show_from_seat integer,
  side_show_to_seat integer,
  status text NOT NULL DEFAULT 'playing' CHECK (status IN ('playing', 'showdown', 'finished', 'cancelled')),
  winner_seat integer,
  winner_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  winner_name text,
  winner_hand_label text,
  revealed_hands jsonb,
  seed_hash text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

GRANT SELECT ON public.tp_rounds TO authenticated;
GRANT ALL ON public.tp_rounds TO service_role;

ALTER TABLE public.tp_rounds ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view rounds"
  ON public.tp_rounds FOR SELECT TO authenticated
  USING (true);

CREATE INDEX idx_tp_rounds_table ON public.tp_rounds(table_id, started_at DESC);

-- 8. Private round hands (server-only access — never directly exposed to clients!)
CREATE TABLE public.tp_hands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.tp_rounds(id) ON DELETE CASCADE,
  table_id uuid NOT NULL REFERENCES public.tp_tables(id) ON DELETE CASCADE,
  seat_index integer NOT NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  cards jsonb NOT NULL,
  selected_cards jsonb,
  hand_rank_label text,
  hand_score bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, seat_index)
);

GRANT ALL ON public.tp_hands TO service_role;

ALTER TABLE public.tp_hands ENABLE ROW LEVEL SECURITY;

-- 9. Round audit events
CREATE TABLE public.tp_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.tp_rounds(id) ON DELETE CASCADE,
  table_id uuid NOT NULL REFERENCES public.tp_tables(id) ON DELETE CASCADE,
  seat_index integer,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  event_type text NOT NULL,
  amount bigint NOT NULL DEFAULT 0,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.tp_events TO authenticated;
GRANT ALL ON public.tp_events TO service_role;

ALTER TABLE public.tp_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view round events"
  ON public.tp_events FOR SELECT TO authenticated
  USING (true);

CREATE INDEX idx_tp_events_round ON public.tp_events(round_id, created_at ASC);

-- 10. Player game history
CREATE TABLE public.tp_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.tp_rounds(id) ON DELETE CASCADE,
  table_id uuid NOT NULL REFERENCES public.tp_tables(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mode_id text NOT NULL,
  table_name text NOT NULL,
  boot_amount bigint NOT NULL,
  result text NOT NULL CHECK (result IN ('win', 'loss', 'pack')),
  chips_delta bigint NOT NULL,
  pot_amount bigint NOT NULL,
  hand_cards jsonb NOT NULL DEFAULT '[]'::jsonb,
  hand_label text,
  winner_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.tp_history TO authenticated;
GRANT ALL ON public.tp_history TO service_role;

ALTER TABLE public.tp_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own game history"
  ON public.tp_history FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

CREATE INDEX idx_tp_history_user_created ON public.tp_history(user_id, created_at DESC);

-- 11. Announcements & Promotions
CREATE TABLE public.tp_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  badge text NOT NULL DEFAULT 'BONUS',
  bonus_chips bigint NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.tp_announcements TO anon, authenticated;
GRANT ALL ON public.tp_announcements TO service_role;

ALTER TABLE public.tp_announcements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view active announcements"
  ON public.tp_announcements FOR SELECT TO anon, authenticated
  USING (active = true OR (auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin')));

INSERT INTO public.tp_announcements (title, body, badge, bonus_chips, active) VALUES
  ('Royal Welcome Festival', 'New JSK players start with 25,000 virtual chips plus escalating 7-day login rewards up to 15,000 chips!', 'WELCOME', 25000, true),
  ('AK47 & 6 Patti Live Tables', 'Try high-action AK47 wild jokers and 6 Patti best-of-six tables with server-verified fair dealing.', 'FEATURED', 0, true);

-- 12. Support requests
CREATE TABLE public.tp_support (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  admin_reply text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.tp_support TO authenticated;
GRANT ALL ON public.tp_support TO service_role;

ALTER TABLE public.tp_support ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view own support requests"
  ON public.tp_support FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Users create own support requests"
  ON public.tp_support FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- 13. Suspicious activity alerts (Admin only)
CREATE TABLE public.tp_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high')),
  alert_type text NOT NULL,
  details text NOT NULL,
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.tp_alerts TO authenticated;
GRANT ALL ON public.tp_alerts TO service_role;

ALTER TABLE public.tp_alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins view suspicious alerts"
  ON public.tp_alerts FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- 14. Enable Realtime on live multiplayer tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.tp_tables;
ALTER PUBLICATION supabase_realtime ADD TABLE public.tp_seats;
ALTER PUBLICATION supabase_realtime ADD TABLE public.tp_rounds;
ALTER PUBLICATION supabase_realtime ADD TABLE public.tp_events;
