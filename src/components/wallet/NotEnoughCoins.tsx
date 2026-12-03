import { Link } from '@tanstack/react-router';
import { WalletRefill } from '@/components/wallet/WalletRefill';
import { DEPOSITS_ENABLED } from '@/game/social-policy';
import { cn } from '@/lib/utils';

/** Shown by every game when the balance is below the bet or the table entry: the daily reward and the top-up, and "Deposit" only when buying is open. The server checks the balance too. */
export function NotEnoughCoins({ need, className }: { need?: number; className?: string }) {
  return (
    <div data-testid="not-enough-coins" className={cn('rounded-lg border border-[#e8b84a]/40 bg-black/30 p-2 text-xs text-white/90', className)}>
      <p className="font-semibold text-[#f6dc8b]">Not enough coins{need ? ` (you need ${need.toLocaleString('en-IN')})` : ''}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <WalletRefill enabled />
        {DEPOSITS_ENABLED && <Link to="/coins" className="rounded-lg border border-[#e8b84a]/60 px-3 py-1.5 text-xs font-bold text-[#f6dc8b] hover:bg-white/10">Deposit</Link>}
      </div>
    </div>
  );
}
