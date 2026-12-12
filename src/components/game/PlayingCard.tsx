import { RANK_LABEL, SUIT_SYMBOL, type Card } from "@/game/engine";
import { cn } from "@/lib/utils";
import logo from '@/assets/jsk-logo.png';

export function PlayingCard({ card, wild, className, style, small }: { card: Card; wild?: boolean; className?: string; style?: React.CSSProperties; small?: boolean }) {
  const red = card.suit === "H" || card.suit === "D";
  const printed = card.rank === 0;
  return (
    <div
      className={cn("relative select-none rounded-[8%] bg-playing-card shadow-card border border-card-black/20", red ? "text-card-red" : "text-card-black", (wild || printed) && "joker-glow ring-[0.35cqh] ring-gold bg-gradient-to-b from-amber-50 to-amber-200", className)}
      style={{ width: small ? "calc(var(--cw) * 0.8)" : "var(--cw)", height: small ? "calc(var(--ch) * 0.8)" : "var(--ch)", ...style }}
    >
      {printed ? (
        <div className="flex h-full flex-col items-center justify-center text-card-red">
          <span style={{ fontSize: "calc(var(--cw) * 0.68)" }}>🃏</span>
          <span className="font-display font-extrabold" style={{ fontSize: "calc(var(--cw) * 0.22)" }}>JOKER</span>
        </div>
      ) : (
        <>
          <div className="absolute left-[8%] top-[4%] flex flex-col items-center leading-none font-extrabold" style={{ fontSize: "calc(var(--cw) * 0.4)" }}>
            <span>{RANK_LABEL[card.rank]}</span>
            <span style={{ fontSize: "calc(var(--cw) * 0.34)" }}>{SUIT_SYMBOL[card.suit]}</span>
          </div>
          <span className="absolute bottom-[6%] right-[10%] leading-none" style={{ fontSize: "calc(var(--cw) * 0.55)" }}>{SUIT_SYMBOL[card.suit]}</span>
        </>
      )}
      {wild && !printed && (
        <span className="absolute right-[6%] top-[5%] rounded-[20%] bg-gold px-[6%] font-extrabold leading-tight text-primary-foreground" style={{ fontSize: "calc(var(--cw) * 0.26)" }}>J</span>
      )}
    </div>
  );
}

export function CardBack({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cn("card-back relative grid place-items-center rounded-[8%] shadow-card", className)} style={{ width: "var(--cw)", height: "var(--ch)", ...style }}><img src={logo} alt="JSK Rummy card back" className="pointer-events-none w-[90%] object-contain" /></div>;
}
