import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { CardBack, PlayingCard } from './PlayingCard';
import { AnimationQueue, type FlightHandle } from '@/game/animation-queue';
import { diffMoves, type CardMove } from '@/game/card-moves';
import type { Card } from '@/game/engine';
import type { Table } from '@/game/table';

// Realistic card pick / discard animation. No library: CSS transforms through the Web Animations API (transform + opacity only, so it stays on the GPU),
// plus the FLIP technique for the hand. It only ever REACTS to a table snapshot the server (or the local engine) has already confirmed, it never changes
// game state, never blocks input (the flying cards ignore the mouse) and never touches a turn timer. Opponents' closed-deck cards are only ever drawn as a card back.

interface Box { x: number; y: number; w: number; h: number }
interface FlightSpec {
  key: number; from: Box; to: Box;
  /** The card face to draw. Left out for an opponent's closed-deck pick, so no face can ever be rendered for it. */
  card?: Card; wildRank: number;
  startFaceUp: boolean; endFaceUp: boolean;
  startScale: number; shrink: boolean; tilt: number; ms: number;
  ready: (h: FlightHandle) => void;
}

export const PICK_MS = 400;
export const DISCARD_MS = 350;
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
/** Landing tilt of a discarded card: -5 to +5 degrees, the same for the same card. */
export const tiltFor = (id: string): number => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return ((h % 101) / 100) * 10 - 5; };

function FlightView({ spec }: { spec: FlightSpec }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const o = outer.current, i = inner.current;
    if (!o || !i) return;
    const dx = spec.to.x + spec.to.w / 2 - (spec.from.x + spec.from.w / 2);
    const dy = spec.to.y + spec.to.h / 2 - (spec.from.y + spec.from.h / 2);
    const end = spec.shrink ? 0.35 : spec.to.w / spec.from.w;
    const lift = Math.min(spec.from.h * 0.25, Math.abs(dy) * 0.15);
    const flight = o.animate([
      { transform: `translate(0px, 0px) scale(${spec.startScale}) rotate(0deg)`, opacity: 1, offset: 0 },
      { transform: `translate(${dx * 0.4}px, ${dy * 0.4 - lift}px) scale(${1.05 * end}) rotate(${spec.tilt * 0.4}deg)`, opacity: 1, offset: 0.4 },
      { transform: `translate(${dx}px, ${dy}px) scale(${end}) rotate(${spec.tilt}deg)`, opacity: 1, offset: 0.85 },
      { transform: `translate(${dx}px, ${dy}px) scale(${end}) rotate(0deg)`, opacity: spec.shrink ? 0 : 1, offset: 1 },
    ], { duration: spec.ms, easing: EASE_OUT, fill: 'forwards' });
    const from = spec.startFaceUp ? 180 : 0, to = spec.endFaceUp ? 180 : 0;
    // A card that turns face-up turns in the middle of the flight; a face-up card that lands at a seat turns face-down at the end.
    const flip = from === to ? [{ transform: `rotateY(${from}deg)` }, { transform: `rotateY(${to}deg)` }]
      : spec.endFaceUp ? [{ transform: `rotateY(${from}deg)`, offset: 0 }, { transform: `rotateY(${to}deg)`, offset: 0.6 }, { transform: `rotateY(${to}deg)`, offset: 1 }]
      : [{ transform: `rotateY(${from}deg)`, offset: 0 }, { transform: `rotateY(${from}deg)`, offset: 0.7 }, { transform: `rotateY(${to}deg)`, offset: 1 }];
    const turn = i.animate(flip, { duration: spec.ms, easing: 'ease-in-out', fill: 'forwards' });
    spec.ready({
      finish: () => { try { flight.finish(); turn.finish(); } catch { /* already finished */ } },
      // Resolves only on a real finish (a cancelled animation, for example React's development double-run of effects, must not end the flight).
      done: new Promise<void>((resolve) => { let n = 0; const one = () => { if (++n === 2) resolve(); }; flight.addEventListener('finish', one); turn.addEventListener('finish', one); }),
    });
    return () => { flight.cancel(); turn.cancel(); };
  }, [spec]);
  return (
    <div ref={outer} data-testid="card-flight" style={{ position: 'absolute', left: spec.from.x, top: spec.from.y, width: spec.from.w, height: spec.from.h, perspective: 900, willChange: 'transform, opacity', filter: 'drop-shadow(0 1.2cqh 1.4cqh rgb(0 0 0 / 45%))', pointerEvents: 'none' }}>
      <div ref={inner} style={{ position: 'relative', width: '100%', height: '100%', transformStyle: 'preserve-3d', transform: `rotateY(${spec.startFaceUp ? 180 : 0}deg)` }}>
        <div style={{ position: 'absolute', inset: 0, backfaceVisibility: 'hidden' }}><CardBack style={{ width: '100%', height: '100%' }} /></div>
        {spec.card && <div style={{ position: 'absolute', inset: 0, backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}><PlayingCard card={spec.card} wild={spec.card.rank === spec.wildRank} style={{ width: '100%', height: '100%' }} /></div>}
      </div>
    </div>
  );
}

