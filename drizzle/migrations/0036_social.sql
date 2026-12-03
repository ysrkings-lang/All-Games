-- 0036: social features (presence, friends, blocks, invites, notifications, private chat, chat filter, clubs). NOT applied by the assistant.
-- Apply in the Supabase SQL editor. Everything is additive; no existing table is changed except ONE new trigger on tournament_entries (club tournaments are members only).
--
--  * Every table has row level security. Players can only READ rows that belong to them (or their friends / club). All writes go through
--    service-role functions called by the authenticated server functions (which also apply the rate limits), so the browser cannot write at all.
--  * Players are shown by display name, customer ID and avatar only. No e-mail address is stored or returned here.
--  * Tables that the browser listens to in realtime are added to the supabase_realtime publication at the bottom.
--  * Rollback: drop the tables and functions created here (nothing else depends on them).

-- ---------- helpers (used by the policies) ----------
CREATE TABLE public.friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  addressee uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (requester <> addressee)
);
CREATE UNIQUE INDEX friendships_pair ON public.friendships (least(requester, addressee), greatest(requester, addressee));
CREATE INDEX friendships_addressee ON public.friendships (addressee, status);
CREATE INDEX friendships_requester ON public.friendships (requester, status);

CREATE TABLE public.player_blocks (
  blocker uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker, blocked),
  CHECK (blocker <> blocked)
);
CREATE INDEX player_blocks_blocked ON public.player_blocks (blocked);

CREATE FUNCTION public.are_friends(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.friendships WHERE status = 'accepted' AND ((requester = a AND addressee = b) OR (requester = b AND addressee = a)))
$$;
CREATE FUNCTION public.is_blocked_either(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.player_blocks WHERE (blocker = a AND blocked = b) OR (blocker = b AND blocked = a))
$$;
GRANT EXECUTE ON FUNCTION public.are_friends(uuid, uuid), public.is_blocked_either(uuid, uuid) TO authenticated, service_role;

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_blocks ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.friendships, public.player_blocks TO authenticated;
GRANT ALL ON public.friendships, public.player_blocks TO service_role;
CREATE POLICY own_friendships ON public.friendships FOR SELECT TO authenticated USING (requester = auth.uid() OR addressee = auth.uid());
-- the blocked person must not learn about the block: only the blocker can read the row
CREATE POLICY own_blocks ON public.player_blocks FOR SELECT TO authenticated USING (blocker = auth.uid());

-- ---------- presence fallback + avatar ----------
CREATE TABLE public.player_presence (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  activity text CHECK (activity IS NULL OR activity IN ('Rummy', 'Teen Patti', 'Aviator', 'Roulette'))
);
ALTER TABLE public.player_presence ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.player_presence TO authenticated; GRANT ALL ON public.player_presence TO service_role;
CREATE POLICY presence_self_or_friend ON public.player_presence FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.are_friends(auth.uid(), user_id));

CREATE TABLE public.player_avatar (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  avatar text NOT NULL DEFAULT 'a1' CHECK (avatar ~ '^a([1-9]|1[0-2])$')
);
ALTER TABLE public.player_avatar ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.player_avatar TO authenticated; GRANT ALL ON public.player_avatar TO service_role;
CREATE POLICY avatar_read ON public.player_avatar FOR SELECT TO authenticated USING (true);

-- ---------- notifications and game invites ----------
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('friend_request', 'friend_accepted', 'game_invite', 'club_invite', 'club_request', 'club_news')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text CHECK (body IS NULL OR char_length(body) <= 300),
  data jsonb NOT NULL DEFAULT '{}',
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user ON public.notifications (user_id, created_at DESC);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.notifications TO authenticated; GRANT ALL ON public.notifications TO service_role;
CREATE POLICY own_notifications ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.game_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game text NOT NULL CHECK (game IN ('rummy', 'teenpatti')),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9]{4,12}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  CHECK (from_user <> to_user)
);
CREATE INDEX game_invites_to ON public.game_invites (to_user, status, expires_at);
CREATE UNIQUE INDEX game_invites_one_pending ON public.game_invites (from_user, to_user, game, code) WHERE status = 'pending';
ALTER TABLE public.game_invites ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.game_invites TO authenticated; GRANT ALL ON public.game_invites TO service_role;
CREATE POLICY own_invites ON public.game_invites FOR SELECT TO authenticated USING (from_user = auth.uid() OR to_user = auth.uid());

