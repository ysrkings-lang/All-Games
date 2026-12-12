import { useCallback, useEffect, useRef, useState } from 'react';
import { PlayingCard } from '@/components/game/PlayingCard';
import { classifyGroup, handPoints, type Card } from '@/game/engine';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';
const KIND_LABEL = { pure: "Pure Sequence", impure: "Sequence", set: "Set", invalid: "Invalid" } as const;
/** The bar under a group: a green bar with its name when it is a valid group, a red bar "Invalid (points)" when it is not. */
export const groupLabel = (kind: keyof typeof KIND_LABEL, points: number): string => (kind === "invalid" ? `Invalid (${points})` : KIND_LABEL[kind]);
/** Is the pointer on (or just around) the open deck? */
function overOpenDeck(x: number, y: number): boolean {
  const el = document.querySelector<HTMLElement>('[data-flight="open-deck"]');
  if (!el) return false;
  const r = el.getBoundingClientRect(), pad = 24;
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}
interface DragState { id: string; x0: number; y0: number; dx: number; dy: number; active: boolean }

export function Hand({ groups, wildRank, selected, portrait, dealt, freshId, onTap, onMove, onMoveGroup, onDiscard, locked }: {
  /** When it is time to discard: dropping a dragged card on the open deck throws it away. Without it dropping there does nothing. */
  onDiscard?: ((id: string) => void) | undefined;
  /** After submitting my cards: no dragging, no selecting; the hand is dimmed a little. */
  locked?: boolean;
  /** Arrows on the bar under each group move the whole group one place left (-1) or right (+1). Without it no arrows are shown. */
  onMoveGroup?: (group: number, dir: -1 | 1) => void;
  groups: Card[][]; wildRank: number; selected: string[]; portrait: boolean; dealt: boolean; freshId: string | null;
  onTap: (id: string) => void; onMove: (id: string, group: number, index: number) => void;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  const onDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    setDrag({ id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, active: false });
  };

  const findTarget = useCallback((x: number, y: number): { g: number; i: number } | null => {
    const els = document.elementsFromPoint(x, y) as HTMLElement[];
    for (const el of els) {
      const cardEl = el.closest<HTMLElement>("[data-card]");
      if (cardEl && cardEl.dataset["card"] !== dragRef.current?.id) {
        const r = cardEl.getBoundingClientRect();
        const g = Number(cardEl.dataset["g"]), i = Number(cardEl.dataset["i"]);
        const along = portrait ? (y - r.top) / r.height : (x - r.left) / r.width;
        // cards overlap: only the visible left strip belongs to this card
        return { g, i: along < 0.5 ? i : i + 1 };
      }
      if (el.dataset["newgroup"]) return { g: Number(el.dataset["newgroup"]), i: 0 };
      if (el.dataset["group"] !== undefined) return { g: Number(el.dataset["group"]), i: 99 };
    }
    return null;
  }, [portrait]);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
      setDrag({ ...d, dx, dy, active: d.active || Math.hypot(dx, dy) > 8 });
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current; setDrag(null);
      if (!d) return;
      if (!d.active) { onTap(d.id); return; }
      if (onDiscard && overOpenDeck(e.clientX, e.clientY)) { onDiscard(d.id); return; }
      const t = findTarget(e.clientX, e.clientY);
      if (t) onMove(d.id, t.g, t.i);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  }, [drag !== null, findTarget, onMove, onTap, onDiscard]);

  // While a card is being dragged and a discard is possible, light up the open deck (see styles.css)
  const lifting = Boolean(drag?.active && onDiscard);
  useEffect(() => {
    if (!lifting) return;
    document.body.dataset["cardDrag"] = "1";
    return () => { delete document.body.dataset["cardDrag"]; };
  }, [lifting]);

  // translate screen deltas into the (possibly rotated) table's coordinates
  const local = (d: DragState) => (portrait ? { x: d.dy, y: -d.dx } : { x: d.dx, y: d.dy });
  let n = 0;

  return (
    <div data-testid="hand" data-locked={locked ? "true" : "false"} className={cn("absolute bottom-[13cqh] left-0 right-0 flex items-end justify-center pl-[9cqw] pr-[1cqw] transition-opacity", locked && "pointer-events-none opacity-70")}>
      <div className={cn("flex items-end", groups.length > 7 ? "gap-[0.5cqw]" : "gap-[1.4cqw]")}>
        {groups.map((g, gi) => {
          const kind = g.length >= 3 ? classifyGroup(g, wildRank) : "invalid";
          return (
            <div key={gi} data-group={gi} className={cn("flex flex-col items-center", groups.length > 7 ? "min-w-[7.2cqw]" : "min-w-[8.5cqw]")}>
              <div className="flex pt-[3cqh]" data-group={gi}>
                {g.map((c, i) => {
                  const order = n++;
                  const isDrag = drag?.active && drag.id === c.id;
                  const off = isDrag ? local(drag) : null;
                  return (
                    <div key={c.id} data-card={c.id} data-g={gi} data-i={i} onPointerDown={locked ? undefined : (e) => onDown(e, c.id)}
                      className={cn("relative cursor-grab transition-transform duration-150", !dealt && "animate-deal", c.id === freshId && dealt && "animate-in slide-in-from-top-20 fade-in duration-300")}
                      style={{
                        marginLeft: i === 0 ? 0 : "calc(var(--cw) * -0.42)",
                        transform: off ? `translate(${off.x}px, ${off.y}px) scale(1.08)` : selected.includes(c.id) ? "translateY(-2.6cqh)" : undefined,
                        zIndex: isDrag ? 50 : undefined,
                        pointerEvents: isDrag ? "none" : undefined,
                        transition: isDrag ? "none" : undefined,
                        animationDelay: !dealt ? `${order * 70}ms` : undefined,
                      }}>
                      <PlayingCard card={c} wild={c.rank === wildRank} className={cn(selected.includes(c.id) && "ring-[0.5cqh] ring-gold")} />
                    </div>
                  );
                })}
              </div>
              <div data-testid="group-label" data-kind={kind} className={cn("mt-[0.8cqh] flex min-h-[4cqh] items-stretch self-stretch overflow-hidden rounded-[0.7cqh] text-[length:calc(1.8cqh*var(--tx,1))] font-bold shadow-card",
                kind === "invalid" ? "bg-destructive text-destructive-foreground" : "bg-success text-success-foreground")}>
                {onMoveGroup ? <button type="button" data-testid="group-left" aria-label={`Move group ${gi + 1} left`} disabled={locked || gi === 0} onClick={() => onMoveGroup(gi, -1)} className={`grid w-[2.8cqw] shrink-0 place-items-center disabled:opacity-25 ${gi === 0 ? 'invisible' : ''}`}><ChevronLeft className="h-[2.4cqh] w-[2.4cqh]" aria-hidden /></button> : <span className="w-[0.8cqw] shrink-0" />}
                <span data-testid="group-name" className="flex-1 self-center truncate text-center">{groupLabel(kind, handPoints([g], wildRank))}</span>
                {onMoveGroup ? <button type="button" data-testid="group-right" aria-label={`Move group ${gi + 1} right`} disabled={locked || gi === groups.length - 1} onClick={() => onMoveGroup(gi, 1)} className={`grid w-[2.8cqw] shrink-0 place-items-center disabled:opacity-25 ${gi === groups.length - 1 ? 'invisible' : ''}`}><ChevronRight className="h-[2.4cqh] w-[2.4cqh]" aria-hidden /></button> : <span className="w-[0.8cqw] shrink-0" />}
              </div>
            </div>
          );
        })}
        <div data-newgroup={groups.length}
          className={cn("grid place-items-center self-stretch rounded-lg border-2 border-dashed text-[length:calc(2cqh*var(--tx,1))] font-semibold transition-opacity",
            drag?.active ? "border-gold text-gold opacity-100" : "border-transparent opacity-0")}
          style={{ width: "calc(var(--cw) * 0.9)" }}>
          New
        </div>
      </div>
    </div>
  );
}