/**
 * Watches the table and animates each confirmed pick / discard. Put `rootRef` on the table's root element and render `layer` inside it.
 * `pending[seat]` is the number of cards still flying to that seat: subtract it from the seat's card count so the count changes when the card lands.
 */
export function useCardFlights({ table, mySeat, dealKey, enabled }: { table: Table; mySeat: number; dealKey: string; enabled: boolean }): { rootRef: RefObject<HTMLDivElement | null>; layer: ReactNode; pending: Record<number, number> } {
  const rootRef = useRef<HTMLDivElement>(null);
  const [flight, setFlight] = useState<FlightSpec | null>(null);
  const [pending, setPending] = useState<Record<number, number>>({});
  const prevTable = useRef<Table | null>(null);
  const prevDeal = useRef(dealKey);
  const prevRects = useRef<Map<string, Box>>(new Map());
  const hidden = useRef<{ cards: Set<string>; openTop: boolean }>({ cards: new Set(), openTop: false });
  const keyRef = useRef(0);
  const tableRef = useRef(table);
  tableRef.current = table;
  const safety = useRef<number | undefined>(undefined);

  const bump = (seat: number, by: number) => setPending((p) => ({ ...p, [seat]: Math.max(0, (p[seat] ?? 0) + by) }));
  const rel = (root: HTMLElement, el: Element): Box => { const r = el.getBoundingClientRect(), b = root.getBoundingClientRect(); return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height }; };
  const cardEl = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`);
  const setVisible = (el: HTMLElement | null, on: boolean) => { if (el) el.style.visibility = on ? '' : 'hidden'; };
  const applyHidden = (root: HTMLElement) => {
    hidden.current.cards.forEach((id) => setVisible(cardEl(root, id), false));
    root.querySelectorAll<HTMLElement>('[data-flight="open-deck"] > *').forEach((el) => setVisible(el, !hidden.current.openTop));
  };
  const unhideAll = () => {
    const root = rootRef.current; hidden.current.cards.clear(); hidden.current.openTop = false;
    if (root) { root.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => setVisible(el, true)); applyHidden(root); }
  };

  const queue = useRef<AnimationQueue<CardMove> | null>(null);
  if (!queue.current) {
    queue.current = new AnimationQueue<CardMove>((move, reduced) => {
      const root = rootRef.current;
      let finished = false, resolveDone: () => void = () => undefined, inner: FlightHandle | null = null;
      const done = new Promise<void>((r) => { resolveDone = r; });
      const land = () => {
        if (move.kind === 'pick' && move.seat === mySeat && move.cardId) { hidden.current.cards.delete(move.cardId); if (root) setVisible(cardEl(root, move.cardId), true); }
        if (move.kind === 'discard') { hidden.current.openTop = false; if (root) applyHidden(root); }
        if (move.kind === 'pick' && move.seat !== mySeat) bump(move.seat, -1);
      };
      const end = () => { if (finished) return; finished = true; land(); setFlight((f) => (f && f.key === currentKey ? null : f)); resolveDone(); };
      let currentKey = -1;
      const handle: FlightHandle = { finish: () => { if (inner) inner.finish(); end(); }, done };
      if (!root) { end(); return handle; }

      // Plain fade for people who prefer reduced motion: no flight, the arriving card just fades in.
      if (reduced) {
        const fade = (target: HTMLElement) => { setVisible(target, true); const a = target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 }); void a.finished.then(end, end); };
        const look = (tries: number) => {
          if (finished) return;
          const target = move.kind === 'pick' && move.seat === mySeat && move.cardId ? cardEl(root, move.cardId) : move.kind === 'discard' ? root.querySelector<HTMLElement>('[data-flight="open-deck"] > *') : null;
          if (target) fade(target);
          else if (tries > 0 && move.kind === 'pick' && move.seat === mySeat) requestAnimationFrame(() => look(tries - 1)); // my new card shows up a frame later
          else end();
        };
        look(12);
        return handle;
      }

      const t = tableRef.current;
      const closed = root.querySelector('[data-flight="closed-deck"]'), open = root.querySelector('[data-flight="open-deck"]');
      const closedBox = closed ? rel(root, closed) : null, openBox = open ? rel(root, open) : null;
      const seatEl = move.seat !== mySeat ? root.querySelector(`[data-seat="${move.seat}"]`) : null;
      const seatBox = seatEl ? rel(root, seatEl) : null;
      const launch = (spec: Omit<FlightSpec, 'key' | 'ready' | 'wildRank'>) => {
        currentKey = ++keyRef.current;
        setFlight({ ...spec, key: currentKey, wildRank: t.wildRank, ready: (h) => { inner = h; if (finished) h.finish(); else void h.done.then(end); } });
      };
      const around = (c: Box, w: number, h: number): Box => ({ x: c.x + c.w / 2 - w / 2, y: c.y + c.h / 2 - h / 2, w, h });

      // Gold glow on the deck the card is taken from (the closed deck or the open deck), for anyone's pick.
      if (move.kind === 'pick') {
        const deck = move.from === 'deck' ? closed : open;
        if (deck instanceof HTMLElement) deck.animate([
          { filter: 'drop-shadow(0 0 0 rgb(245 190 50 / 0))', offset: 0 },
          { filter: 'drop-shadow(0 0 1.6cqh rgb(245 190 50)) drop-shadow(0 0 3cqh rgb(245 190 50 / 0.8))', offset: 0.3 },
          { filter: 'drop-shadow(0 0 0 rgb(245 190 50 / 0))', offset: 1 },
        ], { duration: 700, easing: 'ease-out' });
      }

      if (move.kind === 'pick' && move.seat === mySeat) {
        const from = move.from === 'deck' ? closedBox : openBox;
        const find = (tries: number) => {
          if (finished) return;
          const dest = move.cardId ? cardEl(root, move.cardId) : null;
          if (!dest) { if (tries > 0) requestAnimationFrame(() => find(tries - 1)); else end(); return; }
          if (move.cardId) { hidden.current.cards.add(move.cardId); setVisible(dest, false); }
          const card = move.card ?? t.players[mySeat]?.hand.find((c) => c.id === move.cardId);
          if (!from || !card) { end(); return; }
          launch({ from, to: rel(root, dest), card, startFaceUp: move.from === 'discard', endFaceUp: true, startScale: 1, shrink: false, tilt: 0, ms: PICK_MS });
        };
        find(12);
      } else if (move.kind === 'pick') {
        const from = move.from === 'deck' ? closedBox : openBox;
        if (!from || !seatBox) { end(); return handle; }
        // Closed deck: a card back only (no face is ever passed). Open deck: the public face shows while flying, then turns face-down at the seat.
        launch({ from, to: seatBox, ...(move.from === 'discard' && move.card ? { card: move.card } : {}), startFaceUp: move.from === 'discard', endFaceUp: false, startScale: 1, shrink: true, tilt: 0, ms: PICK_MS });
      } else if (move.seat === mySeat) {
        const src = prevRects.current.get(move.card.id) ?? (() => { const h = root.querySelector('[data-testid="hand"]'); return h ? around(rel(root, h), openBox?.w ?? 0, openBox?.h ?? 0) : null; })();
        if (!src || !openBox) { end(); return handle; }
        launch({ from: src, to: openBox, card: move.card, startFaceUp: true, endFaceUp: true, startScale: 1, shrink: false, tilt: tiltFor(move.card.id), ms: DISCARD_MS });
      } else {
        if (!openBox || !seatBox) { end(); return handle; }
        launch({ from: around(seatBox, openBox.w, openBox.h), to: openBox, card: move.card, startFaceUp: true, endFaceUp: true, startScale: 0.4, shrink: false, tilt: tiltFor(move.card.id), ms: DISCARD_MS });
      }
      return handle;
    }, reducedMotion, (skipped) => {
      if (skipped.kind === 'pick' && skipped.seat !== mySeat) bump(skipped.seat, -1);
    });
  }

  useLayoutEffect(() => {
    const root = rootRef.current;
    const prev = prevTable.current, sameDeal = prevDeal.current === dealKey;
    prevTable.current = table; prevDeal.current = dealKey;
    let moves: CardMove[] = [];
    if (root && enabled && prev && sameDeal && !document.hidden) moves = diffMoves(prev, table, mySeat);
    // Only set state when it really changes: this effect runs after EVERY render, and while animations are off (a phone held upright, where the table is
    // turned with CSS) a new {} each time re-rendered forever ("Maximum update depth exceeded", the error page).
    if (!sameDeal || !enabled) { queue.current!.settle(); unhideAll(); setFlight((f) => (f === null ? f : null)); setPending((p) => (Object.keys(p).length === 0 ? p : {})); }
    if (root && moves.length) {
      moves.forEach((m) => {
        if (m.kind === 'pick' && m.seat !== mySeat) bump(m.seat, 1);
        if (m.kind === 'pick' && m.seat === mySeat && m.cardId) hidden.current.cards.add(m.cardId); // my new card stays hidden until it lands
      });
      queue.current!.push(moves); // finishes whatever was flying, then starts these
      if (moves.some((m) => m.kind === 'discard')) hidden.current.openTop = true; // the open deck shows the thrown card only once it lands
      if (!queue.current!.busy) unhideAll(); // nothing is actually flying (for example a missing target): never leave anything hidden
      window.clearTimeout(safety.current);
      safety.current = window.setTimeout(() => { queue.current!.settle(); unhideAll(); }, 1200); // never leave a card hidden (flights last 400 ms at most)
    }
    if (root) {
      applyHidden(root);
      // Hand: cards slide apart to make room, or close the gap, when the set of cards changed (FLIP).
      const next = new Map<string, Box>();
      root.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => next.set(el.dataset['card']!, rel(root, el)));
      const same = next.size === prevRects.current.size && [...next.keys()].every((k) => prevRects.current.has(k));
      if (enabled && !reducedMotion() && !same && prevRects.current.size) {
        next.forEach((box, id) => {
          const was = prevRects.current.get(id), el = cardEl(root, id);
          if (!was || !el || hidden.current.cards.has(id)) return;
          const dx = was.x - box.x, dy = was.y - box.y;
          if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
          el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }], { duration: 260, easing: EASE_OUT, composite: 'add' });
        });
      }
      prevRects.current = next;
    }
  });
  useEffect(() => () => { window.clearTimeout(safety.current); queue.current?.settle(); }, []);

  const layer = flight ? <div aria-hidden data-testid="card-flights" className="pointer-events-none absolute inset-0 z-[45] overflow-hidden"><FlightView key={flight.key} spec={flight} /></div> : null;
  return { rootRef, layer, pending };
}
