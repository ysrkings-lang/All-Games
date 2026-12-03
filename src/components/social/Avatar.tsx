import { cn } from '@/lib/utils';
const FACES: Record<string, [string, string]> = {
  a1: ['🦁', '#7c3a0a'], a2: ['🐯', '#8a4b08'], a3: ['🦊', '#9a3412'], a4: ['🐼', '#374151'], a5: ['🦉', '#4c3a1d'], a6: ['🐺', '#1f2937'],
  a7: ['🦅', '#1e3a8a'], a8: ['🐉', '#065f46'], a9: ['🦄', '#6b21a8'], a10: ['🐘', '#475569'], a11: ['🐬', '#075985'], a12: ['🦚', '#115e59'],
};
export const avatarIds = Object.keys(FACES);
/** [emoji, background] of a chosen picture, or null when the id is unknown / not chosen. */
export function faceOf(id?: string | null): [string, string] | null { return id && FACES[id] ? FACES[id]! : null; }
/** A preset avatar (no uploads). */
export function Avatar({ id, size = 36, online, className }: { id?: string | undefined; size?: number; online?: boolean | undefined; className?: string }) {
  const [face, bg] = FACES[id ?? 'a1'] ?? FACES['a1']!;
  return (
    <span className={cn('relative inline-grid shrink-0 place-items-center rounded-full', className)} style={{ width: size, height: size, background: bg, fontSize: size * 0.55 }} aria-hidden>
      {face}
      {online !== undefined && <span className={cn('absolute bottom-0 right-0 rounded-full border-2 border-background', online ? 'bg-emerald-500' : 'bg-zinc-500')} style={{ width: size * 0.3, height: size * 0.3 }} />}
    </span>
  );
}
