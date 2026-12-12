import { useEffect, useMemo, useState } from 'react';
import { CardBack, PlayingCard } from './PlayingCard';
import { Button } from '@/components/ui/button';
import type { Table } from '@/game/table';
import { dealPlan, seatOffset } from '@/game/deal-plan';
import { DEAL_ANIM_MS, MOVE_MS, START_COUNTDOWN_MS, TOSS_MS, TOSS_TOTAL_MS } from '@/game/toss';
const SKIP_KEY = 'jsk-skip-deal-animation';
/** Shuffle + deal overlay that replays the real deal (card counts and wild joker from the server state).
 *  Other players' cards are only ever shown face-down; it never changes game state. */
export function DealAnimation({ table, mySeat, dealKey, age }: { table: Table; mySeat: number; dealKey: string; age?: number }) {
  const fresh = table.lastActionId === 0 && table.phase === 'draw';
  const [phase, setPhase] = useState<'count' | 'toss' | 'move' | 'shuffle' | 'wild' | 'deal' | 'done'>('done');
  const [dealt, setDealt] = useState(0);
  const [count, setCount] = useState(Math.ceil(START_COUNTDOWN_MS / 1000));
  const steps = useMemo(() => dealPlan(table.players.map((p) => p.hand.length), (table.turn) % table.players.length), [dealKey]);
  useEffect(() => {
    if (!fresh) { setPhase('done'); return; }
    // Online: the deal began a while ago (someone joined/reloaded late, nobody has moved yet) - the toss is over, do not show it.
    if (age !== undefined && age > (table.toss ? TOSS_TOTAL_MS : 0) + DEAL_ANIM_MS + 3000) { setPhase('done'); return; }
    // Play the toss/deal only once per deal: a refresh (or coming back) before the first move must not show it again.
    const seenKey = `jsk-deal-anim-${dealKey}`;
    const seenAt = Number(sessionStorage.getItem(seenKey) ?? 0);
    if (seenAt && Date.now() - seenAt > 1500) { setPhase('done'); return; }
    if (!seenAt) sessionStorage.setItem(seenKey, String(Date.now()));
    const skip = localStorage.getItem(SKIP_KEY) === '1';
    setDealt(0);
    // The toss is always shown (3 s of cards, then the players slide to their new seats), even when the dealing animation is switched off.
    const lead = table.toss ? TOSS_TOTAL_MS : 0;
    // A new match: "The game will start in 5…1 seconds", then the toss cards, then the players slide to their seats.
    const startIn = table.toss ? Math.max(0, START_COUNTDOWN_MS - (age ?? 0)) : 0;
    setCount(Math.ceil(startIn / 1000));
    setPhase(table.toss ? (startIn > 0 ? 'count' : 'toss') : skip ? 'done' : 'shuffle');
    const tick = table.toss && startIn > 0 ? setInterval(() => setCount((c) => Math.max(0, c - 1)), 1000) : undefined;
    const t2 = table.toss && startIn > 0 ? setTimeout(() => { clearInterval(tick); setPhase('toss'); }, startIn) : undefined;
    const t1 = table.toss ? setTimeout(() => setPhase('move'), START_COUNTDOWN_MS + TOSS_MS - (age ?? 0)) : undefined;
    const t0 = setTimeout(() => setPhase(skip ? 'done' : 'shuffle'), lead);
    const a = skip ? undefined : setTimeout(() => setPhase('wild'), lead + 1100), b = skip ? undefined : setTimeout(() => setPhase('deal'), lead + 1800);
    return () => { clearInterval(tick); clearTimeout(t2); clearTimeout(t1); clearTimeout(t0); clearTimeout(a); clearTimeout(b); };
  }, [dealKey]);
  useEffect(() => {
    if (phase !== 'deal') return;
    if (dealt >= steps.length) { const t = setTimeout(() => setPhase('done'), 350); return () => clearTimeout(t); }
    const t = setTimeout(() => setDealt((d) => d + 1), steps.length > 52 ? 28 : 45);
    return () => clearTimeout(t);
  }, [phase, dealt, steps.length]);
  if (phase === 'done') return null;
  const seats = table.players.length;
  if (phase === 'count') return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-background/90" role="status" aria-label="The game is about to start" data-testid="start-countdown">
      <div className="text-center">
        <p className="text-[length:max(3.2cqh,15px)] font-bold text-gold">The game will start in</p>
        <p data-testid="start-count" key={count} className="font-display text-[length:max(14cqh,48px)] font-extrabold leading-none text-foreground animate-in zoom-in-50 fade-in duration-300">{count}</p>
        <p className="text-[length:max(2.6cqh,12px)] text-muted-foreground">seconds</p>
      </div>
    </div>
  );
  if ((phase === 'toss' || phase === 'move') && table.toss) {
    const toss = table.toss, first = table.players[toss.first], moved = phase === 'move';
    return (
      <div className="absolute inset-0 z-40 bg-background/90" role="status" aria-label="Toss for the seats" data-testid="toss" data-phase={phase}>
        {toss.cards.map((c, seat) => { if (!c) return null;
          const o = seatOffset(seat, mySeat, seats, moved ? toss.order : undefined); const win = seat === toss.first; return (
          <div key={seat} data-testid="toss-card" data-seat={seat} className="absolute flex flex-col items-center gap-[0.6cqh]" style={{ left: `calc(50% + ${o.x}cqw)`, top: `calc(45cqh + ${o.y * 0.7}cqh)`, transform: 'translate(-50%, -50%)', transition: `left ${MOVE_MS * 0.6}ms ease-in-out, top ${MOVE_MS * 0.6}ms ease-in-out` }}>
            <div className={moved && win ? 'rounded-lg ring-4 ring-gold' : ''}><PlayingCard card={c} small /></div>
            <span className={`text-[length:max(2.6cqh,12px)] font-bold ${moved && win ? 'text-gold' : 'text-foreground'}`}>{table.players[seat]?.name}</span>
          </div>); })}
        <p data-testid="toss-text" className="absolute left-1/2 top-[45cqh] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-background px-[2cqw] py-[1cqh] text-[length:max(3.2cqh,15px)] font-bold text-gold">{moved ? (toss.first === mySeat ? 'You play first' : `${first?.name} plays first`) : 'Toss: highest card plays first'}</p>
      </div>
    );
  }
  const recent = steps.slice(Math.max(0, dealt - 6), dealt);
  return (
    <div className="absolute inset-0 z-40 bg-background/40" role="status" aria-label="Dealing cards">
      <div className="absolute left-1/2 top-[45cqh] -translate-x-1/2 -translate-y-1/2">
        {phase === 'shuffle' ? (
          <div className="relative h-[20cqh] w-[24cqw]"><div className="absolute left-[4cqw] top-0 animate-riffle-l"><CardBack /></div><div className="absolute right-[4cqw] top-0 animate-riffle-r"><CardBack /></div></div>
        ) : (
          <div className="flex items-end gap-[2cqw]"><CardBack />{<div className="flex flex-col items-center gap-[1cqh]"><PlayingCard card={table.wild} small /><span className="text-[length:calc(2cqh*var(--tx,1))] font-bold text-gold">WILD JOKER</span></div>}</div>
        )}
      </div>
      {phase === 'deal' && recent.map((s, i) => { const o = seatOffset(s.seat, mySeat, seats, table.order); return (
        <div key={`${s.seat}-${s.n}-${i + dealt}`} className="absolute left-1/2 top-[45cqh] animate-deal-fly" style={{ ['--tx' as string]: `${o.x}cqw`, ['--ty' as string]: `${o.y}cqh` }}><CardBack /></div>); })}
      <p className="absolute left-1/2 top-[62cqh] -translate-x-1/2 rounded-lg bg-background/80 px-[2cqw] py-[1cqh] text-[length:calc(2.6cqh*var(--tx,1))] font-bold">
        {phase === 'shuffle' ? 'Shuffling the deck…' : phase === 'wild' ? 'Wild Joker selected' : `Dealing ${Math.ceil(dealt / Math.max(1, steps.length / 13))} / 13 cards`}
      </p>
      <div className="absolute bottom-[3cqh] left-1/2 flex -translate-x-1/2 gap-[1cqw]">
        <Button variant="secondary" onClick={() => setPhase('done')}>Skip animation</Button>
        <Button variant="ghost" onClick={() => { localStorage.setItem(SKIP_KEY, '1'); setPhase('done'); }}>Always skip</Button>
      </div>
    </div>
  );
}
