import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
/** The Aviator tables and functions (migration 0025) are newer than the generated database types, so the client is used untyped here. */
export const avdb = supabase as unknown as SupabaseClient<any>;