-- ---------- private chat (friends only, the last 100 messages per pair are kept) ----------
CREATE TABLE public.private_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_key text NOT NULL,
  sender uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (sender <> recipient)
);
CREATE INDEX private_messages_pair ON public.private_messages (pair_key, created_at DESC);
CREATE INDEX private_messages_recipient ON public.private_messages (recipient, created_at DESC);
ALTER TABLE public.private_messages ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.private_messages TO authenticated; GRANT ALL ON public.private_messages TO service_role;
CREATE POLICY own_private_messages ON public.private_messages FOR SELECT TO authenticated USING (sender = auth.uid() OR recipient = auth.uid());
CREATE FUNCTION public.private_messages_trim() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.private_messages WHERE pair_key = NEW.pair_key AND id NOT IN (SELECT id FROM public.private_messages WHERE pair_key = NEW.pair_key ORDER BY created_at DESC, id DESC LIMIT 100);
  RETURN NULL;
END $$;
CREATE TRIGGER private_messages_keep_100 AFTER INSERT ON public.private_messages FOR EACH ROW EXECUTE FUNCTION public.private_messages_trim();

-- editable bad-word list (the admin edits it in Admin > Social; the app has a built-in fallback list)
CREATE TABLE public.chat_filter_words (word text PRIMARY KEY CHECK (word = lower(word) AND char_length(word) BETWEEN 2 AND 30), created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.chat_filter_words(word) VALUES ('fuck'), ('shit'), ('bitch'), ('asshole'), ('bastard'), ('cunt'), ('slut'), ('whore'), ('dickhead'), ('motherfucker') ON CONFLICT DO NOTHING;
ALTER TABLE public.chat_filter_words ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.chat_filter_words TO authenticated; GRANT ALL ON public.chat_filter_words TO service_role;
CREATE POLICY filter_admin_read ON public.chat_filter_words FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- ---------- clubs ----------
CREATE TABLE public.clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 3 AND 30),
  logo text NOT NULL DEFAULT 'crown' CHECK (logo IN ('crown', 'spade', 'heart', 'diamond', 'club', 'star', 'flame', 'shield', 'bolt', 'moon')),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 200),
  join_mode text NOT NULL DEFAULT 'public' CHECK (join_mode IN ('public', 'invite_only')),
  max_members integer NOT NULL DEFAULT 50 CHECK (max_members BETWEEN 2 AND 50),
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX clubs_name_key ON public.clubs (lower(btrim(name)));
CREATE TABLE public.club_members (
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, user_id),
  UNIQUE (user_id)               -- ONE club per player
);
CREATE UNIQUE INDEX club_one_owner ON public.club_members (club_id) WHERE role = 'owner';
CREATE FUNCTION public.is_club_member(c uuid, u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.club_members WHERE club_id = c AND user_id = u)
$$;
CREATE FUNCTION public.is_club_staff(c uuid, u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.club_members WHERE club_id = c AND user_id = u AND role IN ('owner', 'admin'))
$$;
GRANT EXECUTE ON FUNCTION public.is_club_member(uuid, uuid), public.is_club_staff(uuid, uuid) TO authenticated, service_role;
CREATE TABLE public.club_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('request', 'invite')),
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX club_requests_one_pending ON public.club_requests (club_id, user_id) WHERE status = 'pending';
CREATE TABLE public.club_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX club_messages_club ON public.club_messages (club_id, created_at DESC);
CREATE TABLE public.club_tournaments (
  tournament_id uuid PRIMARY KEY REFERENCES public.social_tournaments(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id)
);
ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY; ALTER TABLE public.club_members ENABLE ROW LEVEL SECURITY; ALTER TABLE public.club_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_messages ENABLE ROW LEVEL SECURITY; ALTER TABLE public.club_tournaments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.clubs, public.club_members, public.club_requests, public.club_messages, public.club_tournaments TO authenticated;
GRANT ALL ON public.clubs, public.club_members, public.club_requests, public.club_messages, public.club_tournaments TO service_role;
CREATE POLICY clubs_list ON public.clubs FOR SELECT TO authenticated USING (true);
CREATE POLICY club_members_read ON public.club_members FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_club_member(club_id, auth.uid()));
CREATE POLICY club_requests_read ON public.club_requests FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_club_staff(club_id, auth.uid()));
CREATE POLICY club_messages_read ON public.club_messages FOR SELECT TO authenticated USING (public.is_club_member(club_id, auth.uid()));
CREATE POLICY club_tournaments_read ON public.club_tournaments FOR SELECT TO authenticated USING (true);

