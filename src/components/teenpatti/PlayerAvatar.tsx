import { getAvatar } from "@/features/teenpatti/avatars";
import { cn } from "@/lib/utils";

interface PlayerAvatarProps {
  avatarId?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  isActiveTurn?: boolean;
  isDealer?: boolean;
  className?: string;
}

export function PlayerAvatar({
  avatarId,
  size = "md",
  isActiveTurn = false,
  isDealer = false,
  className,
}: PlayerAvatarProps) {
  const avatar = getAvatar(avatarId);
  const sizeMap = {
    xs: "w-7 h-7 text-xs",
    sm: "w-9 h-9 text-sm",
    md: "w-11 h-11 text-base",
    lg: "w-16 h-16 text-2xl",
  }[size];

  return (
    <div className={cn("relative inline-flex shrink-0", className)}>
      <div
        className={cn(
          "flex items-center justify-center rounded-full bg-gradient-to-br border-2 border-primary/70 text-ivory font-display font-bold shadow-md",
          avatar.accentClass,
          sizeMap,
          isActiveTurn && "jsk-turn-glow border-gold-bright",
        )}
      >
        <span>{avatar.symbol}</span>
      </div>
      {isDealer && (
        <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground shadow ring-1 ring-background">
          D
        </span>
      )}
    </div>
  );
}