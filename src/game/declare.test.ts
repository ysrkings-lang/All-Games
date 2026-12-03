import { describe, expect, it } from 'vitest';
import type { Card } from './engine';
import { WRONG_SHOW_POINTS, SHOW_SECONDS, declare, finishShow, submitShow, type Player, type Table } from './table';
import { applyAction, advanceTimedTurn } from './actions';
import { playerView, matchOver, type Match } from './match';

// Cards are written "<rank><suit>": 1S = ace of spades, 11H = jack of hearts. The wild rank in these tests is 9, so every 9 is a joker.
const WILD = 9;
let uid = 0;
const c = (rank: number, suit: Card['suit'], owner: string): Card => ({ id: `${owner}-${rank}${suit}-${uid++}`, rank, suit });
const cards = (owner: string, spec: Array<[number, Card['suit']]>) => spec.map(([r, s]) => c(r, s, owner));

// A valid 13-card hand + finish card: pure sequence 1-2-3 S, pure sequence 4-5-6 H, set of four 7s, sequence 10-J + a joker (9D) in clubs.
const VALID: Array<[number, Card['suit']]> = [[1,'S'],[2,'S'],[3,'S'],[4,'H'],[5,'H'],[6,'H'],[7,'D'],[7,'C'],[7,'S'],[7,'H'],[10,'C'],[11,'C'],[9,'D']];
const FINISH: [number, Card['suit']] = [13, 'D'];

function player(id: string, name: string, bot: boolean, hand: Card[]): Player { return { id, name, bot, hand, drawn: true, dropped: false }; }
function tableWith(opts: { bots?: boolean[]; hand0?: Array<[number, Card['suit']]> } = {}): Table {
  const bots = opts.bots ?? [false, false, true];
  const hand0 = cards('p0', [...(opts.hand0 ?? VALID), FINISH]);
  const rest = (id: string) => cards(id, [[2,'D'],[3,'D'],[4,'D'],[5,'D'],[6,'D'],[8,'S'],[8,'H'],[8,'C'],[12,'S'],[12,'H'],[13,'C'],[13,'H'],[10,'S']]);
  const players = [player('p0', 'Asha', bots[0]!, hand0), player('p1', 'Ravi', bots[1]!, rest('p1')), player('p2', 'Meena', bots[2]!, rest('p2'))];
  return { players, deck: cards('deck', [[1,'D'],[1,'C']]), discard: cards('open', [[12,'D']]), wild: c(WILD, 'D', 'wild'), wildRank: WILD, turn: 0, phase: 'discard', lastActionId: 5 };
}
const groupsOf = (t: Table, spec: number[]): Card[][] => { const hand = t.players[0]!.hand.filter((x) => !(x.rank === 13 && x.suit === 'D')); let i = 0; return spec.map((n) => hand.slice(i, (i += n))); };
const finishId = (t: Table) => t.players[0]!.hand.find((x) => x.rank === 13 && x.suit === 'D')!.id;
const VALID_SHAPE = [3, 3, 4, 3]; // matches the order of VALID above

