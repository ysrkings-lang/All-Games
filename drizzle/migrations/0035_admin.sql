-- 0035: Administration (Phase 2). NOT APPLIED by Claude: read it, then run it once in the Supabase SQL editor. (The brief called this file 0034_admin.sql, but 0034 is
-- already the Rummy real-players rule, so the admin file is 0035.) Every admin page works without this file (it shows "needs migration 0035" for the part that needs it).
--   1. site_settings        key/value settings: maintenance mode, game on/off, banners, FAQ, Terms, Privacy, Roulette chip values.
--   2. announcements        notices with a start and an end date (shown on the hub).
--   3. support_tickets / support_messages   the Help inbox: a player opens a ticket, the admin replies, the player sees the reply thread.
--   4. worker_heartbeat     the background worker writes one row every 15 s so the Overview can show "last worker activity".
--   5. av_bets_paused       Aviator "pause" (av_config key 'paused'): no new person's bet is accepted while it is 'true'. Computer bets and open rounds are untouched.
--   6. tournament_admin_remove_entry(...)   an admin removes a registered person before the start (audited by the server, which writes admin_audit).
-- Nothing here touches wallets or the games' rules. Rollback: DROP the tables/functions/trigger listed above.

-- ===== 1. settings =====
CREATE TABLE IF NOT EXISTS public.site_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.site_settings TO service_role;
INSERT INTO public.site_settings (key, value) VALUES
  ('maintenance', '{"on": false, "message": "JSK Gaming is being updated. Please come back in a few minutes."}'),
  ('games', '{"rummy": true, "teenpatti": true, "aviator": true, "roulette": true}'),
  ('banners', '[]'),
  ('faq', '[]'),
  ('terms', '{"text": ""}'),
  ('privacy', '{"text": ""}'),
  ('roulette_chips', '[1, 5, 10, 25, 50, 100]')
ON CONFLICT (key) DO NOTHING;

-- ===== 2. announcements =====
CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 2000),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.announcements TO service_role;

-- ===== 3. support =====
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 120),
  category text NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'payment', 'game', 'account', 'dispute')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_tickets_user_idx ON public.support_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON public.support_tickets (status, updated_at DESC);
CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  from_admin boolean NOT NULL DEFAULT false,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx ON public.support_messages (ticket_id, created_at);
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.support_tickets, public.support_messages TO service_role;

-- ===== 4. worker heartbeat =====
CREATE TABLE IF NOT EXISTS public.worker_heartbeat (
  id integer PRIMARY KEY CHECK (id = 1),
  at timestamptz NOT NULL DEFAULT now(),
  info jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.worker_heartbeat ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.worker_heartbeat TO service_role;

-- ===== 5. Aviator pause =====
CREATE OR REPLACE FUNCTION public.av_block_when_paused() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT NEW.is_bot AND coalesce((SELECT value #>> '{}' FROM public.av_config WHERE key = 'paused'), 'false') = 'true' THEN
    RAISE EXCEPTION 'Aviator is paused by the administrator';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS av_bets_paused ON public.av_bets;
CREATE TRIGGER av_bets_paused BEFORE INSERT ON public.av_bets FOR EACH ROW EXECUTE FUNCTION public.av_block_when_paused();

-- ===== 6. remove a tournament participant =====
CREATE OR REPLACE FUNCTION public.tournament_admin_remove_entry(tid uuid, entry uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE t public.social_tournaments; removed uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO t FROM public.social_tournaments WHERE id = tid FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Tournament not found'; END IF;
  IF t.status <> 'registration' THEN RAISE EXCEPTION 'People can only be removed while registration is open'; END IF;
  DELETE FROM public.tournament_entries WHERE tournament_id = tid AND id = entry RETURNING id INTO removed;
  IF removed IS NULL THEN RAISE EXCEPTION 'That entry was not found'; END IF;
  RETURN removed;
END $function$;
REVOKE ALL ON FUNCTION public.tournament_admin_remove_entry(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tournament_admin_remove_entry(uuid, uuid) TO service_role;