-- A club tournament accepts only members of its club (the existing tournament_register function inserts into tournament_entries).
CREATE FUNCTION public.club_tournament_members_only() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c uuid;
BEGIN
  SELECT club_id INTO c FROM public.club_tournaments WHERE tournament_id = NEW.tournament_id;
  IF c IS NOT NULL AND NEW.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.club_members WHERE club_id = c AND user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'This tournament is for club members only';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER club_tournament_members_only BEFORE INSERT ON public.tournament_entries FOR EACH ROW EXECUTE FUNCTION public.club_tournament_members_only();

-- ---------- functions (service role only; the server functions call them after the sign-in check and the rate limit) ----------
CREATE FUNCTION public.social_notify(uid uuid, k text, t text, b text, d jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.notifications(user_id, kind, title, body, data) VALUES (uid, k, left(t, 120), left(b, 300), coalesce(d, '{}'))
$$;
CREATE FUNCTION public.social_name(uid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT display_name FROM public.profiles WHERE id = uid), 'A player')
$$;

-- Friend request. Max 200 friends each, max 20 pending requests sent. A request to someone who already asked you is accepted at once.
CREATE FUNCTION public.social_friend_request(me uuid, other uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE f public.friendships; n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF me = other THEN RAISE EXCEPTION 'You cannot add yourself'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = other) THEN RAISE EXCEPTION 'Player not found'; END IF;
  IF public.is_blocked_either(me, other) THEN RAISE EXCEPTION 'You cannot send a request to this player'; END IF;
  SELECT * INTO f FROM public.friendships WHERE least(requester, addressee) = least(me, other) AND greatest(requester, addressee) = greatest(me, other) FOR UPDATE;
  IF f.id IS NOT NULL THEN
    IF f.status = 'accepted' THEN RAISE EXCEPTION 'You are already friends'; END IF;
    IF f.requester = me THEN RAISE EXCEPTION 'Request already sent'; END IF;
    PERFORM public.social_friend_respond(me, f.id, true); RETURN 'accepted';
  END IF;
  SELECT count(*) INTO n FROM public.friendships WHERE status = 'accepted' AND (requester = me OR addressee = me);
  IF n >= 200 THEN RAISE EXCEPTION 'You have reached the limit of 200 friends'; END IF;
  SELECT count(*) INTO n FROM public.friendships WHERE status = 'pending' AND requester = me;
  IF n >= 20 THEN RAISE EXCEPTION 'You have 20 requests waiting. Cancel one first'; END IF;
  INSERT INTO public.friendships(requester, addressee) VALUES (me, other);
  PERFORM public.social_notify(other, 'friend_request', 'Friend request', public.social_name(me) || ' wants to be your friend', jsonb_build_object('from', me));
  RETURN 'sent';
END $$;

