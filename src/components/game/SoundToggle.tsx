import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getVolume, play, setSoundOn, setVolume, soundOn } from '@/game/sound';
import { cn } from '@/lib/utils';

/** Round speaker button: a tap switches table sounds on or off; hover or focus opens a volume slider (both remembered on this device). */
export function SoundToggle({ className }: { className?: string }) {
  const [on, setOn] = useState(true);
  const [vol, setVol] = useState(100);
  useEffect(() => { setOn(soundOn()); setVol(getVolume()); }, []);
  const Icon = !on || vol === 0 ? VolumeX : vol < 50 ? Volume1 : Volume2;
  return (
    <div className="group relative">
      <button type="button" data-testid="sound-toggle" aria-label={on ? 'Sound off' : 'Sound on'} onClick={() => { setSoundOn(!on); setOn(!on); }}
        className={cn('grid h-[max(9.4cqh,36px)] w-[max(9.4cqh,36px)] place-items-center rounded-full bg-background/60', className)}>
        <Icon className="h-[max(4.8cqh,20px)] w-[max(4.8cqh,20px)]" />
      </button>
      <div data-testid="volume-panel" className="absolute right-0 top-full z-40 hidden items-center gap-[1cqw] rounded-full bg-background/90 px-[1.6cqw] py-[1cqh] shadow-card group-focus-within:flex group-hover:flex">
        <input data-testid="volume-slider" type="range" min={0} max={100} step={5} value={vol} aria-label="Volume"
          onChange={(e) => { const v = Number(e.target.value); setVol(v); setVolume(v); if (v > 0 && !on) { setSoundOn(true); setOn(true); } }}
          onPointerUp={() => play('pick')} onKeyUp={() => play('pick')} className="h-[2cqh] w-[16cqw] accent-[var(--gold,#d4a017)]" />
        <span className="w-[4.6cqw] text-right text-[length:calc(2cqh*var(--tx,1))] tabular-nums">{vol}%</span>
      </div>
    </div>
  );
}
