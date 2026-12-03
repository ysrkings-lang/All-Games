import {isPool, matchOver, matchWinners, type Match} from './match';
export type ScoreRows = ReturnType<typeof scoreboard>;
/** Short live score shown under a player's name: "OUT", "N left" (pool games) or "N pts". */
export function scoreText(r: {status: string; remaining: number | null; totalPoints: number}): string {
  return r.status === 'Eliminated' ? 'OUT' : r.remaining !== null ? `${r.remaining} left` : `${r.totalPoints} pts`;
}
export function scoreboard(m: Match) {
  const winners = matchWinners(m);
  return m.table.players.map((p, seat) => {
    const total = isPool(m.deals) ? m.totals[p.id] ?? 0 : m.penalties?.[p.id] ?? 0;
    const eliminated = p.eliminated || (isPool(m.deals) && total >= m.deals) || (m.left ?? []).includes(p.id);
    return {id:p.id, alias:p.bot?`${p.name} (AI)`:p.name, ai:p.bot, dealPoints:p.score ?? 0, totalPoints:total,
      chips:isPool(m.deals)?null:m.totals[p.id]??0,
      poolLimit:isPool(m.deals)?m.deals:null,
      remaining:isPool(m.deals)?Math.max(0,m.deals-total):null,
      wins:m.wins?.[p.id]??0,
      status:eliminated?'Eliminated':winners.includes(p.id)?'Winner':p.dropped?'Dropped':'Playing',
      turn:seat===m.table.turn && m.table.phase!=='over', final:matchOver(m)};
  });
}