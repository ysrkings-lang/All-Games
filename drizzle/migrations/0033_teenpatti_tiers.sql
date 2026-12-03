-- 0033: Teen Patti gets exactly six public tiers for the one-wallet economy (new players start with 100 coins). NOT APPLIED by Claude: read it, then run once in the SQL editor.
--   Needs 0024 (tp_tables, tp_modes). Option B (owner's choice): boot = entry / 10, you sit when your balance >= entry, chaal limit = 32 x boot, pot limit = 256 x boot.
--
--     tier       entry (sit)    boot    chaal limit    pot limit
--     Beginner        100         10          320          2,560
--     Regular         500         50        1,600         12,800
--     Silver        1,000        100        3,200         25,600
--     Gold          2,500        250        8,000         64,000
--     Diamond       5,000        500       16,000        128,000
--     VIP          10,000      1,000       32,000        256,000
--
--   1. The six tiers are updated by name, or inserted when missing (Classic mode). Nothing is deleted. min_entry_chips holds the entry the server checks.
--   2. tp_modes.min_boot goes down to 10 so a private table may use a small boot too.
--   3. The seven old public tables are closed (status 'closed', not deleted) when nobody is seated. tp_close_empty_legacy_tables() does it now and can be
--      called again (the lobby calls it), so a table that still has a person seated keeps running and is closed once it is empty.
-- Rollback: UPDATE public.tp_tables SET status = 'waiting' WHERE name IN (the seven old names) AND status = 'closed'; the six tier rows can be set to 'closed'.

DO $tiers$
DECLARE t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
      ('Beginner', 100), ('Regular', 500), ('Silver', 1000), ('Gold', 2500), ('Diamond', 5000), ('VIP', 10000)
    ) AS x(tier_name, entry)
  LOOP
    UPDATE public.tp_tables
       SET boot_amount = t.entry / 10, min_entry_chips = t.entry, chaal_limit = (t.entry / 10) * 32, pot_limit = (t.entry / 10) * 256,
           mode_id = 'classic', max_players = 6, turn_seconds = 25, updated_at = now()
     WHERE name = t.tier_name AND is_private = false;
    IF NOT FOUND THEN
      INSERT INTO public.tp_tables (name, mode_id, is_private, boot_amount, min_entry_chips, max_players, chaal_limit, pot_limit, turn_seconds, status)
      VALUES (t.tier_name, 'classic', false, t.entry / 10, t.entry, 6, (t.entry / 10) * 32, (t.entry / 10) * 256, 25, 'waiting');
    END IF;
  END LOOP;
END $tiers$;

UPDATE public.tp_modes SET min_boot = 10, updated_at = now() WHERE min_boot > 10;

CREATE OR REPLACE FUNCTION public.tp_close_empty_legacy_tables() RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  UPDATE public.tp_tables t SET status = 'closed', updated_at = now()
   WHERE t.is_private = false
     AND t.name IN ('Royal Emerald Lounge', 'Maharaja Gold Classic', 'Crown Joker Salon', 'Muflis Velvet Room', 'Triple Nine Imperial', 'AK47 High Stakes', '6 Patti Grand Table')
     AND t.status <> 'closed' AND t.status <> 'playing'
     AND NOT EXISTS (SELECT 1 FROM public.tp_seats s WHERE s.table_id = t.id AND s.user_id IS NOT NULL);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION public.tp_close_empty_legacy_tables() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tp_close_empty_legacy_tables() TO service_role;

-- Close the empty old tables right now (the same statement the function runs; the SQL editor is not the service role, so it cannot call the function itself).
UPDATE public.tp_tables t SET status = 'closed', updated_at = now()
 WHERE t.is_private = false
   AND t.name IN ('Royal Emerald Lounge', 'Maharaja Gold Classic', 'Crown Joker Salon', 'Muflis Velvet Room', 'Triple Nine Imperial', 'AK47 High Stakes', '6 Patti Grand Table')
   AND t.status <> 'closed' AND t.status <> 'playing'
   AND NOT EXISTS (SELECT 1 FROM public.tp_seats s WHERE s.table_id = t.id AND s.user_id IS NOT NULL);
