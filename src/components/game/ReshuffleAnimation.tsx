import { CardBack } from './PlayingCard';

/** Shown for a moment when the closed deck ran out: the open pile is shuffled back into a new closed deck. Cosmetic only, never blocks a tap. */
export function ReshuffleAnimation() {
  return (
    <div data-testid="deck-notice" role="status" aria-label="Closed deck reshuffled" className="pointer-events-none absolute inset-0 z-30 bg-background/30 animate-in fade-in">
      <div className="absolute left-1/2 top-[42cqh] -translate-x-1/2 -translate-y-1/2">
        <div className="relative h-[20cqh] w-[24cqw]">
          <div className="absolute left-[4cqw] top-0 animate-riffle-l"><CardBack /></div>
          <div className="absolute right-[4cqw] top-0 animate-riffle-r"><CardBack /></div>
        </div>
      </div>
      <p className="absolute left-1/2 top-[62cqh] -translate-x-1/2 rounded-lg bg-background/80 px-[2cqw] py-[1cqh] text-[length:calc(2.6cqh*var(--tx,1))] font-bold">Closed deck reshuffled</p>
    </div>
  );
}
