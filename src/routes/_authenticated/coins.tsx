import { createFileRoute, redirect } from '@tanstack/react-router';
import { AccountShell } from '@/features/AccountShell';
import { pageHead } from '@/features/meta';
import { WalletRefill } from '@/components/wallet/WalletRefill';
import { DEPOSITS_ENABLED } from '@/game/social-policy';

// The ONE place to buy coins for every game (Rummy, Teen Patti, Aviator, Roulette): the coins go into the shared wallet.
// While DEPOSITS_ENABLED is false this page only says "Coming soon" and the server refuses to start a payment.
// When it is on, the page is the existing payment screen (recharge plans, 2 coins = Rs 1, Rs 200 to Rs 50,000, CBS payment page).
export const Route = createFileRoute('/_authenticated/coins')({
  head: () => pageHead('Deposit', 'Deposit coins into your JSK wallet: one wallet for Rummy, Teen Patti, Aviator and Roulette.'),
  beforeLoad: () => { if (DEPOSITS_ENABLED) throw redirect({ to: '/deposit' }); },
  component: Coins,
});

function Coins() {
  return (
    <AccountShell title="Deposit">
      <section data-testid="coins-coming-soon" className="max-w-xl rounded-xl border border-border bg-card p-5">
        <h2 className="text-xl font-bold">Coming soon</h2>
        <p className="mt-2 text-sm text-muted-foreground">Deposits are not open yet. Your coins work in all four games (Rummy, Teen Patti, Aviator and Roulette). The only free coins are the 100 welcome coins you get when you register.</p>
        <WalletRefill enabled className="mt-4" />
      </section>
    </AccountShell>
  );
}