describe('declare: a valid hand wins and the others get time to show', () => {
  it('needs 2 sequences with one pure, and every group valid; the declarer scores 0 and the finish card goes to the open pile', () => {
    const t = tableWith();
    const r = declare(t, 'p0', finishId(t), groupsOf(t, VALID_SHAPE));
    expect(r.ok).toBe(true);
    expect(r.wrong).toBeUndefined();
    const next = r.table;
    expect(next.phase).toBe('show'); // Ravi is a person and must still show
    expect(next.winner).toBe('p0');
    expect(next.players[0]!.score).toBe(0);
    expect(next.players[0]!.shown).toHaveLength(4);
    expect(next.discard.at(-1)!.id).toBe(finishId(t));
    expect(next.players[2]!.submitted).toBe(true); // the computer seat shows at once
    expect(next.players[1]!.submitted).toBeFalsy();
  });
  it('counts a joker (a wild-rank card) as a substitute inside a sequence', () => {
    const t = tableWith();
    expect(declare(t, 'p0', finishId(t), groupsOf(t, VALID_SHAPE)).wrong).toBeUndefined();
  });
  it('ends the deal at once when nobody is left who has to show', () => {
    const t = tableWith({ bots: [false, true, true] });
    const next = declare(t, 'p0', finishId(t), groupsOf(t, VALID_SHAPE)).table;
    expect(next.phase).toBe('over');
    expect(next.players[1]!.shown?.length).toBeGreaterThan(0);
    expect(next.players[1]!.score).toBeGreaterThan(0); // an unarranged hand costs points
  });
  it('is refused (not applied) when it is not your turn', () => {
    const t = tableWith();
    const r = declare(t, 'p1', finishId(t), groupsOf(t, VALID_SHAPE));
    expect(r.ok).toBe(false);
    expect(r.table).toBe(t);
  });
});

describe('declare: a wrong hand costs 80 points and the game goes on', () => {
  it('no pure sequence (the only runs use a joker): wrong show', () => {
    // 1-2-3 spades with a joker standing in for the 3: no pure sequence anywhere.
    const hand: Array<[number, Card['suit']]> = [[1,'S'],[2,'S'],[9,'D'],[4,'H'],[5,'H'],[9,'C'],[7,'D'],[7,'C'],[7,'S'],[7,'H'],[10,'C'],[11,'C'],[13,'S']];
    const t = tableWith({ hand0: hand });
    const r = declare(t, 'p0', finishId(t), groupsOf(t, [3, 3, 4, 3]));
    expect(r.ok).toBe(true);
    expect(r.wrong).toBe(true);
    expect(r.reason).toMatch(/pure sequence/i);
    const p0 = r.table.players[0]!;
    expect(p0.dropped).toBe(true);
    expect(p0.wrongShow).toBe(true);
    expect(p0.score).toBe(WRONG_SHOW_POINTS);
    expect(WRONG_SHOW_POINTS).toBe(80);
    expect(r.table.turn).toBe(1); // play moves on to the next player
    expect(r.table.phase).toBe('draw');
    expect(r.table.winner).toBeUndefined();
  });
  it('one sequence only, or a group that is neither run nor set: wrong show', () => {
    const oneSeq: Array<[number, Card['suit']]> = [[1,'S'],[2,'S'],[3,'S'],[4,'H'],[6,'H'],[8,'D'],[7,'D'],[7,'C'],[7,'S'],[7,'H'],[10,'C'],[12,'C'],[13,'H']];
    const t = tableWith({ hand0: oneSeq });
    const r = declare(t, 'p0', finishId(t), groupsOf(t, [3, 3, 4, 3]));
    expect(r.wrong).toBe(true);
    expect(r.table.players[0]!.score).toBe(80);
  });
  it('when the wrong declarer leaves one player in the deal, that player wins and the deal is over', () => {
    const t = tableWith();
    t.players[2]!.dropped = true; t.players[2]!.score = 20;
    const hand: Array<[number, Card['suit']]> = [[1,'S'],[2,'S'],[9,'D'],[4,'H'],[5,'H'],[9,'C'],[7,'D'],[7,'C'],[7,'S'],[7,'H'],[10,'C'],[11,'C'],[13,'S']];
    const wrong = tableWith({ hand0: hand });
    wrong.players[2]!.dropped = true; wrong.players[2]!.score = 20;
    const r = declare(wrong, 'p0', finishId(wrong), groupsOf(wrong, [3, 3, 4, 3]));
    expect(r.table.phase).toBe('over');
    expect(r.table.winner).toBe('p1');
  });
});

