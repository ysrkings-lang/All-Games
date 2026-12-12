import logo from '@/assets/jsk-logo.png';
import { faceOf } from '@/components/social/Avatar';
import { useState } from 'react';
import { avatarPhotoUrl } from '@/features/avatar-photo';
/** Oval felt table with a faint JSK logo printed in the centre. */
export function TableWatermark() {
  return (
    <div aria-hidden data-testid="table-oval" style={{ left: "clamp(13cqw, 14.5cqw, 16cqw)", right: "clamp(13cqw, 14.5cqw, 16cqw)", top: "clamp(23cqh, 24cqh, 26cqh)", bottom: "clamp(24cqh, 26cqh, 28cqh)" }} className="pointer-events-none absolute rounded-[50%] border-[1.4cqh] border-rail bg-felt-inner shadow-[inset_0_0_6cqh_oklch(0_0_0/45%)]">
      <img src={logo} alt="" className="absolute left-1/2 top-1/2 h-[40cqh] w-auto -translate-x-1/2 -translate-y-1/2 opacity-[0.12] mix-blend-luminosity" />
    </div>
  );
}
const STYLES = ['avataaars', 'adventurer', 'personas', 'micah'] as const;
/** Illustrated profile picture, stable per player name, varied across players. */
export function avatarUrl(name: string) {
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `https://api.dicebear.com/9.x/${STYLES[h % STYLES.length]}/svg?seed=${encodeURIComponent(name)}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`;
}
/** The picture the player chose (pic = "a1".."a12") fills the round frame; without one, the illustrated picture for the name. */
export function Avatar({ name, className, pic, uid }: { name: string; className?: string; pic?: string | null | undefined; /** A real player's id: their uploaded photo shows first when there is one. */ uid?: string | undefined }) {
  const [noPhoto, setNoPhoto] = useState(false);
  const face = faceOf(pic);
  if (uid && !noPhoto) return <img data-testid="player-photo" src={avatarPhotoUrl(uid)} alt="" className="h-full w-full rounded-full object-cover" onError={() => setNoPhoto(true)} />;
  if (face) return <span data-testid="chosen-avatar" data-pic={pic} className="grid h-full w-full place-items-center rounded-full text-[length:calc(4.4cqh*var(--tx,1))] leading-none" style={{ background: face[1] }}>{face[0]}</span>;
  return <img src={avatarUrl(name)} alt="" loading="lazy" className={className ?? 'h-full w-full rounded-full object-cover'} />;
}
