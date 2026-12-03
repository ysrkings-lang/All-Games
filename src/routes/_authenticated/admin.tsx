import { createFileRoute } from '@tanstack/react-router';
import { AdminShell } from '@/components/admin/AdminShell';
import { pageHead } from '@/features/meta';

// The admin area: a sidebar layout. Pages: /admin (Overview), /admin/players, /admin/games/*, /admin/wallet, /admin/deposits, /admin/cashouts,
// /admin/tournaments, /admin/support, /admin/settings, /admin/audit and /admin/legacy (the earlier admin screen, unchanged).
export const Route = createFileRoute('/_authenticated/admin')({
  head: () => pageHead('Admin', 'JSK Gaming administration.'),
  component: AdminShell,
});
