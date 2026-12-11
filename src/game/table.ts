// Table state for one deal: you vs bots. Pure functions; the UI holds the state.
import { autoGroup, createDeck, dropPenalty, evaluateHand, isJoker, shuffle, type Card } from "./engine";
import { aiTurn, shouldDrop } from "./ai";
import type { Toss } from "./toss";

export interface Player {
  id: string; name: string; bot: boolean; hand: Card[]; drawn: boolean; dropped: boolean; score?: number; eliminated?: boolean; left?: boolean;
  /** The groups this player showed at the end of the deal (the declarer's own declaration, or what the others submitted). Hidden from other players until revealed. */
  shown?: Card[][];
  /** True once this player's hand is shown (the declarer, bots, and humans who submitted or ran out of time). */
  submitted?: boolean;
  /** This player declared a wrong hand: 80 points and out of the deal. */
  wrongShow?: boolean;
  /** While hands are being shown: this player's latest grouping, saved as they arrange. Private to the server; used if time runs out before they submit. */
  draft?: Card[][];
}
export interface Table {
  players: Player[]; deck: Card[]; discard: Card[]; wild: Card; wildRank: number;
  turn: number; phase: "draw" | "discard" | "show" | "over"; winner?: string; lastActionId: number; message?: string;
  /** How many times the closed deck ran out and was rebuilt from the open pile (the screens show a short notice each time). */
  reshuffles?: number; dropPoints?: [number, number];
  /** Seats in playing order, decided by the toss when the deal was made (absent on older saved matches: seat order). */
  order?: number[];
  /** The seat that played first in this deal (the next deal starts with the next player in `order`). */
  firstSeat?: number;
  /** The toss cards shown face-up before the deal. Public: nothing hidden in it. */
  toss?: Toss;
  /** The computer settings this match started with (admin: Rummy computers). Absent = the built-in defaults. */
  ai?: { level: "beginner" | "intermediate" | "advanced" | "mixed"; style: "conservative" | "balanced" | "aggressive" | "mixed"; thinkMin: number; thinkMax: number };
}

export function deal(names: string[]): Table {
  let deck = shuffle(createDeck());
  const players: Player[] = names.map((n, i) => ({ id: `p${i}`, name: n, bot: i > 0, hand: [], drawn: false, dropped: false }));
  for (let r = 0; r < 13; r++) for (const p of players) p.hand.push(deck.shift()!);
  let wild = deck.shift()!;
  while (wild.rank === 0) { deck.push(wild); wild = deck.shift()!; } // printed joker as wild => use next card
  const open = deck.shift()!;
  return { players, deck, discard: [open], wild, wildRank: wild.rank, turn: 0, phase: "draw", lastActionId: 0 };
}

const clone = (t: Table): Table => ({ ...t, players: t.players.map((p) => ({ ...p, hand: p.hand.slice() })), deck: t.deck.slice(), discard: t.discard.slice() });

function nextTurn(t: Table) {
  const alive = t.players.filter((p) => !p.dropped);
  if (alive.length === 1) return finish(t, alive[0]!.id);
  const order = t.order?.length ? t.order : t.players.map((_, k) => k);
  let pos = order.indexOf(t.turn);
  do { pos = (pos + 1) % order.length; } while (t.players[order[pos]!]!.dropped);
  const i = order[pos]!;
  t.turn = i; t.phase = "draw"; t.lastActionId++;
}

export function draw(t0: Table, playerId: string, from: "deck" | "discard"): Table {
  const t = clone(t0); const p = t.players[t.turn]!;
  if (p.id !== playerId || t.phase !== "draw") return t0; // duplicate / out-of-turn protection
  if (from === "discard") {
    const top = t.discard[t.discard.length - 1];
    if (!top || (isJoker(top, t.wildRank) && t.discard.length > 1 && false)) return t0;
    p.hand.push(t.discard.pop()!);
  } else {
    if (!t.deck.length) {
      if (t.discard.length < 2) return t0;   // cannot happen with 106 cards and at most 6 players; never hand out a missing card
      const top = t.discard.pop()!; t.deck = shuffle(t.discard); t.discard = [top]; t.reshuffles = (t.reshuffles ?? 0) + 1;
    }
    p.hand.push(t.deck.shift()!);
  }
  p.drawn = true; t.phase = "discard"; t.lastActionId++;
  return t;
}

export function discard(t0: Table, playerId: string, cardId: string): Table {
  const t = clone(t0); const p = t.players[t.turn]!;
  if (p.id !== playerId || t.phase !== "discard") return t0;
  const idx = p.hand.findIndex((c) => c.id === cardId);
  if (idx < 0) return t0;
  t.discard.push(p.hand.splice(idx, 1)[0]!);
  nextTurn(t);
  return t;
}

export function drop(t0: Table, playerId: string): Table {
  const t = clone(t0); const p = t.players.find((x) => x.id === playerId)!;
  if (t.phase === "over" || t.phase === "show" || p.dropped || t.players[t.turn]!.id !== playerId) return t0;
  p.dropped = true; p.score = t.dropPoints ? t.dropPoints[p.drawn ? 1 : 0] : dropPenalty(p.drawn);
  nextTurn(t);
  return t;
}

/** Player leaves mid-deal: counts as a full loss (80) and the game carries on without them. */
export function forfeit(t0: Table, playerId: string): Table {
  const t = clone(t0); const p = t.players.find((x) => x.id === playerId);
  if (!p || t.phase === "over" || p.dropped) return t0;
  if (t.phase === "show") {
    // Leaving while hands are being shown: counts as a loss (80); the deal ends when nobody is left to show.
    if (p.id === t.winner) return t0;
    p.dropped = true; p.left = true; p.score = 80; t.lastActionId++;
    if (!pendingShow(t)) t.phase = "over";
    return t;
  }
  p.dropped = true; p.left = true; p.score = 80;
  if (t.players[t.turn]!.id === playerId) nextTurn(t);
  else { const alive = t.players.filter((x) => !x.dropped); if (alive.length === 1) finish(t, alive[0]!.id); else t.lastActionId++; }
  return t;
}

