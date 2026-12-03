import { useEffect, useMemo, useState } from 'react';
import { CardBack, PlayingCard } from './PlayingCard';
import { Button } from '@/components/ui/button';
import type { Table } from '@/game/table';
import { dealPlan, seatOffset } from '@/game/deal-plan';
const SKIP_KEY = 'jsk-skip-deal-animation';
/** Shuffle + deal overlay that replays the real deal (card counts and wild joker from the server state).
 *  Other players' cards are only ever shown face-down; it never changes game state. */
export function DealAnimation({ table, mySeat, dealKey }: { table: Table; mySeat: number; dealKey: string }) {
  const fresh = table.lastActionId === 0 && table.phase === 'draw';
  const [phase, setPhase] = useState<'shuffle' | 'wild' | 'deal' | 'done'>('done');
  const [dealt, setDealt] = useState(0);
  const steps = useMemo(() => dealPlan(table.players.map((p) => p.hand.length), (table.turn) % table.players.length), [dealKey]);
  useEffect(() => {
    if (!fresh || localStorage.getItem(SKIP_KEY) === '1') { setPhase('done'); return; }
    setDealt(0); setPhase('shuffle');
    const a = setTimeout(() => setPhase('wild'), 1100), b = setTimeout(() => setPhase('deal'), 1800);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [dealKey]);
  useEffect(() => {
    if (phase !== 'deal') return;
    if (dealt >= steps.length) { const t = setTimeout(() => setPhase('done'), 350); return () => clearTimeout(t); }
    const t = setTimeout(() => setDealt((d) => d + 1), steps.length > 52 ? 28 : 45);
    return () => clearTimeout(t);
  }, [phase, dealt, steps.length]);
  if (phase === 'done') return null;
  const seats = table.players.length;
  const recent = steps.slice(Math.max(0, dealt - 6), dealt);
  return (
    <div className="absolute inset-0 z-40 bg-background/40" role="status" aria-label="Dealing cards">
      <div className="absolute left-1/2 top-[45cqh] -translate-x-1/2 -translate-y-1/2">
        {phase === 'shuffle' ? (
          <div className="relative h-[20cqh] w-[24cqw]"><div className="absolute left-[4cqw] top-0 animate-riffle-l"><CardBack /></div><div className="absolute right-[4cqw] top-0 animate-riffle-r"><CardBack /></div></div>
        ) : (
          <div className="flex items-end gap-[2cqw]"><CardBack />{<div className="flex flex-col items-center gap-[1cqh]"><PlayingCard card={table.wild} small /><span className="text-[2cqh] font-bold text-gold">WILD JOKER</span></div>}</div>
        )}
      </div>
      {phase === 'deal' && recent.map((s, i) => { const o = seatOffset(s.seat, mySeat, seats); return (
        <div key={`${s.seat}-${s.n}-${i + dealt}`} className="absolute left-1/2 top-[45cqh] animate-deal-fly" style={{ ['--tx' as string]: `${o.x}cqw`, ['--ty' as string]: `${o.y}cqh` }}><CardBack /></div>); })}
      <p className="absolute left-1/2 top-[62cqh] -translate-x-1/2 rounded-lg bg-background/80 px-[2cqw] py-[1cqh] text-[2.6cqh] font-bold">
        {phase === 'shuffle' ? 'Shuffling the deck…' : phase === 'wild' ? 'Wild Joker selected' : `Dealing ${Math.ceil(dealt / Math.max(1, steps.length / 13))} / 13 cards`}
      </p>
      <div className="absolute bottom-[3cqh] left-1/2 flex -translate-x-1/2 gap-[1cqw]">
        <Button variant="secondary" onClick={() => setPhase('done')}>Skip animation</Button>
        <Button variant="ghost" onClick={() => { localStorage.setItem(SKIP_KEY, '1'); setPhase('done'); }}>Always skip</Button>
      </div>
    </div>
  );
}
