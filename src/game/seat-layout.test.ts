import { describe, expect, it } from 'vitest';
import { CENTER_BOX, CENTER_SCALE, HEADER_BOTTOM, MAX_CENTER_SCALE, OLD_OVAL_WIDTH, OVAL, boxOutsideOval, boxesOverlap, insideOval, seatBox, seatPositions } from './seat-layout';

describe('seats sit outside the oval', () => {
  it('places 1, 3 and 5 opponents: top; left-top-right; left, upper-left, top, upper-right, right', () => {
    expect(seatPositions(1)).toEqual([{ x: 50, y: 19 }]);
    expect(seatPositions(3).map((p) => p.x)).toEqual([7.5, 50, 92.5]);
    const five = seatPositions(5);
    expect(five).toHaveLength(5);
    expect(five.map((p) => p.x)).toEqual([...five.map((p) => p.x)].sort((a, b) => a - b)); // left to right
    expect(five[2]!.x).toBe(50);
    expect(five[2]!.y).toBeLessThan(five[0]!.y); // the top seat is higher than the side seats
  });
  it('every seat is entirely outside the oval (rim included), clear of the header, the centre and every other seat', () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const boxes = seatPositions(n).map(seatBox);
      expect(boxes).toHaveLength(n);
      boxes.forEach((b, i) => {
        expect(boxOutsideOval(b), `${n} opponents: seat ${i} touches the oval`).toBe(true);
        expect(boxesOverlap(b, CENTER_BOX), `${n} opponents: seat ${i} on the centre`).toBe(false);
        for (let j = i + 1; j < boxes.length; j++) expect(boxesOverlap(b, boxes[j]!), `${n} opponents: seat ${i} on seat ${j}`).toBe(false);
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(100);
        expect(b.top).toBeGreaterThanOrEqual(HEADER_BOTTOM);
      });
    }
  });
  it('the centre (wild joker and decks) stays inside the felt', () => {
    for (const [x, y] of [[CENTER_BOX.left, CENTER_BOX.top], [CENTER_BOX.right, CENTER_BOX.top], [CENTER_BOX.left, CENTER_BOX.bottom], [CENTER_BOX.right, CENTER_BOX.bottom]] as const) {
      expect(insideOval(x as number, y as number), `centre corner ${x},${y} is outside the felt`).toBe(true);
    }
    expect(OVAL.cx).toBe(50);
  });
  it('the oval is wider than before, and the centre cards grow with it but never more than 1.25 times', () => {
    expect(OVAL.rx * 2).toBeGreaterThan(OLD_OVAL_WIDTH);
    expect(CENTER_SCALE).toBeGreaterThan(1);
    expect(CENTER_SCALE).toBeLessThanOrEqual(MAX_CENTER_SCALE);
    expect(CENTER_SCALE).toBeCloseTo((OVAL.rx * 2) / OLD_OVAL_WIDTH, 2); // in proportion to the table
    expect(OVAL.cx - OVAL.rx).toBeGreaterThanOrEqual(13); // room left for a side seat (13.5% wide) outside the rim
  });
});
