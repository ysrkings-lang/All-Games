import { describe, expect, it } from "vitest";
import { autoGroup, classifyGroup, createDeck, dropPenalty, evaluateHand, shuffle, type Card, type Suit } from "./engine";

const c = (s: Suit, r: number, d = 0): Card => ({ id: `${s}${r}-${d}`, rank: r, suit: s });
const PJ: Card = { id: "PJ-0", rank: 0, suit: "J" };
const W = 5; // wild rank

describe("deck", () => {
  it("has 106 unique cards (2 decks + 2 printed jokers)", () => {
    const d = createDeck();
    expect(d.length).toBe(106);
    expect(new Set(d.map((x) => x.id)).size).toBe(106);
    expect(d.filter((x) => x.rank === 0).length).toBe(2);
  });
  it("shuffle keeps all cards", () => {
    expect(shuffle(createDeck()).map((x) => x.id).sort()).toEqual(createDeck().map((x) => x.id).sort());
  });
});

describe("groups", () => {
  it("pure sequence", () => expect(classifyGroup([c("H", 3), c("H", 4), c("H", 6), c("H", 5)], W)).toBe("pure"));
  it("Q-K-A is pure", () => expect(classifyGroup([c("S", 12), c("S", 13), c("S", 1)], W)).toBe("pure"));
  it("K-A-2 is not a sequence", () => expect(classifyGroup([c("S", 13), c("S", 1), c("S", 2)], W)).toBe("invalid"));
  it("wild card in natural spot stays pure", () => expect(classifyGroup([c("D", 4), c("D", 5), c("D", 6)], W)).toBe("pure"));
  it("printed joker makes impure", () => expect(classifyGroup([c("C", 7), PJ, c("C", 9)], W)).toBe("impure"));
  it("wild joker fills gap", () => expect(classifyGroup([c("C", 7), c("H", 5), c("C", 9)], W)).toBe("impure"));
  it("set of distinct suits", () => expect(classifyGroup([c("S", 9), c("H", 9), c("D", 9)], W)).toBe("set"));
  it("set with duplicate suit invalid", () => expect(classifyGroup([c("S", 9), c("S", 9, 1), c("D", 9)], W)).toBe("invalid"));
  it("set over 4 cards invalid", () => expect(classifyGroup([c("S", 9), c("H", 9), c("D", 9), c("C", 9), PJ], W)).toBe("invalid"));
  it("two cards invalid", () => expect(classifyGroup([c("S", 9), c("S", 10)], W)).toBe("invalid"));
});

describe("declaration", () => {
  it("valid: pure + impure + sets = 0 points", () => {
    const r = evaluateHand([[c("H", 1), c("H", 2), c("H", 3)], [c("S", 7), PJ, c("S", 9), c("S", 10)], [c("D", 11), c("C", 11), c("S", 11)], [c("D", 13), c("C", 13), c("H", 13)]], W);
    expect(r.valid).toBe(true);
    expect(r.points).toBe(0);
  });
  it("rejects without pure sequence and counts all cards (capped 80)", () => {
    const r = evaluateHand([[c("S", 7), PJ, c("S", 9)], [c("D", 8), c("H", 6), c("D", 10)], [c("D", 11), c("C", 11), c("S", 11)], [c("D", 13), c("C", 13), c("H", 13), c("S", 13)]], W);
    expect(r.valid).toBe(false);
    expect(r.points).toBe(80);
  });
  it("only one sequence: count everything except the pure sequence", () => {
    const r = evaluateHand([[c("H", 1), c("H", 2), c("H", 3)], [c("D", 2), c("C", 2), c("S", 2)], [c("D", 3), c("C", 3), c("S", 3)], [c("D", 4), c("C", 4), c("S", 4), c("H", 4)]], W);
    expect(r.valid).toBe(false);
    expect(r.points).toBe(6 + 9 + 16);
  });
  it("pure + second sequence: count only invalid groups", () => {
    const r = evaluateHand([[c("H", 1), c("H", 2), c("H", 3)], [c("S", 7), PJ, c("S", 9)], [c("D", 11), c("C", 11), c("S", 11)], [c("D", 13), c("C", 2)], [c("H", 9), c("H", 12)]], W);
    expect(r.points).toBe(10 + 2 + 9 + 10);
  });
  it("needs exactly 13 cards", () => {
    expect(evaluateHand([[c("H", 1), c("H", 2), c("H", 3)], [c("S", 7), PJ, c("S", 9)]], W).valid).toBe(false);
  });
  it("drop penalties: first 20, middle 40", () => {
    expect(dropPenalty(false)).toBe(20);
    expect(dropPenalty(true)).toBe(40);
  });
});

describe("autoGroup", () => {
  it("finds a winning arrangement and keeps all 13 cards", () => {
    const hand = [c("H", 1), c("H", 2), c("H", 3), c("S", 7), PJ, c("S", 9), c("D", 11), c("C", 11), c("S", 11), c("D", 13), c("C", 13), c("H", 13), c("S", 13)];
    const g = autoGroup(shuffle(hand), W);
    expect(g.flat().length).toBe(13);
    expect(evaluateHand(g, W).valid).toBe(true);
  });
});
