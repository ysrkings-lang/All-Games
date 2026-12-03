import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccountSession } from '@/features/auth';
import { supabase } from '@/integrations/supabase/client';
import { getMyAccountData } from '@/features/teenpatti/lobby.functions';

export type AccountData = Awaited<ReturnType<typeof getMyAccountData>>;

/** The Teen Patti screens' view of the signed-in person: the platform login plus their Teen Patti chips and history. */
export function useAuthSession() {
  const { user, ready } = useAccountSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tp-account'], queryFn: () => getMyAccountData(), enabled: !!user });
  return {
    user,
    loading: !ready || (!!user && q.isLoading),
    account: (q.data ?? null) as AccountData | null,
    profile: (q.data?.profile ?? null) as AccountData['profile'] | null,
    isAdmin: Boolean(q.data?.isAdmin),
    refreshAccount: async () => { await qc.invalidateQueries({ queryKey: ['tp-account'] }); },
    signOut: async () => { await supabase.auth.signOut(); },
  };
}
