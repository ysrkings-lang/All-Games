import { Avatar } from "@/components/game/TableDecor";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Shared by the practice table and the online table, so both look the same.
export function Seat({ name, active, seconds, dropped, count, bot, out, score, level, pic, uid }: { uid?: string | undefined; pic?: string | null | undefined; name: string; active: boolean; seconds?: number | undefined; dropped?: boolean; count?: number; bot?: boolean; out?: boolean | undefined; score?: string | undefined; level?: number | undefined }) {
  return (
    <div className={cn("flex items-center gap-[1cqw] rounded-full bg-background/55 py-[0.6cqh] pl-[0.6cqh] pr-[1.6cqw]", dropped && "opacity-40")}>
      <div className={cn("relative grid h-[8cqh] w-[8cqh] place-items-center rounded-full bg-gold font-display text-[length:calc(3.4cqh*var(--tx,1))] font-extrabold text-primary-foreground", active && "animate-turn")}>
        <span className="absolute inset-0 overflow-hidden rounded-full border-2 border-gold"><Avatar name={name} pic={pic} uid={uid} /></span>
        {level !== undefined && <span data-testid="level-badge" title={`Level ${level}`} className="absolute -bottom-[1cqh] -left-[1cqh] z-20 grid h-[4.6cqh] min-w-[4.6cqh] place-items-center rounded-full border-2 border-background bg-gold px-[0.4cqw] text-[length:calc(2.4cqh*var(--tx,1))] font-extrabold leading-none text-primary-foreground shadow-md">{level}</span>}
        {active && seconds !== undefined && <span className="absolute -bottom-[1cqh] -right-[1cqh] grid h-[4.4cqh] w-[4.4cqh] place-items-center rounded-full bg-destructive text-[length:calc(2.2cqh*var(--tx,1))] text-destructive-foreground">{seconds}</span>}
      </div>
      <div className="leading-tight">
        <div className="text-[length:calc(2.6cqh*var(--tx,1))] font-bold">{name}{bot && 
        <span className="ml-[0.6cqw] align-middle text-[length:calc(1.4cqh*var(--tx,1))] font-semibold text-gold/70"></span>
        }</div>        <div className="text-[length:calc(2cqh*var(--tx,1))] text-muted-foreground">{score !== undefined && <><span className="font-bold text-gold" data-testid="seat-score">{score}</span> · </>}{out ? "Out" : dropped ? "Dropped" : count !== undefined ? `${count} cards` : active ? "Your turn" : "Waiting"}</div>
      </div>
    </div>
  );
}

export function CtlButton({ tone, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone: "neutral" | "danger" | "success" | "gold" }) {
  const tones = {
    neutral: "bg-secondary text-secondary-foreground border border-border",
    danger: "bg-destructive text-destructive-foreground",
    success: "bg-success text-success-foreground",
    gold: "bg-gold text-primary-foreground",
  };
  return <Button variant="ghost" {...p} className={cn("h-[9cqh] min-h-0 min-w-[12cqw] rounded-[1.4cqh] px-[2cqw] py-0 text-[length:calc(2.8cqh*var(--tx,1))] leading-none font-extrabold uppercase tracking-wide shadow-card transition active:scale-95 disabled:opacity-40 disabled:active:scale-100", tones[tone], className)} />;
}

export function Modal({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="absolute inset-0 z-50 grid place-items-center bg-background/70 animate-in fade-in">
      <div className={cn(wide ? "w-[88cqw]" : "w-[60cqw]", "max-h-[94cqh] overflow-auto rounded-2xl border border-border bg-card p-[3cqh] text-center shadow-gold animate-in zoom-in-95")}>{children}</div>
    </div>
  );
}

