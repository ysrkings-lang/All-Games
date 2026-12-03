import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { claimSharedDaily, claimTopUp, getRefillState } from '@/features/wallet.functions';
import { cn } from '@/lib/utils';

/** The free refills of the one wallet: the shared daily reward (once a day) and the top-up to 100 (once a day, only below 100). */
export function WalletRefill({ enabled, className }: { enabled: boolean; className?: string }) {
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ['wallet-refill'], queryFn: () => refill(), enabled });
  const refill = useServerFn(getRefillState), daily = useServerFn(claimSharedDaily), top = useServerFn(claimTopUp);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<{ balance: number }>, ok: (b: number) => string) {
    setBusy(true); setMsg('');
    try { const r = await work(); setMsg(ok(r.balance)); await Promise.all([qc.invalidateQueries({ queryKey: ['wallet-refill'] }), qc.invalidateQueries({ queryKey: ['account'] }), qc.invalidateQueries({ queryKey: ['tp-account'] })]); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Could not claim.'); } finally { setBusy(false); }
  }
  const s = state.data;
  if (!enabled || !s) return null;
  const btn = 'rounded-lg border border-[#e8b84a]/60 px-3 py-1.5 text-xs font-bold text-[#f6dc8b] hover:bg-white/10 disabled:opacity-50';
  return (
    <div data-testid="wallet-refill" className={cn('flex flex-wrap items-center gap-2', className)}>
      {s.canClaimDaily && <button type="button" disabled={busy} className={btn} onClick={() => void run(() => daily(), (b) => `+${s.dailyReward} coins · balance ${b}`)}>Daily reward +{s.dailyReward}</button>}
      {s.canTopUp && <button type="button" disabled={busy} className={btn} onClick={() => void run(() => top(), (b) => `Topped up to ${b} coins`)}>Free top-up +{s.topUpAmount} (to {s.topUpTo})</button>}
      {s.locked > 0 && <span className="text-xs text-white/60" title="Coins you bought earlier: they cannot be played; ask the admin to release or refund them">Locked paid coins: {s.locked.toLocaleString('en-IN')}</span>}
      {msg && <span role="status" className="text-xs text-emerald-300">{msg}</span>}
    </div>
  );
}
