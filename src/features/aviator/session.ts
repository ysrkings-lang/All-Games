import { useAccountSession } from '@/features/auth';
/** The Aviator screens' view of the signed-in person: the platform login. */
export function useAuth() {
  const { user, ready } = useAccountSession();
  return { user, ready, loading: !ready };
}
