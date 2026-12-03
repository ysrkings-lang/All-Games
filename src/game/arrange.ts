// Manual hand arrangement: groups of card ids. Never reorders anything the player didn't move.
export type Groups = string[][];

export function moveCard(groups: Groups, cardId: string, toGroup: number, toIndex: number): Groups {
  let g = groups.map((x) => x.slice());
  const from = g.findIndex((x) => x.includes(cardId));
  if (from < 0) return groups;
  const fromIdx = g[from]!.indexOf(cardId);
  g[from]!.splice(fromIdx, 1);
  if (from === toGroup && fromIdx < toIndex) toIndex--;
  if (toGroup >= g.length) g.push([cardId]);
  else g[toGroup]!.splice(Math.max(0, Math.min(toIndex, g[toGroup]!.length)), 0, cardId);
  g = g.filter((x) => x.length);
  return g;
}

export function makeGroup(groups: Groups, ids: string[]): Groups {
  const rest = groups.map((x) => x.filter((id) => !ids.includes(id))).filter((x) => x.length);
  return [...rest, ids];
}

/** Move a whole group one place left (-1) or right (+1). Anything else (no such group, already at the end) returns the same arrangement. */
export function moveGroup(groups: Groups, index: number, dir: -1 | 1): Groups {
  const to = index + dir;
  if (index < 0 || index >= groups.length || to < 0 || to >= groups.length) return groups;
  const g = groups.slice();
  [g[index], g[to]] = [g[to]!, g[index]!];
  return g;
}

/** Keep arrangement stable when hand changes: drop missing ids, append new ones to the last group. */
export function syncGroups(groups: Groups, handIds: string[]): Groups {
  const set = new Set(handIds);
  const g = groups.map((x) => x.filter((id) => set.has(id))).filter((x) => x.length);
  const present = new Set(g.flat());
  const fresh = handIds.filter((id) => !present.has(id));
  if (fresh.length) g.push(fresh);
  return g;
}