CREATE FUNCTION public.social_friend_respond(me uuid, fid uuid, accept boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE f public.friendships; n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO f FROM public.friendships WHERE id = fid FOR UPDATE;
  IF f.id IS NULL OR f.addressee <> me OR f.status <> 'pending' THEN RAISE EXCEPTION 'This request is no longer open'; END IF;  -- accepted once only
  IF NOT accept THEN DELETE FROM public.friendships WHERE id = fid; RETURN; END IF;
  IF public.is_blocked_either(f.requester, f.addressee) THEN RAISE EXCEPTION 'You cannot accept this request'; END IF;
  SELECT count(*) INTO n FROM public.friendships WHERE status = 'accepted' AND (requester = me OR addressee = me);
  IF n >= 200 THEN RAISE EXCEPTION 'You have reached the limit of 200 friends'; END IF;
  SELECT count(*) INTO n FROM public.friendships WHERE status = 'accepted' AND (requester = f.requester OR addressee = f.requester);
  IF n >= 200 THEN RAISE EXCEPTION 'That player has reached the limit of 200 friends'; END IF;
  UPDATE public.friendships SET status = 'accepted', responded_at = now() WHERE id = fid;
  PERFORM public.social_notify(f.requester, 'friend_accepted', 'Friend request accepted', public.social_name(me) || ' is now your friend', jsonb_build_object('from', me));
END $$;

CREATE FUNCTION public.social_friend_remove(me uuid, other uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  -- removes a friend, or cancels a request I sent (a request sent TO me is declined with social_friend_respond)
  DELETE FROM public.friendships WHERE least(requester, addressee) = least(me, other) AND greatest(requester, addressee) = greatest(me, other)
    AND (status = 'accepted' OR requester = me);
END $$;

-- Blocking hides each player from the other everywhere: search, invites, chat, requests. It also removes any friendship and pending invites.
CREATE FUNCTION public.social_block(me uuid, other uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF me = other THEN RAISE EXCEPTION 'You cannot block yourself'; END IF;
  INSERT INTO public.player_blocks(blocker, blocked) VALUES (me, other) ON CONFLICT DO NOTHING;
  DELETE FROM public.friendships WHERE least(requester, addressee) = least(me, other) AND greatest(requester, addressee) = greatest(me, other);
  UPDATE public.game_invites SET status = 'declined' WHERE status = 'pending' AND ((from_user = me AND to_user = other) OR (from_user = other AND to_user = me));
END $$;
CREATE FUNCTION public.social_unblock(me uuid, other uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.player_blocks WHERE blocker = me AND blocked = other
$$;

-- Invite a friend to a Rummy friends room or a Teen Patti private table (valid for 10 minutes).
CREATE FUNCTION public.social_invite_create(me uuid, other uuid, g text, c text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE iid uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT public.are_friends(me, other) OR public.is_blocked_either(me, other) THEN RAISE EXCEPTION 'You can only invite your friends'; END IF;
  UPDATE public.game_invites SET status = 'expired' WHERE status = 'pending' AND expires_at <= now();
  INSERT INTO public.game_invites(from_user, to_user, game, code) VALUES (me, other, g, upper(c))
    ON CONFLICT (from_user, to_user, game, code) WHERE status = 'pending' DO UPDATE SET expires_at = now() + interval '10 minutes'
    RETURNING id INTO iid;
  PERFORM public.social_notify(other, 'game_invite', 'Game invitation',
    public.social_name(me) || ' invited you to ' || CASE WHEN g = 'rummy' THEN 'a Rummy friends room' ELSE 'a Teen Patti private table' END,
    jsonb_build_object('invite', iid, 'game', g, 'code', upper(c), 'from', me));
  RETURN iid;
END $$;
-- Accept: only the invited player, only while pending and before it expires. Returns what to join.
CREATE FUNCTION public.social_invite_accept(me uuid, iid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE i public.game_invites;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO i FROM public.game_invites WHERE id = iid FOR UPDATE;
  IF i.id IS NULL OR i.to_user <> me THEN RAISE EXCEPTION 'Invitation not found'; END IF;
  IF i.status = 'pending' AND i.expires_at <= now() THEN UPDATE public.game_invites SET status = 'expired' WHERE id = iid; RAISE EXCEPTION 'This invitation has expired'; END IF;
  IF i.status = 'expired' THEN RAISE EXCEPTION 'This invitation has expired'; END IF;
  IF i.status <> 'pending' THEN RAISE EXCEPTION 'This invitation was already answered'; END IF;
  IF public.is_blocked_either(i.from_user, me) THEN RAISE EXCEPTION 'This invitation is not available'; END IF;
  UPDATE public.game_invites SET status = 'accepted' WHERE id = iid;
  RETURN jsonb_build_object('game', i.game, 'code', i.code);
END $$;
CREATE FUNCTION public.social_invite_decline(me uuid, iid uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.game_invites SET status = 'declined' WHERE id = iid AND to_user = me AND status = 'pending'
$$;

-- Private chat: friends only, never across a block.
CREATE FUNCTION public.social_private_message(me uuid, other uuid, msg text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE mid uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT public.are_friends(me, other) OR public.is_blocked_either(me, other) THEN RAISE EXCEPTION 'You can only chat with your friends'; END IF;
  INSERT INTO public.private_messages(pair_key, sender, recipient, body) VALUES (least(me::text, other::text) || ':' || greatest(me::text, other::text), me, other, msg) RETURNING id INTO mid;
  RETURN mid;
END $$;

-- ---------- clubs ----------
CREATE FUNCTION public.club_create(me uuid, n text, lg text, descr text, jm text, mx integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cid uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF EXISTS (SELECT 1 FROM public.club_members WHERE user_id = me) THEN RAISE EXCEPTION 'You are already in a club. Leave it first'; END IF;
  IF EXISTS (SELECT 1 FROM public.clubs WHERE lower(btrim(name)) = lower(btrim(n))) THEN RAISE EXCEPTION 'A club with this name already exists'; END IF;
  INSERT INTO public.clubs(name, logo, description, join_mode, max_members, owner_id) VALUES (btrim(n), lg, coalesce(descr, ''), jm, mx, me) RETURNING id INTO cid;
  INSERT INTO public.club_members(club_id, user_id, role) VALUES (cid, me, 'owner');
  RETURN cid;
END $$;

CREATE FUNCTION public.club_join(me uuid, cid uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.clubs; n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO c FROM public.clubs WHERE id = cid FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Club not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.club_members WHERE user_id = me) THEN RAISE EXCEPTION 'You are already in a club. Leave it first'; END IF;
  SELECT count(*) INTO n FROM public.club_members WHERE club_id = cid;
  IF c.join_mode = 'public' THEN
    IF n >= c.max_members THEN RAISE EXCEPTION 'This club is full'; END IF;
    INSERT INTO public.club_members(club_id, user_id) VALUES (cid, me);
    UPDATE public.club_requests SET status = 'cancelled' WHERE club_id = cid AND user_id = me AND status = 'pending';
    RETURN 'joined';
  END IF;
  INSERT INTO public.club_requests(club_id, user_id, kind) VALUES (cid, me, 'request');   -- a second pending request is refused by the unique index
  PERFORM public.social_notify(c.owner_id, 'club_request', 'Club join request', public.social_name(me) || ' asks to join ' || c.name, jsonb_build_object('club', cid, 'from', me));
  RETURN 'requested';
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'You already asked to join this club';
END $$;

-- Staff approve or decline a request; the invited player accepts or declines an invitation.
CREATE FUNCTION public.club_request_respond(me uuid, rid uuid, approve boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.club_requests; c public.clubs; n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO r FROM public.club_requests WHERE id = rid FOR UPDATE;
  IF r.id IS NULL OR r.status <> 'pending' THEN RAISE EXCEPTION 'This request is no longer open'; END IF;
  SELECT * INTO c FROM public.clubs WHERE id = r.club_id FOR UPDATE;
  IF r.kind = 'request' THEN
    IF NOT public.is_club_staff(r.club_id, me) THEN RAISE EXCEPTION 'Only the owner or an admin can answer join requests'; END IF;
  ELSE
    IF r.user_id <> me THEN RAISE EXCEPTION 'This invitation is not yours'; END IF;
  END IF;
  IF NOT approve THEN UPDATE public.club_requests SET status = 'declined' WHERE id = rid; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.club_members WHERE user_id = r.user_id) THEN RAISE EXCEPTION 'That player is already in a club'; END IF;
  SELECT count(*) INTO n FROM public.club_members WHERE club_id = r.club_id;
  IF n >= c.max_members THEN RAISE EXCEPTION 'This club is full'; END IF;
  INSERT INTO public.club_members(club_id, user_id) VALUES (r.club_id, r.user_id);
  UPDATE public.club_requests SET status = 'accepted' WHERE id = rid;
END $$;

CREATE FUNCTION public.club_invite(me uuid, cid uuid, target uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.clubs; rid uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT public.is_club_staff(cid, me) THEN RAISE EXCEPTION 'Only the owner or an admin can invite'; END IF;
  IF public.is_blocked_either(me, target) THEN RAISE EXCEPTION 'You cannot invite this player'; END IF;
  IF EXISTS (SELECT 1 FROM public.club_members WHERE user_id = target) THEN RAISE EXCEPTION 'That player is already in a club'; END IF;
  SELECT * INTO c FROM public.clubs WHERE id = cid;
  INSERT INTO public.club_requests(club_id, user_id, kind, invited_by) VALUES (cid, target, 'invite', me) RETURNING id INTO rid;
  PERFORM public.social_notify(target, 'club_invite', 'Club invitation', public.social_name(me) || ' invited you to ' || c.name, jsonb_build_object('club', cid, 'request', rid, 'from', me));
  RETURN rid;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'An invitation or request is already waiting';
END $$;

-- Roles: the owner can kick anyone (not themself); an admin can kick members only; a member can kick nobody.
CREATE FUNCTION public.club_kick(me uuid, cid uuid, target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE mine text; theirs text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT role INTO mine FROM public.club_members WHERE club_id = cid AND user_id = me;
  SELECT role INTO theirs FROM public.club_members WHERE club_id = cid AND user_id = target;
  IF mine IS NULL OR mine = 'member' THEN RAISE EXCEPTION 'Only the owner or an admin can remove members'; END IF;
  IF theirs IS NULL THEN RAISE EXCEPTION 'That player is not in this club'; END IF;
  IF target = me THEN RAISE EXCEPTION 'Use Leave club instead'; END IF;
  IF theirs = 'owner' OR (mine = 'admin' AND theirs = 'admin') THEN RAISE EXCEPTION 'You cannot remove this member'; END IF;
  DELETE FROM public.club_members WHERE club_id = cid AND user_id = target;
END $$;

CREATE FUNCTION public.club_set_role(me uuid, cid uuid, target uuid, new_role text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF new_role NOT IN ('admin', 'member') THEN RAISE EXCEPTION 'Choose admin or member'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.club_members WHERE club_id = cid AND user_id = me AND role = 'owner') THEN RAISE EXCEPTION 'Only the owner can change roles'; END IF;
  UPDATE public.club_members SET role = new_role WHERE club_id = cid AND user_id = target AND role <> 'owner';
  IF NOT FOUND THEN RAISE EXCEPTION 'That player is not a member'; END IF;
END $$;

CREATE FUNCTION public.club_transfer(me uuid, cid uuid, target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.club_members WHERE club_id = cid AND user_id = me AND role = 'owner') THEN RAISE EXCEPTION 'Only the owner can transfer the club'; END IF;
  IF target = me OR NOT public.is_club_member(cid, target) THEN RAISE EXCEPTION 'Choose another member of the club'; END IF;
  UPDATE public.club_members SET role = 'admin' WHERE club_id = cid AND user_id = me;
  UPDATE public.club_members SET role = 'owner' WHERE club_id = cid AND user_id = target;
  UPDATE public.clubs SET owner_id = target WHERE id = cid;
END $$;

-- Leave: the owner must hand the club over first; the last member leaving closes the club.
CREATE FUNCTION public.club_leave(me uuid, cid uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r text; n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT role INTO r FROM public.club_members WHERE club_id = cid AND user_id = me;
  IF r IS NULL THEN RAISE EXCEPTION 'You are not in this club'; END IF;
  SELECT count(*) INTO n FROM public.club_members WHERE club_id = cid;
  IF r = 'owner' AND n > 1 THEN RAISE EXCEPTION 'Transfer the club to another member before you leave'; END IF;
  IF n = 1 THEN DELETE FROM public.clubs WHERE id = cid; ELSE DELETE FROM public.club_members WHERE club_id = cid AND user_id = me; END IF;
END $$;

-- A friendly competition: the owner creates a normal (existing-system) tournament with NO prize coins and NO entry fee, for members only.
CREATE FUNCTION public.club_tournament_create(me uuid, cid uuid, payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tid uuid; ttl text; md integer; cap integer; seats integer; speed integer; starts timestamptz;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.club_members WHERE club_id = cid AND user_id = me AND role = 'owner') THEN RAISE EXCEPTION 'Only the club owner can create a competition'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE k NOT IN ('title', 'mode', 'capacity', 'seats_per_table', 'turn_seconds', 'starts_at')) THEN RAISE EXCEPTION 'Unknown setting'; END IF;
  ttl := btrim(payload->>'title'); md := (payload->>'mode')::integer; cap := (payload->>'capacity')::integer; seats := (payload->>'seats_per_table')::integer;
  speed := (payload->>'turn_seconds')::integer; starts := (payload->>'starts_at')::timestamptz;
  IF length(coalesce(ttl, '')) NOT BETWEEN 3 AND 50 THEN RAISE EXCEPTION 'The name must be 3 to 50 characters'; END IF;
  IF md IS NULL OR md NOT IN (1,2,3,101,201,300) THEN RAISE EXCEPTION 'Choose a game mode'; END IF;
  IF cap IS NULL OR cap NOT IN (8,16,32) THEN RAISE EXCEPTION 'Size must be 8, 16 or 32 players'; END IF;
  IF seats IS NULL OR seats NOT IN (2,4,6) THEN RAISE EXCEPTION 'Seats per table must be 2, 4 or 6'; END IF;
  IF speed IS NULL OR speed NOT IN (30,60) THEN RAISE EXCEPTION 'Turn speed must be 30 or 60 seconds'; END IF;
  IF starts IS NULL OR starts <= now() THEN RAISE EXCEPTION 'The start time must be in the future'; END IF;
  INSERT INTO public.social_tournaments(host_id, title, capacity, v2, mode, seats_per_table, turn_seconds, starts_at, registration_closes_at, prize_coins, fill_with_computers)
    VALUES (me, '[Club] ' || ttl, cap, true, md, seats, speed, starts, starts, 0, true) RETURNING id INTO tid;     -- prize_coins is always 0
  INSERT INTO public.club_tournaments(tournament_id, club_id, created_by) VALUES (tid, cid, me);
  INSERT INTO public.club_messages(club_id, user_id, display_name, body) VALUES (cid, me, 'Club news', left('New friendly competition: ' || ttl, 200));
  RETURN tid;
END $$;

-- Weekly ranking: the number of matches the members won since Monday 00:00 UTC.
CREATE FUNCTION public.club_week_wins(cid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(*)::integer FROM public.game_result_statements s JOIN public.club_members m ON m.user_id = s.user_id
   WHERE m.club_id = cid AND s.result = 'Won' AND s.completed_at >= date_trunc('week', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
$$;
CREATE FUNCTION public.club_leaderboard_week() RETURNS TABLE (club_id uuid, wins integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.club_id, count(*) FILTER (WHERE s.result = 'Won')::integer
    FROM public.club_members m LEFT JOIN public.game_result_statements s ON s.user_id = m.user_id AND s.completed_at >= date_trunc('week', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
   GROUP BY m.club_id ORDER BY 2 DESC LIMIT 50
$$;

-- Only the service role may call the write functions.
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'social_notify(uuid,text,text,text,jsonb)', 'social_name(uuid)', 'social_friend_request(uuid,uuid)', 'social_friend_respond(uuid,uuid,boolean)', 'social_friend_remove(uuid,uuid)',
    'social_block(uuid,uuid)', 'social_unblock(uuid,uuid)', 'social_invite_create(uuid,uuid,text,text)', 'social_invite_accept(uuid,uuid)', 'social_invite_decline(uuid,uuid)',
    'social_private_message(uuid,uuid,text)', 'club_create(uuid,text,text,text,text,integer)', 'club_join(uuid,uuid)', 'club_request_respond(uuid,uuid,boolean)', 'club_invite(uuid,uuid,uuid)',
    'club_kick(uuid,uuid,uuid)', 'club_set_role(uuid,uuid,uuid,text)', 'club_transfer(uuid,uuid,uuid)', 'club_leave(uuid,uuid)', 'club_tournament_create(uuid,uuid,jsonb)',
    'club_week_wins(uuid)', 'club_leaderboard_week()', 'private_messages_trim()', 'club_tournament_members_only()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- ---------- realtime ----------
-- The browser listens to these tables (its rows are filtered by the policies above).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notifications', 'private_messages', 'club_messages', 'friendships', 'room_messages'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
