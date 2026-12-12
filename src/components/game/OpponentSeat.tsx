import { Avatar } from './TableDecor';
import { cn } from '@/lib/utils';
import type { SeatPos } from '@/game/seat-layout';

/** A compact opponent seat placed on the table edge: avatar, name (cut short, full name on hover), points and cards. */
export function OpponentSeat({ name, bot, active, dropped, out, count, score, seconds, pos, seatIndex, reconnecting, pic, uid }: {
  /** A real player's id, for their uploaded photo. */
  uid?: string | undefined;
  /** Their browser went quiet on their turn and they are inside the one-time grace time. */
  reconnecting?: boolean | undefined;
  /** The seat number at the table, so card flights can find this seat on screen. */
  seatIndex?: number | undefined;
  /** Picture chosen by the player ("a1".."a12"). */
  pic?: string | null | undefined;
  name: string; bot?: boolean | undefined; active: boolean; dropped?: boolean | undefined; out?: boolean | undefined; count?: number | undefined; score?: string | undefined; seconds?: number | undefined; pos: SeatPos;
}) {
  return (
    <div
      data-testid="opponent-seat"
      data-seat={seatIndex}
      title={name}
      style={{ left: `${pos.x}cqw`, top: `${pos.y}cqh` }}
      className={cn('absolute z-10 flex h-[9cqh] w-[13.5cqw] -translate-x-1/2 -translate-y-1/2 items-center gap-[0.8cqw] rounded-full bg-background/60 pl-[0.5cqh] pr-[1cqw]', dropped && 'opacity-50', active && 'animate-turn')}
    >
      <span className="relative block h-[7.4cqh] w-[7.4cqh] shrink-0">
        <span className="absolute inset-0 overflow-hidden rounded-full border-2 border-gold bg-gold"><Avatar name={name} pic={pic} uid={uid} /></span>
        {active && seconds !== undefined && <span className="absolute -bottom-[0.6cqh] -right-[0.6cqh] grid h-[3.6cqh] min-w-[3.6cqh] place-items-center rounded-full bg-destructive px-[0.3cqw] text-[length:calc(1.9cqh*var(--tx,1))] leading-none text-destructive-foreground">{seconds}</span>}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[length:calc(2.15cqh*var(--tx,1))] font-bold">{name}{bot && 
        <span className="ml-[0.4cqw] align-middle text-[length:calc(1.2cqh*var(--tx,1))] font-semibold text-gold/70"></span>
        }
        </span>
        <span className="block truncate text-[length:calc(1.65cqh*var(--tx,1))] text-muted-foreground">
          {score !== undefined && score !== '' && <><span className="font-bold text-gold" data-testid="seat-score">{score}</span> · </>}
          {out ? 'Out' : dropped ? 'Dropped' : reconnecting ? <span data-testid="seat-reconnecting" className="font-bold text-gold">Reconnecting…</span> : count !== undefined ? `${count} cards` : ''}
        </span>
      </span>
    </div>
  );
}
