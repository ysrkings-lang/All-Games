import { useEffect, useState } from 'react';
import { WELCOME_CREDIT } from '@/game/coin-policy';

const KEY = 'jsk-wallet-notice-v1';
/** One-time notice for every player: the four games now share one wallet. Dismissed once, never shown again on this device. */
export function WalletNotice({ signedIn }: { signedIn: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => { try { setShow(signedIn && localStorage.getItem(KEY) !== 'seen'); } catch { setShow(false); } }, [signedIn]);
  if (!show) return null;
  const close = () => { try { localStorage.setItem(KEY, 'seen'); } catch { /* storage may be blocked */ } setShow(false); };
  return (
    <div role="note" data-testid="wallet-notice" className="pointer-events-none fixed inset-x-0 top-0 z-[90] flex items-center justify-center gap-3 bg-[#14214f] px-4 py-2 text-sm text-[#f6dc8b] shadow-lg">
      <span>New JSK wallet: everyone starts with {WELCOME_CREDIT} coins.</span>
      <button type="button" onClick={close} className="pointer-events-auto min-h-11 rounded-md border border-[#e8b84a]/60 px-4 py-1 text-sm font-bold hover:bg-white/10">Got it</button>
    </div>
  );
}