describe('the show phase', () => {
  const started = () => { const t = tableWith(); return declare(t, 'p0', finishId(t), groupsOf(t, VALID_SHAPE)).table; };
  it('scores what a person submits; the deal ends when every person has shown', () => {
    const t = started();
    const ravi = t.players[1]!.hand;
    const bad = submitShow(t, 'p1', [ravi.slice(0, 5), ravi.slice(5, 10), ravi.slice(10)]);
    expect(bad.players[1]!.submitted).toBe(true);
    expect(bad.players[1]!.score).toBeGreaterThan(0);
    expect(bad.players[1]!.score).toBeLessThanOrEqual(80);
    expect(bad.phase).toBe('over');
  });
  it('ignores a second submit, a submit by the declarer, and a submit outside the show phase', () => {
    const t = started();
    const once = submitShow(t, 'p1', [t.players[1]!.hand]);
    expect(submitShow(once, 'p1', [[]])).toBe(once);
    expect(submitShow(t, 'p0', [t.players[0]!.hand])).toBe(t);
    expect(submitShow(tableWith(), 'p1', [[]]).phase).toBe('discard');
  });
  it('time up: whoever has not shown gets an automatic grouping and the deal ends', () => {
    const t = finishShow(started());
    expect(t.phase).toBe('over');
    expect(t.players[1]!.submitted).toBe(true);
    expect(t.players.every((p) => p.shown?.length)).toBe(true);
  });
  it('a dropped player does not have to show and keeps the drop points', () => {
    const t = tableWith();
    t.players[1]!.dropped = true; t.players[1]!.score = 20;
    const next = declare(t, 'p0', finishId(t), groupsOf(t, VALID_SHAPE)).table;
    expect(next.phase).toBe('over');
    expect(next.players[1]!.score).toBe(20);
    expect(next.players[1]!.shown).toBeUndefined();
  });
});

describe('server actions', () => {
  const match = (t: Table): Match => ({ table: t, deals: 1, round: 1, totals: { p0: 0, p1: 0, p2: 0 }, settled: false, deadline: Date.now() + 30_000, turnSeconds: 30, resultSeconds: 10, startedAt: Date.now(), wins: {}, penalties: {} });
  const ids = (gs: Card[][]) => gs.map((g) => g.map((x) => x.id));
  it('a wrong declaration is not an error: it costs 80 and play continues', () => {
    const hand: Array<[number, Card['suit']]> = [[1,'S'],[2,'S'],[9,'D'],[4,'H'],[5,'H'],[9,'C'],[7,'D'],[7,'C'],[7,'S'],[7,'H'],[10,'C'],[11,'C'],[13,'S']];
    const t = tableWith({ hand0: hand });
    const next = applyAction(match(t), 0, { type: 'declare', cardId: finishId(t), groups: ids(groupsOf(t, [3, 3, 4, 3])) });
    expect(next.table.players[0]!.score).toBe(80);
    expect(next.table.phase).toBe('draw');
    expect(next.table.turn).toBe(1);
  });
  it('a valid declaration opens a 30 second show; the other player submits; the deal is settled', () => {
    const t = tableWith();
    const declared = applyAction(match(t), 0, { type: 'declare', cardId: finishId(t), groups: ids(groupsOf(t, VALID_SHAPE)) });
    expect(declared.table.phase).toBe('show');
    expect(declared.deadline - Date.now()).toBeGreaterThan((SHOW_SECONDS - 2) * 1000);
    expect(declared.deadline - Date.now()).toBeLessThanOrEqual(SHOW_SECONDS * 1000);
    expect(() => applyAction(declared, 0, { type: 'show', groups: [] })).toThrow(); // the declarer cannot "show" again
    expect(() => applyAction(declared, 1, { type: 'draw' })).toThrow(); // no moves during the show
    expect(() => applyAction(declared, 1, { type: 'show', groups: [[declared.table.players[1]!.hand[0]!.id]] })).toThrow(/all your cards/);
    const done = applyAction(declared, 1, { type: 'show', groups: ids([declared.table.players[1]!.hand]) });
    expect(done.table.phase).toBe('over');
    expect(done.settled).toBe(true);
    expect(done.wins?.['p0']).toBe(1);
    expect(matchOver(done)).toBe(true); // points game: one deal
  });
  it('after 30 seconds the server finishes the show by itself', () => {
    const t = tableWith();
    const d = applyAction(match(t), 0, { type: 'declare', cardId: finishId(t), groups: ids(groupsOf(t, VALID_SHAPE)) });
    expect(advanceTimedTurn(d, d.deadline - 1000)).toBe(d); // still waiting
    const late = advanceTimedTurn(d, d.deadline + 1);
    expect(late.table.phase).toBe('over');
    expect(late.settled).toBe(true);
    expect(late.table.players[1]!.submitted).toBe(true);
  });
});

