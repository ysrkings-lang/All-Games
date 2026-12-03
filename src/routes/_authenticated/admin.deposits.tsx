import { createFileRoute } from '@tanstack/react-router';
import { DepositsGate } from '@/routes/_authenticated/admin-payments';

// Deposits, inside the admin shell (the same page and the same on/off switch as /admin-payments).
export const Route = createFileRoute('/_authenticated/admin/deposits')({ component: DepositsGate });
