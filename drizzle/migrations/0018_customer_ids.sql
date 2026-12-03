-- 0018: a permanent customer ID for every player: "YG" + 6 digits, starting at YG100001.
--
-- STATUS: NOT APPLIED. Review first, then apply in one transaction:
--   psql -1 -v ON_ERROR_STOP=1 -f drizzle/migrations/0018_customer_ids.sql
--   (or paste the whole file into the Supabase SQL Editor and run it)
--
-- What it does
--   1. Sequence customer_id_seq starts at 100001 (6 digits up to 999999, no wrap-around).
--   2. profiles.customer_id text: UNIQUE, NOT NULL, format-checked ('YG' + 6 digits), default 'YG' || nextval(...).
--      Every place that creates a profile (the signup trigger, the app's profile upsert, admin tools) gets the ID from this default.
--      The application never makes up an ID.
--   3. Existing profiles are numbered in the order they were created (created_at, then id), so the oldest player is YG100001.
--      The number of profiles numbered is reported as a NOTICE (a count only, no player data).
--   4. The ID can never change: an UPDATE that touches customer_id is refused, for every role.
--   5. New players with no name of their own are called "Player YG100023", and their private table alias is "Player YG100023"
--      (instead of "Player" / "Player_<random>"). Existing names and aliases are NOT changed.
--
-- What it does NOT change
--   Wallets, coins, payments, games, existing display names, existing table aliases, login history.
--
-- Capacity: 900,000 IDs (YG100001 to YG999999). After that, new signups fail until the format is widened.
--
-- Check after applying (counts only):
--   SELECT count(*) AS profiles, count(DISTINCT customer_id) AS distinct_ids, min(customer_id), max(customer_id) FROM public.profiles;
--   (profiles and distinct_ids must be equal; min is YG100001)
--
-- Rollback (loses the IDs; only before anything relies on them):
--   DROP TRIGGER IF EXISTS player_alias_from_customer_id ON public.player_aliases;
--   DROP FUNCTION IF EXISTS public.player_alias_from_customer_id();
--   DROP TRIGGER IF EXISTS profiles_default_display_name ON public.profiles;
--   DROP FUNCTION IF EXISTS public.profiles_default_display_name();
--   DROP TRIGGER IF EXISTS profiles_customer_id_immutable ON public.profiles;
--   DROP FUNCTION IF EXISTS public.profiles_customer_id_immutable();
--   ALTER TABLE public.profiles DROP COLUMN customer_id;
--   DROP SEQUENCE public.customer_id_seq;

-- No new profile may appear while the existing ones are being numbered.
LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

-- 1) The counter.
CREATE SEQUENCE public.customer_id_seq AS integer START WITH 100001 MINVALUE 100001 MAXVALUE 999999 NO CYCLE;
GRANT USAGE ON SEQUENCE public.customer_id_seq TO authenticated, service_role;

-- 2) The column, first empty so the old rows can be numbered in a fixed order.
ALTER TABLE public.profiles ADD COLUMN customer_id text;

-- 3) Backfill in creation order (a loop, because the order of nextval() inside one UPDATE is not guaranteed).
DO $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT id FROM public.profiles ORDER BY created_at, id LOOP
    UPDATE public.profiles SET customer_id = 'YG' || nextval('public.customer_id_seq') WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'customer IDs assigned to % existing profiles', n;
END $$;

ALTER TABLE public.profiles ALTER COLUMN customer_id SET DEFAULT ('YG' || nextval('public.customer_id_seq'));
ALTER TABLE public.profiles ALTER COLUMN customer_id SET NOT NULL;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_customer_id_key UNIQUE (customer_id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_customer_id_format CHECK (customer_id ~ '^YG[0-9]{6}$');

-- 4) Permanent: never changes once set.
CREATE FUNCTION public.profiles_customer_id_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    RAISE EXCEPTION 'customer_id is permanent and cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER profiles_customer_id_immutable BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_customer_id_immutable();

-- 5) Default names for NEW players (a BEFORE INSERT trigger runs after column defaults, so customer_id is already filled in).
CREATE FUNCTION public.profiles_default_display_name() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.display_name IS NULL OR btrim(NEW.display_name) = '' OR NEW.display_name = 'Player' THEN
    NEW.display_name := 'Player ' || NEW.customer_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER profiles_default_display_name BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_default_display_name();

-- The private table alias (what other players see at the table) for NEW players: "Player YG100023" instead of "Player_<random>".
-- An alias that someone set explicitly is left alone; only the old random default is replaced.
CREATE FUNCTION public.player_alias_from_customer_id() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cid text;
BEGIN
  IF NEW.alias ~ '^Player_[0-9a-f]{12}$' THEN
    SELECT customer_id INTO cid FROM public.profiles WHERE id = NEW.user_id;
    IF cid IS NOT NULL THEN NEW.alias := 'Player ' || cid; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER player_alias_from_customer_id BEFORE INSERT ON public.player_aliases FOR EACH ROW EXECUTE FUNCTION public.player_alias_from_customer_id();
REVOKE ALL ON FUNCTION public.player_alias_from_customer_id() FROM PUBLIC, anon, authenticated;
