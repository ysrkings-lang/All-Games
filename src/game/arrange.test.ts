import { describe, expect, it } from "vitest";
import { makeGroup, moveCard, moveGroup, syncGroups } from "./arrange";
import { botTurn, deal, discard, draw } from "./table";

describe("arrangement", () => {
  it("reorders within a group", () => expect(moveCard([["a", "b", "c"]], "a", 0, 3)).toEqual([["b", "c", "a"]]));
  it("moves between groups and removes empty ones", () => expect(moveCard([["a"], ["b"]], "a", 1, 0)).toEqual([["a", "b"]]));
  it("drops into a new group", () => expect(moveCard([["a", "b"]], "b", 1, 0)).toEqual([["a"], ["b"]]));
  it("groups selected cards", () => expect(makeGroup([["a", "b", "c"], ["d"]], ["a", "d"])).toEqual([["b", "c"], ["a", "d"]]));
  it("keeps positions stable after draw and discard", () => {
    expect(syncGroups([["a", "b"], ["c"]], ["a", "b", "c", "x"])).toEqual([["a", "b"], ["c"], ["x"]]);
    expect(syncGroups([["a", "b"], ["c"], ["x"]], ["a", "c", "x"])).toEqual([["a"], ["c"], ["x"]]);
  });
});

describe("table", () => {
  it("deals 13 cards each and opens a discard", () => {
    const t = deal(["You", "B1", "B2"]);
    expect(t.players.every((p) => p.hand.length === 13)).toBe(true);
    expect(t.discard.length).toBe(1);
    expect(t.deck.length).toBe(106 - 39 - 2);
  });
  it("blocks out-of-turn and duplicate actions", () => {
    const t = deal(["You", "B1"]);
    expect(draw(t, "p1", "deck")).toBe(t);
    const t2 = draw(t, "p0", "deck");
    expect(draw(t2, "p0", "deck")).toBe(t2);
    const t3 = discard(t2, "p0", t2.players[0]!.hand[0]!.id);
    expect(t3.turn).toBe(1);
    expect(t3.players[0]!.hand.length).toBe(13);
  });
  it("bots always end their turn with 13 cards", () => {
    let t = deal(["You", "B1", "B2"]);
    t = discard(draw(t, "p0", "deck"), "p0", t.players[0]!.hand[0]!.id);
    for (let i = 0; i < 2 && t.phase !== "over"; i++) t = botTurn(t);
    if (t.phase !== "over") expect(t.players.every((p) => p.hand.length === 13)).toBe(true);
  });
});

describe("moving a whole group with the arrows", () => {
  const g = [["a", "b"], ["c"], ["d", "e", "f"]];
  it("moves a group one place right or left", () => {
    expect(moveGroup(g, 0, 1)).toEqual([["c"], ["a", "b"], ["d", "e", "f"]]);
    expect(moveGroup(g, 2, -1)).toEqual([["a", "b"], ["d", "e", "f"], ["c"]]);
  });
  it("does nothing at the ends or for a group that is not there (same arrangement back)", () => {
    expect(moveGroup(g, 0, -1)).toBe(g);
    expect(moveGroup(g, 2, 1)).toBe(g);
    expect(moveGroup(g, 7, 1)).toBe(g);
    expect(moveGroup(g, -1, 1)).toBe(g);
  });
  it("keeps every card, never changes the groups themselves and does not touch the input", () => {
    const before = JSON.stringify(g);
    const out = moveGroup(g, 1, 1);
    expect(out.flat().sort()).toEqual(g.flat().sort());
    expect(out).toContainEqual(["a", "b"]); expect(out).toContainEqual(["c"]); expect(out).toContainEqual(["d", "e", "f"]);
    expect(JSON.stringify(g)).toBe(before);
  });
});
