import { Clock, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getPing, pingTone, subscribePing } from '@/features/presence/ping-store';
import { cn } from '@/lib/utils';

/** "19:34 · 86ms": the clock of this device and the connection speed to the game server (measured by the heartbeat; "--" until the first answer). */
export const clockText = (d: Date): string => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export function TableStatus({ className }: { className?: string }) {
  const ping = useSyncExternalStore(subscribePing, getPing, () => null);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  const tone = pingTone(ping);
  const Net = tone === 'bad' ? WifiOff : Wifi;
  return (
    <div data-testid="table-status" className={cn('flex items-center gap-[1cqw] rounded-full bg-background/60 px-[1.4cqw] py-[1cqh] text-[2cqh] font-semibold tabular-nums', className)}>
      <Clock className="h-[2.6cqh] w-[2.6cqh]" aria-hidden />
      <span data-testid="table-clock">{now ? clockText(now) : '--:--'}</span>
      <Net aria-hidden className={cn('h-[2.6cqh] w-[2.6cqh]', tone === 'good' && 'text-success', tone === 'slow' && 'text-gold', tone === 'bad' && 'text-destructive', tone === 'none' && 'text-muted-foreground')} />
      <span data-testid="table-ping" data-tone={tone}>{ping === null ? '--' : `${ping}ms`}</span>
    </div>
  );
}
