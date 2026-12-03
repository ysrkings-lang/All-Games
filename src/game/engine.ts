// Pure 13-card Indian Rummy rules engine. No React, no DOM.
export type Suit = "S" | "H" | "D" | "C" | "J";
export interface Card { id: string; rank: number; suit: Suit } // rank 0 = printed joker, 1=A..13=K
export type GroupKind = "pure" | "impure" | "set" | "invalid";
/** Names shown on the result screen for each kind of group. */
export const GROUP_LABEL: Record<GroupKind, string> = { pure: "Pure sequence", impure: "Sequence", set: "Set", invalid: "Invalid" };

export const SUITS: Suit[] = ["S", "H", "C", "D"];
export const RANK_LABEL = ["★", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
export const SUIT_SYMBOL: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣", J: "🃏" };
export const MAX_POINTS = 80;
export const FIRST_DROP = 20;
export const MIDDLE_DROP = 40;

export function createDeck(): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < 2; d++) {
    for (const s of SUITS) for (let r = 1; r <= 13; r++) cards.push({ id: `${s}${r}-${d}`, rank: r, suit: s });
    cards.push({ id: `PJ-${d}`, rank: 0, suit: "J" });
  }
  return cards;
}

function randInt(max: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  let x: number;
  do { crypto.getRandomValues(buf); x = buf[0]!; } while (x >= limit);
  return x % max;
}

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

export const isJoker = (c: Card, wildRank: number) => c.rank === 0 || c.rank === wildRank;
export const cardPoints = (c: Card, wildRank: number) =>
  isJoker(c, wildRank) ? 0 : c.rank === 1 || c.rank >= 11 ? 10 : c.rank;

function fitsRun(ranks: number[], jokers: number): boolean {
  if (new Set(ranks).size !== ranks.length) return false;
  if (ranks.length === 0) return true;
  const total = ranks.length + jokers;
  const tryRanks = (rs: number[]) => {
    const s = rs.slice().sort((a, b) => a - b);
    const span = s[s.length - 1]! - s[0]! + 1;
    return span <= total && total <= 13 + (rs.includes(14) ? 1 : 0) && span - rs.length <= jokers;
  };
  return tryRanks(ranks) || (ranks.includes(1) && tryRanks(ranks.map((r) => (r === 1 ? 14 : r))));
}

export function isPureSequence(g: Card[]): boolean {
  if (g.length < 3 || g.some((c) => c.rank === 0)) return false;
  if (!g.every((c) => c.suit === g[0]!.suit)) return false;
  return fitsRun(g.map((c) => c.rank), 0);
}

export function isImpureSequence(g: Card[], wildRank: number): boolean {
  if (g.length < 3) return false;
  const nat = g.filter((c) => !isJoker(c, wildRank));
  if (nat.length && !nat.every((c) => c.suit === nat[0]!.suit)) return false;
  return fitsRun(nat.map((c) => c.rank), g.length - nat.length);
}

export function isSet(g: Card[], wildRank: number): boolean {
  if (g.length < 3 || g.length > 4) return false;
  const nat = g.filter((c) => !isJoker(c, wildRank));
  if (nat.length === 0) return false;
  if (!nat.every((c) => c.rank === nat[0]!.rank)) return false;
  return new Set(nat.map((c) => c.suit)).size === nat.length;
}

export function classifyGroup(g: Card[], wildRank: number): GroupKind {
  if (isPureSequence(g)) return "pure";
  if (isImpureSequence(g, wildRank)) return "impure";
  if (isSet(g, wildRank)) return "set";
  return "invalid";
}

export interface HandResult { valid: boolean; points: number; kinds: GroupKind[]; reason?: string | undefined }

export function evaluateHand(groups: Card[][], wildRank: number): HandResult {
  const kinds = groups.map((g) => classifyGroup(g, wildRank));
  const pure = kinds.filter((k) => k === "pure").length;
  const seqs = kinds.filter((k) => k === "pure" || k === "impure").length;
  const count = groups.reduce((n, g) => n + g.length, 0);
  const sum = (gs: Card[][]) => gs.flat().reduce((n, c) => n + cardPoints(c, wildRank), 0);
  let points: number;
  let reason: string | undefined;
  if (pure === 0) { points = sum(groups); reason = "A pure sequence is required."; }
  else if (seqs < 2) { points = sum(groups.filter((_, i) => kinds[i] !== "pure")); reason = "Two sequences are required."; }
  else { points = sum(groups.filter((_, i) => kinds[i] === "invalid")); if (points > 0 || kinds.includes("invalid")) reason = "Some groups are not valid sequences or sets."; }
  points = Math.min(points, MAX_POINTS);
  const valid = count === 13 && !reason && !kinds.includes("invalid");
  if (count !== 13 && !reason) reason = "Declaration needs exactly 13 cards.";
  return { valid, points: valid ? 0 : points, kinds, ...(valid ? {} : { reason }) };
}

