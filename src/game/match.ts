import { deal, type Table } from './table';
import { DEAL_ANIM_MS, TOSS_TOTAL_MS, tossForTurn } from './toss';
export type Mode = 1 | 2 | 3 | 101 | 201 | 300;
export const MODES: Mode[] = [1, 2, 3, 101, 201, 300];
export const isPool = (m: Mode) => m === 101 || m === 201;
/** Pool drop penalties: [first drop, middle drop]. */
export const poolDrops = (m: Mode): [number, number] => (m === 201 ? [25, 50] : [20, 40]);
export const modeLabel = (m: Mode) => (m === 1 ? 'Points Rummy' : m===300 ? 'Best of Three' : isPool(m) ? `Pool ${m}` : `${m} Deals`);
export const MAX_DEAL_PENALTY = 80;
/** Result screen + countdown before the next deal or lobby return. */
export const RESULT_SECONDS = 10;
export interface Match { /** Tournament tables: a person who misses this many turns in a row is out. Missed turns so far, per player, in `missed`. */ autoForfeit?: number; missed?: Record<string, number>; table: Table; deals: Mode; round: number; totals: Record<string, number>; settled: boolean; deadline: number; left?: string[]; turnSeconds?:30|60; resultSeconds?:number; nextDealAt?:number; startedAt?:number; wins?:Record<string,number>; penalties?:Record<string,number>; /** Disconnect protection: people who already used their one-time +45 s grace in this match. */ grace?:string[]; /** The person whose browser went quiet on their turn and is inside the grace time (shown to the others as Reconnecting…). */ reconnecting?:string|null }

