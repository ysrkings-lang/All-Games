import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useAccountSession } from '@/features/auth';
import { queryOptions } from '@tanstack/react-query';
import { accountData, claimReferral } from '@/features/account.functions';
import { supabase } from '@/integrations/supabase/client';
import { HubLayout } from '@/components/hub/HubLayout';
import { getHomeData, getMyRecentGames } from '@/features/home/home.functions';

// Same key and settings as accountOptions in account-query.ts, defined here so the home page does not load the admin and payment function stubs.
const accountOptions = queryOptions({ queryKey: ['account'], queryFn: () => accountData(), staleTime: 15000 });

export const Route = createFileRoute('/')({
  validateSearch: (s: Record<string, unknown>): { ref?: string } => (typeof s['ref'] === 'string' && /^[A-Z0-9]{10}$/.test(s['ref']) ? { ref: s['ref'] } : {}),
  head: () => ({
    meta: [
      { title: 'JSK Gaming — One Platform. Multiple Games.' },
      { name: 'description', content: 'JSK Gaming: Rummy today, with more games coming to one platform and one wallet.' },
      { property: 'og:title', content: 'JSK Gaming' },
      { property: 'og:description', content: 'One Platform. Multiple Games.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  }),
  component: Hub,
});

function Hub() {
  const navigate = useNavigate();
  const { user } = useAccountSession();
  const { ref } = Route.useSearch();
  const account = useQuery({ ...accountOptions, enabled: !!user });
  const query = useQueryClient();
  const referral = useServerFn(claimReferral);
  const [message, setMessage] = useState('');
  const homeFn = useServerFn(getHomeData); const recentFn = useServerFn(getMyRecentGames);
  const home = useQuery({ queryKey: ['home-data'], queryFn: () => homeFn(), staleTime: 30_000, retry: false });
  const recent = useQuery({ queryKey: ['home-recent', user?.id ?? null], queryFn: () => recentFn(), enabled: !!user, staleTime: 30_000, retry: false });

  useEffect(() => {
    if (ref) sessionStorage.setItem('jsk-ref', ref);
    if (!user || !account.data) return;
    const pending = sessionStorage.getItem('jsk-ref');
    if (pending) {
      sessionStorage.removeItem('jsk-ref');
      void referral({ data: { code: pending } }).then(() => setMessage('Your friend’s referral code is linked.')).catch((e) => setMessage(e instanceof Error ? e.message : 'Referral could not be linked.'));
    }
    const next = sessionStorage.getItem('jsk-return');
    if (next && next !== '/' && next.startsWith('/') && !next.startsWith('//')) { sessionStorage.removeItem('jsk-return'); void navigate({ href: next }); }
  }, [ref, user?.id, account.data?.profile.id]);

  async function logout() {
    await query.cancelQueries(); query.clear();
    const r = await supabase.auth.signOut();
    if (r.error) { setMessage(r.error.message); return; }
    await navigate({ to: '/auth', search: { next: '/', admin: false }, replace: true });
  }

  return <HubLayout signedIn={!!user} name={account.data?.profile.display_name} coins={user && account.data ? account.data.coins : null} onLogout={logout} message={message || account.error?.message || undefined} home={home.data ?? null} homeLoading={home.isLoading} recent={recent.data} />;
}