describe('no card leaks to other players (what the server sends)', () => {
  const seen = (m: Match, seat: number) => JSON.stringify(playerView(m, seat));
  const base = (t: Table): Match => ({ table: t, deals: 1, round: 1, totals: {}, settled: false, deadline: Date.now() + 30_000, wins: {}, penalties: {} });
  it('before any declaration: nobody else\'s card ids, nobody\'s shown hand, and no deck', () => {
    const t = tableWith();
    const view = seen(base(t), 1);
    for (const x of t.players[0]!.hand) expect(view, `p0 card ${x.id} leaked`).not.toContain(x.id);
    for (const x of t.deck) expect(view).not.toContain(x.id);
    const parsed = JSON.parse(view) as { table: { deck: unknown[]; players: Array<{ shown?: unknown; hand: Array<{ rank: number }> }> } };
    expect(parsed.table.deck).toEqual([]);
    expect(parsed.table.players.every((p) => p.shown === undefined)).toBe(true);
    expect(parsed.table.players[0]!.hand.every((x) => x.rank === 0)).toBe(true);
    // my own cards are of course visible to me
    for (const x of t.players[1]!.hand) expect(view).toContain(x.id);
  });
  it('during the show: the declarer\'s groups are public, the others\' cards and groups are still hidden', () => {
    const t0 = tableWith();
    const t = declare(t0, 'p0', finishId(t0), groupsOf(t0, VALID_SHAPE)).table;
    const view = seen(base(t), 1);
    for (const x of t.players[0]!.shown!.flat()) expect(view).toContain(x.id); // everyone may see the declared hand
    for (const x of t.players[2]!.hand) expect(view, `bot card ${x.id} leaked during the show`).not.toContain(x.id);
    for (const x of t.players[2]!.shown!.flat()) expect(view).not.toContain(x.id);
    // another submitted hand and its points stay hidden from the other people too
    const afterRavi = submitShow({ ...t, players: t.players.map((p, i) => (i === 2 ? { ...p, submitted: false, bot: false } : p)) }, 'p1', [t.players[1]!.hand]);
    expect(afterRavi.phase).toBe('show');
    const seenBy2 = seen(base(afterRavi), 2);
    for (const x of afterRavi.players[1]!.hand) expect(seenBy2).not.toContain(x.id);
  });
  it('after the deal is over: every shown hand is public, a dropped player\'s cards still are not', () => {
    const t0 = tableWith();
    t0.players[1]!.dropped = true; t0.players[1]!.score = 20;
    const t = declare(t0, 'p0', finishId(t0), groupsOf(t0, VALID_SHAPE)).table;
    expect(t.phase).toBe('over');
    const view = seen(base(t), 1);
    for (const x of t.players[2]!.shown!.flat()) expect(view).toContain(x.id);
    for (const x of t.players[1]!.hand) expect(view).toContain(x.id); // Ravi is looking at his own cards
    const viewOfBot = seen(base(t), 2);
    for (const x of t.players[1]!.hand) expect(viewOfBot, 'a dropped player\'s cards must stay hidden').not.toContain(x.id);
  });
  it('a wrong declarer\'s cards are never revealed', () => {
    const hand: Array<[number, Card['suit']]> = [[1,'S'],[2,'S'],[9,'D'],[4,'H'],[5,'H'],[9,'C'],[7,'D'],[7,'C'],[7,'S'],[7,'H'],[10,'C'],[11,'C'],[13,'S']];
    const t0 = tableWith({ hand0: hand });
    const t = declare(t0, 'p0', finishId(t0), groupsOf(t0, [3, 3, 4, 3])).table;
    const view = seen(base(t), 1);
    for (const x of t.players[0]!.hand) expect(view).not.toContain(x.id);
  });
});

