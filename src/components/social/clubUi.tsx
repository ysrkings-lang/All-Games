import { Crown, Flame, Heart, Moon, Shield, Spade, Star, Zap, Diamond, Club as ClubIcon } from 'lucide-react';
import type { ComponentType } from 'react';
const ICONS: Record<string, ComponentType<{ className?: string }>> = { crown: Crown, spade: Spade, heart: Heart, diamond: Diamond, club: ClubIcon, star: Star, flame: Flame, shield: Shield, bolt: Zap, moon: Moon };
/** A preset club logo (no uploads). */
export function ClubLogo({ logo, size = 40 }: { logo: string; size?: number }) {
  const Icon = ICONS[logo] ?? Crown;
  return <span className="inline-grid shrink-0 place-items-center rounded-xl bg-primary/15 text-primary" style={{ width: size, height: size }} aria-hidden><Icon className="h-1/2 w-1/2" /></span>;
}
