import { useEffect, useRef } from 'react';
import { play } from '@/game/sound';
import type { Table } from '@/game/table';

/** Plays table sounds from state changes, plus a tick every second in the last 10 seconds of my turn. */
export function useGameSounds(table: Table, mySeat: number, seconds: number) {
  const prev = useRef<Table | null>(null);
  const myTurn = table.turn === mySeat && table.phase !== 'over';
  useEffect(() => {
    const p = prev.current; prev.current = table;
    if (!p) { play('start'); return; }
    if (p.lastActionId === table.lastActionId && p.phase === table.phase) return;
    if (table.lastActionId === 0 && p.lastActionId > 0) { play('start'); return; }
    const newDrop = table.players.some((x, i) => x.dropped && !p.players[i]?.dropped);
    if (table.phase === 'over' && p.phase !== 'over') { play(newDrop ? 'drop' : 'declare'); setTimeout(() => play('end'), 450); return; }
    if (newDrop) { play('drop'); return; }
    if (table.phase === 'discard' && p.phase === 'draw') play('pick');
    else if (table.turn !== p.turn) { play('discard'); if (table.turn === mySeat) setTimeout(() => play('turn'), 250); }
  }, [table.lastActionId, table.phase, table.turn]);
  useEffect(() => { if (myTurn && seconds > 0 && seconds <= 10) play('alert'); }, [seconds, myTurn]);
}