describe('my latest grouping is saved while I arrange (draft)', () => {
  const match = (t: Table): Match => ({ table: t, deals: 1, round: 1, totals: { p0: 0, p1: 0, p2: 0 }, settled: false, deadline: Date.now() + 30_000, turnSeconds: 30, resultSeconds: 10, startedAt: Date.now(), wins: {}, penalties: {} });
  const ids = (gs: Card[][]) => gs.map((g) => g.map((x) => x.id));
  const declaredMatch = () => { const t = tableWith(); return applyAction(match(t), 0, { type: 'declare', cardId: finishId(t), groups: ids(groupsOf(t, VALID_SHAPE)) }); };

  it('"arrange" keeps the draft and changes nothing else: same phase, same deadline, same action counter, no score', () => {
    const m = declaredMatch();
    const hand = m.table.players[1]!.hand;
    const saved = applyAction(m, 1, { type: 'arrange', groups: [hand.slice(0, 6).map((x) => x.id), hand.slice(6).map((x) => x.id)] });
    expect(saved.table.phase).toBe('show');
    expect(saved.deadline).toBe(m.deadline);
    expect(saved.table.lastActionId).toBe(m.table.lastActionId);
    expect(saved.table.players[1]!.submitted).toBeFalsy();
    expect(saved.table.players[1]!.draft).toHaveLength(2);
  });
  it('time up: the server uses the latest saved grouping, not an automatic one', () => {
    const m = declaredMatch();
    const hand = m.table.players[1]!.hand;
    const mine = [hand.slice(0, 5), hand.slice(5, 9), hand.slice(9)];
    const saved = applyAction(m, 1, { type: 'arrange', groups: ids(mine) });
    const late = advanceTimedTurn(saved, saved.deadline + 1);
    expect(late.table.phase).toBe('over');
    expect(late.table.players[1]!.shown!.map((g) => g.map((x) => x.id))).toEqual(ids(mine)); // exactly my last arrangement
  });
  it('time up without any saved grouping: the automatic grouping is used', () => {
    const late = advanceTimedTurn(declaredMatch(), declaredMatch().deadline + 1);
    expect(late.table.players[1]!.shown!.flat()).toHaveLength(13);
  });
  it('rejects a draft that is not exactly my cards, a draft outside the show, and a draft by the declarer or after submitting', () => {
    const m = declaredMatch();
    const hand = m.table.players[1]!.hand;
    expect(() => applyAction(m, 1, { type: 'arrange', groups: [hand.slice(0, 5).map((x) => x.id)] })).toThrow(/all your cards/);
    expect(() => applyAction(m, 0, { type: 'arrange', groups: [] })).toThrow();
    expect(() => applyAction(match(tableWith()), 1, { type: 'arrange', groups: ids([hand]) })).toThrow(/Nobody has declared/);
    const done = applyAction(m, 1, { type: 'show', groups: ids([hand]) });
    expect(done.table.phase).toBe('over');
  });
  it('a saved draft is never sent to anybody (not even to its owner)', () => {
    const m = declaredMatch();
    const hand = m.table.players[1]!.hand;
    const saved = applyAction(m, 1, { type: 'arrange', groups: ids([hand]) });
    for (const seat of [0, 1, 2]) expect(JSON.stringify(playerView(saved, seat))).not.toContain('draft');
  });
});
