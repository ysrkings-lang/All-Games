// Where opponents sit around the table: OUTSIDE the oval, beyond the brown rim. Pure numbers, so it can be tested without a browser.
// Coordinates are percentages of the table area (x: container width, y: container height), the same units the table uses (cqw / cqh).
// The player is always at the bottom (hand + panel); opponents go clockwise from the left, over the top, to the right:
//   1 opponent  -> top                         3 opponents -> left, top, right
//   5 opponents -> left, upper-left, top, upper-right, right     (2, 4 and 6 players)

export interface SeatPos { x: number; y: number }
export interface Box { left: number; top: number; right: number; bottom: number }

/** The felt oval (see TableWatermark): centre and half-width / half-height, in % of the table area. Wide as the side seats allow, tall as the top seat allows. */
export const OVAL = { cx: 50, cy: 49, rx: 35.5, ry: 25 } as const;
/** The oval that came before (width 64% of the screen). The centre cards grow in the same proportion as the oval, and never more than MAX_CENTER_SCALE. */
export const OLD_OVAL_WIDTH = 64;
export const MAX_CENTER_SCALE = 1.25;
export const CENTER_SCALE = Math.min(MAX_CENTER_SCALE, Math.round(((OVAL.rx * 2) / OLD_OVAL_WIDTH) * 1000) / 1000);
/** Size reserved for one compact seat card. */
export const SEAT_SIZE = { w: 13.5, h: 9 } as const;
/** The middle of the table: wild joker, closed deck, open deck. It must stay inside the felt. */
export const CENTER_BOX: Box = { left: 34, right: 66, top: 31, bottom: 62 };
/** The header (Lobby, Chat, logo, title) takes the top of the screen; no seat may reach into it. */
export const HEADER_BOTTOM = 14;

const SPOTS: Record<number, SeatPos[]> = {
  1: [{ x: 50, y: 19 }],
  2: [{ x: 27, y: 20 }, { x: 73, y: 20 }],
  3: [{ x: 7.5, y: 50 }, { x: 50, y: 19 }, { x: 92.5, y: 50 }],
  4: [{ x: 7.5, y: 50 }, { x: 29, y: 19.5 }, { x: 71, y: 19.5 }, { x: 92.5, y: 50 }],
  5: [{ x: 7.5, y: 51 }, { x: 17, y: 25 }, { x: 50, y: 19 }, { x: 83, y: 25 }, { x: 92.5, y: 51 }],
};

export function seatPositions(opponents: number): SeatPos[] {
  return (SPOTS[Math.min(Math.max(opponents, 0), 5)] ?? []).slice(0, opponents);
}

export function seatBox(p: SeatPos): Box {
  return { left: p.x - SEAT_SIZE.w / 2, right: p.x + SEAT_SIZE.w / 2, top: p.y - SEAT_SIZE.h / 2, bottom: p.y + SEAT_SIZE.h / 2 };
}
export function boxesOverlap(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}
/** True when a point is inside the felt oval (rim included). */
export function insideOval(x: number, y: number): boolean {
  return ((x - OVAL.cx) / OVAL.rx) ** 2 + ((y - OVAL.cy) / OVAL.ry) ** 2 < 1;
}
/** True when no part of the box touches the oval: every point of a fine grid over the box (edges included) is outside. */
export function boxOutsideOval(b: Box): boolean {
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 10; j++) {
    if (insideOval(b.left + ((b.right - b.left) * i) / 20, b.top + ((b.bottom - b.top) * j) / 10)) return false;
  }
  return true;
}
