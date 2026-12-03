-- Login history for the admin panel.
-- Supabase keeps no per-login record in this project (auth.audit_log_entries is empty), so each sign-in is recorded here:
-- GoTrue sets auth.users.last_sign_in_at on every password / Google sign-in, and a trigger copies that moment into this table.
-- The trigger can NEVER block a sign-in: any error inside it is swallowed.
-- Applied by hand on the project's own Supabase database (not through drizzle-kit).
--
-- Rollback:  DROP TRIGGER record_login ON auth.users;  DROP FUNCTION public.record_login();  DROP TABLE public.login_history;

CREATE TABLE public.login_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  signed_in_at timestamptz NOT NULL,
  method text NOT NULL DEFAULT 'unknown',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_history_signed_in_idx ON public.login_history (signed_in_at DESC);
CREATE INDEX login_history_user_idx ON public.login_history (user_id, signed_in_at DESC);

-- Only admins may read it; nobody can write except the trigger / service role.
ALTER TABLE public.login_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.login_history TO authenticated;
GRANT ALL ON public.login_history TO service_role;
CREATE POLICY admin_reads_login_history ON public.login_history FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE FUNCTION public.record_login() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m text;
BEGIN
  IF NEW.last_sign_in_at IS NOT NULL AND NEW.last_sign_in_at IS DISTINCT FROM OLD.last_sign_in_at THEN
    BEGIN
      -- Best effort: the identity (email / google) that signed in most recently.
      SELECT provider INTO m FROM auth.identities WHERE user_id = NEW.id ORDER BY last_sign_in_at DESC NULLS LAST LIMIT 1;
      INSERT INTO public.login_history (user_id, signed_in_at, method) VALUES (NEW.id, NEW.last_sign_in_at, coalesce(m, 'unknown'));
    EXCEPTION WHEN OTHERS THEN
      NULL; -- history is optional: never break a sign-in
    END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.record_login() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER record_login AFTER UPDATE OF last_sign_in_at ON auth.users FOR EACH ROW EXECUTE FUNCTION public.record_login();

-- Starting point: each player's last known sign-in (earlier logins were never recorded).
INSERT INTO public.login_history (user_id, signed_in_at, method)
SELECT u.id, u.last_sign_in_at,
       coalesce((SELECT i.provider FROM auth.identities i WHERE i.user_id = u.id ORDER BY i.last_sign_in_at DESC NULLS LAST LIMIT 1), 'unknown')
FROM auth.users u
JOIN public.profiles p ON p.id = u.id
WHERE u.last_sign_in_at IS NOT NULL;
