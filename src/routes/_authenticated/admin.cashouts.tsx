import { createFileRoute } from '@tanstack/react-router';
import { WithdrawalsGate } from '@/routes/_authenticated/admin-withdrawals';

// Withdrawals, inside the admin shell (the same page and the same on/off switch as /admin-withdrawals).
export const Route = createFileRoute('/_authenticated/admin/cashouts')({ component: WithdrawalsGate });