function dealFor(names: string[], mode: Mode, round: number, eliminated: Set<number> = new Set(), bots: boolean[] = [], prev?: Table): Table {
  const t = deal(names);
  if (isPool(mode)) t.dropPoints = poolDrops(mode);
  t.players = t.players.map((p, i) => ({ ...p, bot: bots[i] ?? p.bot, ...(eliminated.has(i) ? { dropped: true, hand: [], eliminated: true } : {}) }));
  // Who plays first: a toss decided here on the server (see toss.ts). Seats that are out of the deal do not take part.
  if (prev?.order?.length) {
    // Later deals of the same match: NO new toss. The seat order stays and the first player moves on to the next one still playing.
    t.order = prev.order;
    let pos = prev.order.indexOf(prev.firstSeat ?? prev.order[0]!);
    do { pos = (pos + 1) % prev.order.length; } while (t.players[prev.order[pos]!]!.dropped);
    t.turn = prev.order[pos]!; t.firstSeat = t.turn;
    return t;
  }
  const toss = tossForTurn(t.players.map((_, i) => i).filter((i) => !t.players[i]!.dropped));
  t.turn = toss.first; t.firstSeat = toss.first; t.order = toss.order; t.toss = toss;
  return t;
}
export function createMatch(names: string[], deals: Mode, turnSeconds:30|60=30, resultSeconds=RESULT_SECONDS): Match {
  const table = dealFor(names, deals, 1);
  const start = deals === 1 || deals===300 || isPool(deals) ? 0 : MAX_DEAL_PENALTY * deals;
  const now=Date.now();
  return { table, deals, round: 1, totals: Object.fromEntries(table.players.map(p => [p.id, start])), settled: false, deadline: now + TOSS_TOTAL_MS + DEAL_ANIM_MS + turnSeconds*1000, turnSeconds,resultSeconds,startedAt:now,wins:{},penalties:{} };
}
export function settleMatch(m: Match): Match {
  if (m.table.phase !== 'over' || m.settled) return m;
  const totals = { ...m.totals };
  const wins={...m.wins};const penalties={...m.penalties};
  if(m.table.winner)wins[m.table.winner]=(wins[m.table.winner]??0)+1;
  for(const p of m.table.players)penalties[p.id]=(penalties[p.id]??0)+Math.min(p.score??0,MAX_DEAL_PENALTY);
  const completed={...m,wins,penalties,nextDealAt:Date.now()+(m.resultSeconds??RESULT_SECONDS)*1000};
  if (isPool(m.deals)) {
    for (const p of m.table.players) if (p.id !== m.table.winner && !p.eliminated) totals[p.id] = (totals[p.id] ?? 0) + Math.min(p.score ?? 0, MAX_DEAL_PENALTY);
    return { ...completed, totals, settled: true };
  }
  let winnings = 0;
  for (const p of m.table.players) {
    if (p.id === m.table.winner) continue;
    const loss = Math.min(p.score ?? 0, m.deals === 1 ? MAX_DEAL_PENALTY : totals[p.id] ?? 0);
    totals[p.id] = (totals[p.id] ?? 0) - loss; winnings += loss;
  }
  if (m.table.winner) totals[m.table.winner] = (totals[m.table.winner] ?? 0) + winnings;
  return { ...completed, totals, settled: true };
}
/** Players still below the pool limit. */
export const poolAlive = (m: Match) => m.table.players.filter(p => (m.totals[p.id] ?? 0) < m.deals).map(p => p.id);
export function matchOver(m: Match): boolean {
  if (!m.settled) return false;
  const left = new Set(m.left ?? []);
  if (m.table.players.filter((p) => !left.has(p.id)).length <= 1) return true;
  return m.deals===300?Object.values(m.wins??{}).some(n=>n>=2):isPool(m.deals) ? poolAlive(m).filter(id=>!left.has(id)).length <= 1 : m.round >= m.deals;
}
export function nextDeal(m: Match): Match {
  const settled = settleMatch(m);
  if (!settled.settled || matchOver(settled)) throw new Error('The match has ended.');
  const alive = new Set(poolAlive(settled)); const left = new Set(settled.left ?? []);
  const eliminated = new Set(settled.table.players.map((p, i) => ((isPool(m.deals) && !alive.has(p.id)) || left.has(p.id) ? i : -1)).filter(i => i >= 0));
  const round = settled.round + 1;
  const table = dealFor(settled.table.players.map(p => p.name), m.deals, round, eliminated, settled.table.players.map(p => p.bot), settled.table);
  return { ...settled, table, round, settled: false, nextDealAt:0, deadline: Date.now() + (table.toss ? TOSS_TOTAL_MS : 0) + DEAL_ANIM_MS + (m.turnSeconds??30)*1000 };
}
export function matchWinners(m: Match): string[] {
  if (!matchOver(m)) return [];
  const left = new Set(m.left ?? []);
  const remaining=m.table.players.filter(p=>!left.has(p.id));
  if(remaining.length===1)return remaining.map(p=>p.id);
  if(m.deals===300)return m.table.players.filter(p=>!left.has(p.id)&&(m.wins?.[p.id]??0)>=2).map(p=>p.id);
  if (isPool(m.deals)) return poolAlive(m).filter((id) => !left.has(id));
  if (m.deals === 1) return m.table.winner ? [m.table.winner] : [];
  const stay = Object.keys(m.totals).filter((id) => !left.has(id));
  const highest = Math.max(...stay.map((id) => m.totals[id] ?? 0));
  return stay.filter(id => m.totals[id] === highest);
}
// Player-safe shape: other players' cards are never sent while the deal is on. Their hands are replaced by placeholders (card counts only),
// the shuffled deck is dropped, and `shown` (a hand's groups) is revealed only once it is meant to be public:
//  - the declarer's groups, from the moment of a valid declaration;
//  - everybody's groups, once the deal is over.
// A player who dropped, made a wrong show or never showed has no `shown` and stays hidden. While hands are being shown, others' points are withheld too.
export function playerView(m: Match, seat: number): Match {
  if (!m.table.players[seat]) throw new Error('Not a seated player.');
  const t = m.table;
  return { ...m, table: { ...t, deck: [], players: t.players.map((p, i) => {
    const mine = i === seat;
    const reveal = mine || t.phase === 'over' || (t.phase === 'show' && p.id === t.winner);
    const { shown, score, draft: _draft, ...rest } = p; // a saved draft is server-only, for everybody
    const hideScore = !mine && t.phase === 'show' && !p.dropped && p.id !== t.winner;
    return { ...rest, hand: mine ? p.hand : Array.from({ length: p.hand.length }, (_, n) => ({ id: `hidden-${i}-${n}`, rank: 0, suit: 'J' as const })),
      ...(reveal && shown ? { shown } : {}), ...(!hideScore && score !== undefined ? { score } : {}) };
  }) } };
}
export const REFERRAL_REWARD_PAISE = 2500;
export function referralReward(firstVerifiedPurchase: boolean, selfReferral: boolean): number { return firstVerifiedPurchase && !selfReferral ? REFERRAL_REWARD_PAISE : 0; }
export function canWithdrawCoins(): boolean { return false; }
