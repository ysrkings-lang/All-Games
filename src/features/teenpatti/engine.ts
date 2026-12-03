export type Suit = "S" | "H" | "D" | "C";
export type Rank = "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "J" | "Q" | "K" | "A";

export interface Card {
  rank: Rank;
  suit: Suit;
}

export type GameModeId = "classic" | "joker" | "muflis" | "ak47" | "999" | "6patti" | "private";

export type HandCategory =
  | "Trail"
  | "Pure Sequence"
  | "Sequence"
  | "Color"
  | "Pair"
  | "High Card"
  | "999 Score";

export interface EvaluatedHand {
  category: HandCategory;
  label: string;
  /** Higher compareScore always wins in the active mode */
  compareScore: number;
  /** Standard Teen Patti score before mode inversion (for display/audit) */
  rawScore: number;
  bestCards: Card[];
  value999?: number;
}

export const SUITS: readonly Suit[] = ["S", "H", "D", "C"];
export const RANKS: readonly Rank[] = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

const RANK_VALUE: Record<Rank, number> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

const DIGIT_999: Record<Rank, number> = {
  A: 1,
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 0,
  J: 0,
  Q: 0,
  K: 0,
};

const MAX_STANDARD_SCORE = 7_000_000;

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

/** Cryptographically secure Fisher-Yates shuffle + SHA-256 verifiable seed hash */
export async function createShuffledDeck(): Promise<{ deck: Card[]; seedHash: string }> {
  const deck = createDeck();
  const randomWords = new Uint32Array(deck.length);
  crypto.getRandomValues(randomWords);

  for (let i = deck.length - 1; i > 0; i--) {
    const rand = randomWords[i] ?? 0;
    const j = rand % (i + 1);
    const tmp = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = tmp;
  }

  const payload = `${Date.now()}:${deck.map((c) => `${c.rank}${c.suit}`).join(",")}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const seedHash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return { deck, seedHash };
}

function sequenceRank(sortedDesc: [number, number, number]): number | null {
  const [a, b, c] = sortedDesc;
  // A-K-Q is highest sequence (14)
  if (a === 14 && b === 13 && c === 12) return 14;
  // A-2-3 is second highest sequence in Indian Teen Patti (13)
  if (a === 14 && b === 3 && c === 2) return 13;
  // Standard consecutive sequence: K-Q-J (12) down to 4-3-2 (3)
  if (a - 1 === b && b - 1 === c) return a - 1;
  return null;
}

function rankName(val: number): string {
  if (val === 14) return "A";
  if (val === 13) return "K";
  if (val === 12) return "Q";
  if (val === 11) return "J";
  return String(val);
}

/** Evaluates a strict 3-card standard Teen Patti hand */
export function evaluateStandardThreeCards(cards: readonly Card[]): EvaluatedHand {
  if (cards.length !== 3) {
    throw new Error("Standard Teen Patti hand requires exactly 3 cards");
  }
  const c0 = cards[0]!;
  const c1 = cards[1]!;
  const c2 = cards[2]!;
  const vals = [RANK_VALUE[c0.rank], RANK_VALUE[c1.rank], RANK_VALUE[c2.rank]].sort(
    (x, y) => y - x,
  ) as [number, number, number];
  const [v1, v2, v3] = vals;
  const isFlush = c0.suit === c1.suit && c1.suit === c2.suit;
  const seq = sequenceRank(vals);

  // 6: Trail / Three of a Kind
  if (v1 === v2 && v2 === v3) {
    const rawScore = 6_000_000 + v1 * 10000;
    return {
      category: "Trail",
      label: `Trail of ${rankName(v1)}s`,
      compareScore: rawScore,
      rawScore,
      bestCards: [...cards],
    };
  }

  // 5: Pure Sequence / Straight Flush
  if (isFlush && seq !== null) {
    const rawScore = 5_000_000 + seq * 10000;
    const seqLabel = seq === 14 ? "A-K-Q" : seq === 13 ? "A-2-3" : `${rankName(v1)}-${rankName(v2)}-${rankName(v3)}`;
    return {
      category: "Pure Sequence",
      label: `Pure Sequence (${seqLabel})`,
      compareScore: rawScore,
      rawScore,
      bestCards: [...cards],
    };
  }

  // 4: Sequence / Straight
  if (seq !== null) {
    const rawScore = 4_000_000 + seq * 10000;
    const seqLabel = seq === 14 ? "A-K-Q" : seq === 13 ? "A-2-3" : `${rankName(v1)}-${rankName(v2)}-${rankName(v3)}`;
    return {
      category: "Sequence",
      label: `Sequence (${seqLabel})`,
      compareScore: rawScore,
      rawScore,
      bestCards: [...cards],
    };
  }

  // 3: Color / Flush
  if (isFlush) {
    const rawScore = 3_000_000 + v1 * 256 + v2 * 16 + v3;
    return {
      category: "Color",
      label: `Color (${rankName(v1)} High)`,
      compareScore: rawScore,
      rawScore,
      bestCards: [...cards],
    };
  }

  // 2: Pair
  if (v1 === v2 || v2 === v3) {
    const pairVal = v1 === v2 ? v1 : v2;
    const kicker = v1 === v2 ? v3 : v1;
    const rawScore = 2_000_000 + pairVal * 256 + kicker;
    return {
      category: "Pair",
      label: `Pair of ${rankName(pairVal)}s`,
      compareScore: rawScore,
      rawScore,
      bestCards: [...cards],
    };
  }

  // 1: High Card
  const rawScore = 1_000_000 + v1 * 256 + v2 * 16 + v3;
  return {
    category: "High Card",
    label: `High Card (${rankName(v1)})`,
    compareScore: rawScore,
    rawScore,
    bestCards: [...cards],
  };
}

function evaluateWithWildRanks(cards: readonly Card[], wildRanks: readonly Rank[]): EvaluatedHand {
  const wildSet = new Set(wildRanks);
  const fixed = cards.filter((c) => !wildSet.has(c.rank));
  const wildCount = cards.length - fixed.length;

  if (wildCount === 0) {
    return evaluateStandardThreeCards(cards);
  }

  if (wildCount === 3) {
    const trailAces = evaluateStandardThreeCards([
      { rank: "A", suit: "S" },
      { rank: "A", suit: "H" },
      { rank: "A", suit: "D" },
    ]);
    return { ...trailAces, bestCards: [...cards] };
  }

  if (wildCount === 2) {
    const anchor = fixed[0]!;
    const trail = evaluateStandardThreeCards([
      anchor,
      { rank: anchor.rank, suit: anchor.suit === "S" ? "H" : "S" },
      { rank: anchor.rank, suit: anchor.suit === "D" ? "C" : "D" },
    ]);
    return { ...trail, bestCards: [...cards] };
  }

  // Exactly 1 wild card: test all 52 substitutions to find the optimal hand
  const allCards = createDeck();
  let best: EvaluatedHand | null = null;
  for (const sub of allCards) {
    const candidate = evaluateStandardThreeCards([fixed[0]!, fixed[1]!, sub]);
    if (!best || candidate.rawScore > best.rawScore) {
      best = candidate;
    }
  }
  return { ...best!, bestCards: [...cards] };
}

function evaluate999(cards: readonly Card[]): EvaluatedHand {
  const digits = cards.map((c) => DIGIT_999[c.rank]).sort((a, b) => b - a);
  const value = (digits[0] ?? 0) * 100 + (digits[1] ?? 0) * 10 + (digits[2] ?? 0);
  const distance = Math.abs(999 - value);
  const std = evaluateStandardThreeCards(cards);
  const compareScore = (1000 - distance) * 10_000_000 + std.rawScore;
  return {
    category: "999 Score",
    label: `999 Hand: ${String(value).padStart(3, "0")}`,
    compareScore,
    rawScore: value,
    bestCards: [...cards],
    value999: value,
  };
}

/** Evaluates any Teen Patti hand according to the active game mode and joker config */
export function evaluateHandForMode(
  cards: readonly Card[],
  modeId: GameModeId,
  jokerRank?: Rank | null,
): EvaluatedHand {
  if (modeId === "6patti" && cards.length >= 6) {
    let best: EvaluatedHand | null = null;
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        for (let k = j + 1; k < cards.length; k++) {
          const trio = [cards[i]!, cards[j]!, cards[k]!];
          const evaluated = evaluateStandardThreeCards(trio);
          if (!best || evaluated.compareScore > best.compareScore) {
            best = evaluated;
          }
        }
      }
    }
    return best!;
  }

  const three = cards.slice(0, 3);

  if (modeId === "muflis") {
    const std = evaluateStandardThreeCards(three);
    return {
      ...std,
      label: `${std.label} (Muflis)`,
      compareScore: MAX_STANDARD_SCORE - std.rawScore,
    };
  }

  if (modeId === "ak47") {
    return evaluateWithWildRanks(three, ["A", "K", "4", "7"]);
  }

  if (modeId === "joker" && jokerRank) {
    return evaluateWithWildRanks(three, [jokerRank]);
  }

  if (modeId === "999") {
    return evaluate999(three);
  }

  return evaluateStandardThreeCards(three);
}

/** Returns > 0 if handA beats handB, < 0 if handB beats handA, 0 on exact tie */
export function compareHands(
  cardsA: readonly Card[],
  cardsB: readonly Card[],
  modeId: GameModeId,
  jokerRank?: Rank | null,
): number {
  const a = evaluateHandForMode(cardsA, modeId, jokerRank);
  const b = evaluateHandForMode(cardsB, modeId, jokerRank);
  return a.compareScore - b.compareScore;
}

/**
 * Teen Patti Blind vs Seen bet calculator:
 * - `currentStake` is tracked as the base (Blind) stake.
 * - Blind player pays `currentStake` (call) or `currentStake * 2` (raise).
 * - Seen player pays `currentStake * 2` (chaal) or `currentStake * 4` (raise), capped by chaalLimit.
 */
export function calculateRequiredBet(params: {
  currentStake: number;
  isSeen: boolean;
  isRaise: boolean;
  chaalLimit: number;
}): { betAmount: number; nextBaseStake: number } {
  const { currentStake, isSeen, isRaise, chaalLimit } = params;
  const baseMultiplier = isRaise ? 2 : 1;
  const nextBaseStake = Math.min(currentStake * baseMultiplier, Math.floor(chaalLimit / 2));
  const rawBet = isSeen ? nextBaseStake * 2 : nextBaseStake;
  const betAmount = Math.min(rawBet, chaalLimit);
  return { betAmount, nextBaseStake };
}