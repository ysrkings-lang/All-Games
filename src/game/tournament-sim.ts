// Plays a table that has only computer players left, to the end, instantly. Used by the server when a tournament table needs no people.
import { evaluateHand, autoGroup } from './engine';
import { botTurn, forfeit } from './table';
import { matchOver, nextDeal, settleMatch, type Match } from './match';

const MAX_STEPS = 4000;

/** Finishes the match with the computers' own play. Nothing here knows hidden cards of a person: it is only used when no person is still playing. */
export function simulateToEnd(m0: Match): Match {
  let m = settleMatch(m0);
  for (let i = 0; i < MAX_STEPS && !matchOver(m); i++) {
    if (m.table.phase === 'over') { m = nextDeal(settleMatch(m)); continue; }
    const next = botTurn(m.table);
    if (next === m.table) break; // nothing moved: stop and use the fallback below
    m = settleMatch({ ...m, table: next });
  }
  if (matchOver(m)) return m;
  // Safety net (a stuck game): the player with the fewest points wins; everyone else forfeits.
  const live = m.table.players.filter((p) => !p.dropped && !p.eliminated);
  const best = [...live].sort((a, b) => evaluateHand(autoGroup(a.hand, m.table.wildRank), m.table.wildRank).points - evaluateHand(autoGroup(b.hand, m.table.wildRank), m.table.wildRank).points)[0];
  let table = m.table;
  for (const p of live) if (p.id !== best?.id) table = forfeit(table, p.id);
  const left = [...(m.left ?? []), ...live.filter((p) => p.id !== best?.id).map((p) => p.id)];
  return settleMatch({ ...m, table, left });
}
