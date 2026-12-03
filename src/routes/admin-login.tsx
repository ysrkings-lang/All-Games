import { createFileRoute, redirect } from '@tanstack/react-router';

// Separate, unlisted address for administrators: /admin-login opens the admin sign-in (username + password)
// and continues to /admin. It is not linked from the public lobby.
export const Route = createFileRoute('/admin-login')({
  beforeLoad: () => {
    throw redirect({ to: '/auth', search: { next: '/admin', admin: true } });
  },
});
