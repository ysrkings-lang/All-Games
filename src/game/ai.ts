// AI opponent engine: decides using ONLY its own hand, the wild rank and the visible open-deck card.
import { autoGroup, cardPoints, evaluateHand, isJoker, isPureSequence, type Card, type GroupKind } from './engine';
import { declare, discard, draw, drop, type Table } from './table';

export type AiLevel = 'beginner' | 'intermediate' | 'advanced';
export type AiStyle = 'conservative' | 'balanced' | 'aggressive';
export interface AiProfile { level: AiLevel; style: AiStyle }
const LEVELS: AiLevel[] = ['beginner', 'intermediate', 'advanced'];
const STYLES: AiStyle[] = ['balanced', 'conservative', 'aggressive'];
/** Stable profile per seat, so each AI keeps one strategy for the whole match. */
export const profileForSeat = (seat: number, ai?: { level: AiLevel | 'mixed'; style: AiStyle | 'mixed' }): AiProfile => {
  const mixed: AiProfile = { level: LEVELS[seat % 3]!, style: STYLES[Math.floor(seat / 2) % 3]! };
  return { level: ai && ai.level !== 'mixed' ? ai.level : mixed.level, style: ai && ai.style !== 'mixed' ? ai.style : mixed.style };
};
export const aiLabel = (p: AiProfile) => `AI · ${p.level[0]!.toUpperCase()}${p.level.slice(1)}`;

export interface HandAnalysis { groups: Card[][]; kinds: GroupKind[]; pure: number; sequences: number; sets: number; jokers: number; loose: Card[]; deadwood: number; nearPure: number }
export function analyzeHand(hand: Card[], wild: number): HandAnalysis {
  const groups = autoGroup(hand, wild);
  const kinds = groups.map((g) => (g.length < 3 ? 'invalid' : evaluateHand([g], wild).kinds[0]!));
  const loose = groups.filter((_, i) => kinds[i] === 'invalid').flat();
  const pure = kinds.filter((k) => k === 'pure').length;
  const nat = loose.filter((c) => !isJoker(c, wild));
  let nearPure = 0;
  for (const a of nat) for (const b of nat) if (a.id < b.id && a.suit === b.suit && Math.abs(a.rank - b.rank) <= 2 && a.rank !== b.rank) nearPure++;
  return { groups, kinds, pure, sequences: kinds.filter((k) => k === 'pure' || k === 'impure').length, sets: kinds.filter((k) => k === 'set').length,
    jokers: hand.filter((c) => isJoker(c, wild)).length, loose, deadwood: Math.min(80, nat.reduce((n, c) => n + cardPoints(c, wild), 0)), nearPure };
}
/** How useful a loose card is: neighbours in suit and same-rank partners. */
function connectivity(c: Card, hand: Card[], wild: number) {
  return hand.filter((o) => o.id !== c.id && !isJoker(o, wild) && ((o.suit === c.suit && Math.abs(o.rank - c.rank) <= 2 && o.rank !== c.rank) || (o.rank === c.rank && o.suit !== c.suit))).length;
}
export function chooseDraw(hand: Card[], top: Card | undefined, wild: number, p: AiProfile): 'deck' | 'discard' {
  if (!top) return 'deck';
  if (isJoker(top, wild)) return 'discard';
  const before = analyzeHand(hand, wild), after = analyzeHand([...hand, top], wild);
  if (after.loose.length <= before.loose.length || after.pure > before.pure || after.sequences + after.sets > before.sequences + before.sets) return 'discard';
  if (p.level === 'advanced' && after.deadwood + cardPoints(top, wild) < before.deadwood - 5) return 'discard';
  return 'deck';
}
export function chooseDiscard(hand: Card[], wild: number, p: AiProfile): Card {
  const a = analyzeHand(hand, wild);
  const pool = a.loose.filter((c) => !isJoker(c, wild));
  const options = pool.length ? pool : hand.filter((c) => !isJoker(c, wild));
  const list = options.length ? options : hand;
  const score = (c: Card) => cardPoints(c, wild) - (p.level === 'beginner' ? 0 : connectivity(c, hand, wild) * (p.level === 'advanced' ? 6 : 3));
  return list.slice().sort((x, y) => score(y) - score(x) || x.id.localeCompare(y.id))[0]!;
}
/** Returns the card to finish with when a valid declaration exists. */
export function findDeclaration(hand: Card[], wild: number): { finish: Card; groups: Card[][] } | null {
  for (const c of hand) {
    const rest = hand.filter((x) => x.id !== c.id);
    const groups = autoGroup(rest, wild);
    if (evaluateHand(groups, wild).valid) return { finish: c, groups };
  }
  return null;
}
const DROP_LIMIT: Record<AiStyle, number> = { conservative: 45, balanced: 55, aggressive: 70 };
/** Drop decisions follow card strength and the drop rules, never randomness. */
export function shouldDrop(hand: Card[], wild: number, p: AiProfile, hasDrawn: boolean): boolean {
  if (hand.length !== 13) return false;
  const a = analyzeHand(hand, wild);
  if (a.pure > 0 || a.jokers >= 2) return false;
  if (!hasDrawn) return a.jokers === 0 && a.nearPure <= (p.level === 'beginner' ? 1 : 2) && a.deadwood >= DROP_LIMIT[p.style];
  // Middle drop: only careful players, when still far from a pure sequence.
  return p.style === 'conservative' && p.level !== 'beginner' && a.nearPure === 0 && a.jokers === 0 && a.deadwood >= 70;
}
export function aiTurn(t0: Table, p: AiProfile = profileForSeat(t0.turn, t0.ai)): Table {
  const me0 = t0.players[t0.turn];
  if (!me0?.bot || t0.phase === 'over' || t0.phase === 'show') return t0;
  let t = t0;
  if (t.phase === 'draw') {
    if (shouldDrop(me0.hand, t.wildRank, p, me0.drawn)) return drop(t, me0.id);
    t = draw(t, me0.id, chooseDraw(me0.hand, t.discard.at(-1), t.wildRank, p));
  }
  const me = t.players[t.turn]!;
  const win = findDeclaration(me.hand, t.wildRank);
  if (win) { const r = declare(t, me.id, win.finish.id, win.groups); if (r.ok) return r.table; }
  return discard(t, me.id, chooseDiscard(me.hand, t.wildRank, p).id);
}
export const hasPure = (g: Card[]) => isPureSequence(g);
