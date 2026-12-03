import { Copy, LogOut, Share2 } from 'lucide-react';
import { Avatar } from '@/components/game/TableDecor';
import { Button } from '@/components/ui/button';
import { modeLabel, type Mode } from '@/game/match';
import { cn } from '@/lib/utils';
import { InviteFriends } from '@/components/social/InviteFriends';

export interface WaitingRoomProps {
  room: { code: string; kind: string; mode: number; match_coins: number; capacity: number; host_id: string; turn_seconds: number };
  players: { seat: number; user_id: string; display_name: string }[];
  userId: string;
  /** Seconds until the table starts by itself (public online tables only). */
  secondsLeft: number | null;
  totalSeconds: number;
  fillBots: boolean;
  onFillBots: (v: boolean) => void;
  onStart: () => void;
  onLeave: () => void;
  onCopy: () => void;
  onWhatsApp: () => void;
  busy: boolean;
  message: string;
  idleMinutes: number;
}

/** The waiting page (the "Players Joined" style): avatars in a row, the count, and who is still missing. */
export function WaitingRoom(p: WaitingRoomProps) {
  const online = p.room.kind === 'online';
  const full = p.players.length >= p.room.capacity;
  const left = p.room.capacity - p.players.length;
  const isHost = p.room.host_id === p.userId;
  return (
    <div className="mx-auto max-w-lg" data-testid="waiting-room">
      {!online && (
        <>
          <p data-testid="room-code" className="text-center font-mono text-4xl font-bold">{p.room.code}</p>
          <div className="my-6 flex justify-center gap-3">
            <Button variant="outline" onClick={p.onCopy}><Copy />Copy link</Button>
            <Button variant="secondary" onClick={p.onWhatsApp}><Share2 />WhatsApp</Button>
            <InviteFriends game="rummy" code={p.room.code} />
          </div>
        </>
      )}
      <p className="mb-2 text-center text-sm text-muted-foreground">{modeLabel(p.room.mode as Mode)} · {p.room.match_coins.toLocaleString()} coins</p>
      <p data-testid="joined" className="text-center text-2xl font-bold text-gold">Players Joined: {p.players.length}/{p.room.capacity}</p>
      <p role="status" className="mb-6 text-center text-sm font-semibold">{full ? 'ALL PLAYERS READY' : `WAITING FOR PLAYERS · ${left} more needed`}</p>
      <div data-testid="waiting-seats" className={cn('mx-auto grid max-w-md gap-4', p.room.capacity === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
        {Array.from({ length: p.room.capacity }, (_, i) => {
          const pl = p.players.find((x) => x.seat === i);
          return (
            <div key={pl ? pl.user_id : `empty-${i}`} className="flex flex-col items-center gap-1 text-center">
              {pl
                ? <span className="block h-16 w-16 overflow-hidden rounded-full bg-gold ring-2 ring-gold animate-in zoom-in-50 fade-in duration-500"><Avatar name={pl.display_name} /></span>
                : <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-dashed border-muted-foreground/50 text-xs text-muted-foreground">Empty</span>}
              <span className="max-w-24 truncate text-sm font-semibold">{pl?.display_name ?? `Seat ${i + 1}`}</span>
              {pl && pl.user_id === p.room.host_id && <span className="text-xs text-gold">Host</span>}
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">{p.players.length} / {p.room.capacity} players · {left > 0 ? `${left} seat${left === 1 ? '' : 's'} left` : 'room full'}</p>

      {online ? (
        <p role="timer" className="mt-6 text-center text-sm text-muted-foreground">Finding players · match starts in {p.secondsLeft ?? 0}s · open seats are filled by computer players</p>
      ) : isHost ? (
        <div className="mt-6 space-y-3">
          <label className="flex items-center justify-center gap-2 text-sm"><input type="checkbox" data-testid="fill-bots" checked={p.fillBots} onChange={(e) => p.onFillBots(e.target.checked)} className="h-4 w-4" />Fill empty seats with computer players</label>
          <Button data-testid="start-game" className="w-full" disabled={p.busy || (p.fillBots ? p.players.length < 1 : p.players.length < 2)} onClick={p.onStart}>Start game</Button>
        </div>
      ) : (
        <p className="mt-6 text-center text-sm text-muted-foreground">Waiting for the host to start.</p>
      )}
      {!online && (
        <div className="mt-6 flex flex-col items-center gap-2">
          <Button data-testid="leave-room" variant="ghost" disabled={p.busy} onClick={p.onLeave}><LogOut />Leave room</Button>
          <p className="text-xs text-muted-foreground">The code stops working after {p.idleMinutes} minutes with no activity, or when the game ends.</p>
        </div>
      )}
      {p.message && <p role="status" className="mt-6 break-all text-sm">{p.message}</p>}
    </div>
  );
}