/** The penalty this arrangement would cost right now (0 for a valid declaration, at most 80): the live number shown while arranging. */
export const handPoints = (groups: Card[][], wildRank: number): number => evaluateHand(groups, wildRank).points;

export const dropPenalty = (hasDrawn: boolean) => (hasDrawn ? MIDDLE_DROP : FIRST_DROP);

const sortKey = (c: Card) => SUITS.indexOf(c.suit as Suit) * 20 + (c.rank === 1 ? 1 : c.rank);

/** Sort by suit into one group per suit (jokers separate). */
export function sortBySuit(cards: Card[], wildRank: number): Card[][] {
  const jokers = cards.filter((c) => isJoker(c, wildRank));
  const rest = cards.filter((c) => !isJoker(c, wildRank));
  const groups = SUITS.map((s) => rest.filter((c) => c.suit === s).sort((a, b) => a.rank - b.rank)).filter((g) => g.length);
  if (jokers.length) groups.push(jokers);
  return groups;
}

/** Best-effort automatic melding: pure runs, sets, then jokers completing pairs. */
export function autoGroup(cards: Card[], wildRank: number): Card[][] {
  let pool = cards.slice();
  const take = (ids: string[]) => { pool = pool.filter((c) => !ids.includes(c.id)); };
  const groups: Card[][] = [];
  // 1. pure sequences (wild cards may act naturally here)
  for (const s of SUITS) {
    for (const aceHigh of [true, false]) {
      let found = true;
      while (found) {
        found = false;
        const suitCards = pool.filter((c) => c.suit === s);
        const byRank = new Map<number, Card>();
        for (const c of suitCards) { const r = aceHigh && c.rank === 1 ? 14 : c.rank; if (!byRank.has(r)) byRank.set(r, c); }
        const ranks = [...byRank.keys()].sort((a, b) => a - b);
        let best: number[] = [], cur: number[] = [];
        for (const r of ranks) { cur = cur.length && r === cur[cur.length - 1]! + 1 ? [...cur, r] : [r]; if (cur.length > best.length) best = cur; }
        if (best.length >= 3) { const g = best.map((r) => byRank.get(r)!); groups.push(g); take(g.map((c) => c.id)); found = true; }
      }
    }
  }
  // 2. sets
  for (let r = 1; r <= 13; r++) {
    if (r === wildRank) continue;
    const bySuit = new Map<Suit, Card>();
    for (const c of pool) if (c.rank === r && !bySuit.has(c.suit)) bySuit.set(c.suit, c);
    if (bySuit.size >= 3) { const g = [...bySuit.values()]; groups.push(g); take(g.map((c) => c.id)); }
  }
  // 3. jokers complete pairs
  let jokers = pool.filter((c) => isJoker(c, wildRank));
  take(jokers.map((c) => c.id));
  const tryPair = () => {
    for (const a of pool) for (const b of pool) {
      if (a.id >= b.id) continue;
      const seqPair = a.suit === b.suit && fitsRun([a.rank, b.rank], 1);
      const setPair = a.rank === b.rank && a.suit !== b.suit;
      if (seqPair || setPair) return [a, b];
    }
    return null;
  };
  while (jokers.length) {
    const pair = tryPair();
    if (!pair) break;
    const g = [...pair, jokers[0]!].sort((x, y) => sortKey(x) - sortKey(y));
    jokers = jokers.slice(1); groups.push(g); take(pair.map((c) => c.id));
  }
  // leftover jokers extend a non-pure meld, or a second pure run, else stand alone
  for (const j of jokers) {
    const target = groups.find((g, i) => classifyGroup(g, wildRank) !== "pure" && !(isSet(g, wildRank) && g.length >= 4) && i >= 0)
      ?? groups.filter((g) => classifyGroup(g, wildRank) === "pure")[1];
    if (target) target.push(j); else groups.push([j]);
  }
  // 4. loose cards by suit
  for (const s of SUITS) { const g = pool.filter((c) => c.suit === s).sort((a, b) => a.rank - b.rank); if (g.length) groups.push(g); }
  return groups.filter((g) => g.length);
}
