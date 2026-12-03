import type { Card } from "@/features/teenpatti/engine";
import { cn } from "@/lib/utils";

const SUIT_SYMBOL: Record<Card["suit"], string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  size?: "xs" | "sm" | "md" | "lg";
  isJoker?: boolean;
  delayMs?: number;
  className?: string;
}

export function PlayingCard({
  card,
  faceDown = false,
  size = "md",
  isJoker = false,
  delayMs = 0,
  className,
}: PlayingCardProps) {
  const sizeClasses = {
    xs: "w-7 h-10 text-[10px] rounded",
    sm: "w-10 h-14 text-xs rounded-md",
    md: "w-13 h-19 sm:w-15 sm:h-22 text-sm rounded-lg",
    lg: "w-16 h-24 sm:w-20 sm:h-28 text-base rounded-lg",
  }[size];

  if (faceDown || !card) {
    return (
      <div
        style={{ animationDelay: `${delayMs}ms` }}
        className={cn(
          "jsk-card-deal relative select-none overflow-hidden border border-primary/60 bg-gradient-to-br from-crimson via-card to-emerald-deep shadow-lg",
          sizeClasses,
          className,
        )}
      >
        <div className="absolute inset-1 rounded-[inherit] border border-primary/40 flex items-center justify-center">
          <span className="font-display font-bold text-primary/90 text-[0.65em] tracking-widest">JSK</span>
        </div>
      </div>
    );
  }

  const isRed = card.suit === "H" || card.suit === "D";
  const sym = SUIT_SYMBOL[card.suit];

  return (
    <div
      style={{ animationDelay: `${delayMs}ms` }}
      className={cn(
        "jsk-card-deal relative select-none flex flex-col justify-between bg-ivory p-1 sm:p-1.5 shadow-xl border",
        isJoker ? "border-2 border-primary ring-2 ring-primary/50" : "border-border/70",
        sizeClasses,
        className,
      )}
    >
      <div className={cn("leading-none font-bold flex flex-col items-start", isRed ? "text-crimson" : "text-background")}>
        <span>{card.rank}</span>
        <span className="text-[0.85em]">{sym}</span>
      </div>
      <div
        className={cn(
          "self-center text-[1.4em] leading-none",
          isRed ? "text-crimson" : "text-background",
        )}
      >
        {sym}
      </div>
      {isJoker && (
        <span className="absolute -top-1.5 -right-1.5 rounded-full bg-primary px-1 text-[8px] font-bold text-primary-foreground shadow">
          J
        </span>
      )}
    </div>
  );
}