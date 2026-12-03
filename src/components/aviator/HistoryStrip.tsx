import { memo } from "react";
import { cn } from "@/lib/utils";

function tone(m: number): string {
  if (m >= 10) return "bg-gold/15 text-gold";
  if (m >= 2) return "bg-success/15 text-success";
  return "bg-muted text-muted-foreground";
}

export const HistoryStrip = memo(function HistoryStrip({
  history,
}: {
  history: { id: number; crash_point: number }[];
}) {
  return (
    <div
      className="flex gap-1.5 overflow-x-auto py-1 [scrollbar-width:none]"
      aria-label="Previous round results"
    >
      {history.length === 0 && (
        <span className="text-xs text-muted-foreground">Round results will appear here.</span>
      )}
      {history.map((h) => (
        <span
          key={h.id}
          title={`Round ${h.id}`}
          className={cn(
            "font-display shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
            tone(h.crash_point),
          )}
        >
          {h.crash_point.toFixed(2)}x
        </span>
      ))}
    </div>
  );
});