/** Points for a wrong declaration (the declarer is out of the deal), and seconds the others get to arrange and show their cards. */
export const WRONG_SHOW_POINTS = 80;
export const SHOW_SECONDS = 30;

/**
 * Declare with a finish card; the groups must cover the 13 remaining cards.
 *  - Valid (at least 2 sequences, one of them pure, every group a sequence or a set): the declarer wins and the others get SHOW_SECONDS to show their cards.
 *  - Wrong: the declarer takes WRONG_SHOW_POINTS, is out of this deal, and the game continues for the others.
 * `ok` is false only when it is not the player's turn to declare.
 */
export function declare(t0: Table, playerId: string, finishCardId: string, groups: Card[][]): { table: Table; ok: boolean; reason?: string | undefined; wrong?: boolean | undefined } {
  const p = t0.players[t0.turn]!;
  if (p.id !== playerId || t0.phase !== "discard") return { table: t0, ok: false, reason: "Not your turn to declare." };
  const rest = groups.map((g) => g.filter((c) => c.id !== finishCardId)).filter((g) => g.length);
  const res = evaluateHand(rest, t0.wildRank);
  const t = clone(t0); const me = t.players[t.turn]!;
  if (!res.valid) {
    me.dropped = true; me.wrongShow = true; me.score = WRONG_SHOW_POINTS;
    t.message = `${me.name} declared a wrong hand: ${WRONG_SHOW_POINTS} points`;
    nextTurn(t);
    return { table: t, ok: true, wrong: true, reason: res.reason ?? "Invalid declaration." };
  }
  t.discard.push(me.hand.splice(me.hand.findIndex((c) => c.id === finishCardId), 1)[0]!);
  startShow(t, playerId, rest);
  return { table: t, ok: true };
}

const waitingToShow = (p: Player, winnerId: string | undefined) => p.id !== winnerId && !p.dropped && !p.eliminated && !p.submitted;
const pendingShow = (t: Table) => t.players.some((p) => waitingToShow(p, t.winner));
function autoShow(p: Player, wildRank: number) {
  // The latest grouping the player saved while arranging; an automatic grouping only if they never sent one.
  const saved = p.draft?.length && p.draft.flat().length === p.hand.length ? p.draft : undefined;
  const groups = saved ?? autoGroup(p.hand, wildRank);
  p.shown = groups; p.score = evaluateHand(groups, wildRank).points; p.submitted = true;
}

/** A valid declaration: computer seats show at once; people still in the deal get time to arrange and submit. */
function startShow(t: Table, winnerId: string, groups: Card[][]) {
  t.winner = winnerId; t.lastActionId++;
  for (const p of t.players) {
    if (p.id === winnerId) { p.shown = groups; p.score = 0; p.submitted = true; }
    else if (waitingToShow(p, winnerId) && p.bot) autoShow(p, t.wildRank);
  }
  t.phase = pendingShow(t) ? "show" : "over";
}

/** A player (not the declarer) submits how they grouped their 13 cards. The server scores it; the deal ends when everyone has shown. */
export function submitShow(t0: Table, playerId: string, groups: Card[][]): Table {
  if (t0.phase !== "show") return t0;
  const t = clone(t0); const p = t.players.find((x) => x.id === playerId);
  if (!p || !waitingToShow(p, t.winner)) return t0;
  p.shown = groups; p.score = evaluateHand(groups, t.wildRank).points; p.submitted = true; t.lastActionId++;
  if (!pendingShow(t)) t.phase = "over";
  return t;
}

/** Saves a player's latest grouping during the show phase (no score, no turn change, nothing visible to others). */
export function saveDraft(t0: Table, playerId: string, groups: Card[][]): Table {
  if (t0.phase !== "show") return t0;
  const t = clone(t0); const p = t.players.find((x) => x.id === playerId);
  if (!p || !waitingToShow(p, t.winner)) return t0;
  p.draft = groups;
  return t;
}

/** Time is up: whoever has not submitted shows an automatic grouping. */
export function finishShow(t0: Table): Table {
  if (t0.phase !== "show") return t0;
  const t = clone(t0);
  for (const p of t.players) if (waitingToShow(p, t.winner)) autoShow(p, t.wildRank);
  t.phase = "over"; t.lastActionId++;
  return t;
}

function finish(t: Table, winnerId: string) {
  t.phase = "over"; t.winner = winnerId; t.lastActionId++;
  for (const p of t.players) {
    if (p.id === winnerId) p.score = 0;
    else if (!p.dropped) p.score = evaluateHand(autoGroup(p.hand, t.wildRank), t.wildRank).points;
  }
}

/** Computer turn: delegates to the AI opponent engine (same rules, own cards only). */
export function botTurn(t0: Table): Table { return aiTurn(t0); }
/** Rule-based opening drop check for the default balanced profile. */
export function shouldBotDrop(hand: Card[], wild: number): boolean { return shouldDrop(hand, wild, { level: "intermediate", style: "balanced" }, false); }
/** Human-like thinking time for a computer seat, varied per turn (2.5–8 s). */
export function botThinkMs(t: Table): number {
  const lo = t.ai?.thinkMin ?? 2500, hi = Math.max(lo, t.ai?.thinkMax ?? 8000);
  return lo + ((t.lastActionId * 7919 + t.turn * 104729) % (hi - lo + 1));
}
