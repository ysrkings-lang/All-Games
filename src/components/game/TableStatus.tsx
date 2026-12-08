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
    <div data-testid="table-status" className={cn('flex items-center gap-[1.2cqw] rounded-full bg-background/60 px-[max(1.8cqw,9px)] py-[max(1.4cqh,6px)] text-[length:max(3.6cqh,17px)] font-semibold tabular-nums', className)}>
      <Clock className="h-[max(4.4cqh,18px)] w-[max(4.4cqh,18px)]" aria-hidden />
      <span data-testid="table-clock">{now ? clockText(now) : '--:--'}</span>
      <Net aria-hidden className={cn('h-[max(4.4cqh,18px)] w-[max(4.4cqh,18px)]', tone === 'good' && 'text-success', tone === 'slow' && 'text-gold', tone === 'bad' && 'text-destructive', tone === 'none' && 'text-muted-foreground')} />
      <span data-testid="table-ping" data-tone={tone}>{ping === null ? '--' : `${ping}ms`}</span>
    </div>
  );
}
