import { useEffect, useRef, useState } from 'react';
import { MAX_CHAT_LINES, computerSays, shouldChat, type ChatEvent } from '@/game/chatter';
import type { Table } from '@/game/table';
import type { ChatLine } from '@/components/game/TableChat';

/**
 * The computer players talk in the table chat: a welcome when a deal starts, now and then a short reaction to a move, and a line when the deal ends.
 * Only on this screen (nothing is saved or sent). Every line carries the "AI" tag. A table that is already in progress when you open it
 * (a reload) stays quiet until something new happens, and the same seed gives the same lines to everyone at the table.
 */
export function useComputerChat({ table, round, seed, myId, reactToMyMoves }: { table: Table; round: number; seed: string; myId: string; reactToMyMoves: boolean }): ChatLine[] {
  const [lines, setLines] = useState<ChatLine[]>([]);
  const meta = useRef({ lastAt: 0, recent: [] as string[], count: 0 });
  const prev = useRef({ phase: table.phase, turn: table.turn, round });
  const latest = useRef(table);
  latest.current = table;

  const say = (event: ChatEvent) => {
    const t = latest.current;
    const computers = t.players.filter((p) => p.bot && !p.dropped && !p.eliminated).map((p) => p.name);
    const now = Date.now();
    if (!shouldChat(event, meta.current.lastAt, now)) return;
    const line = computerSays(event, computers, `${seed}:${round}:${meta.current.count}`, meta.current.recent);
    if (!line) return;
    meta.current = { lastAt: now, recent: [...meta.current.recent.slice(-5), line.body], count: meta.current.count + 1 };
    setLines((c) => [...c.slice(-(MAX_CHAT_LINES - 1)), { id: `ai-${seed}-${round}-${meta.current.count}`, display_name: line.speaker, user_id: `ai:${line.speaker}`, body: line.body, kind: 'ai', at: now }]);
  };

  // A new deal that has only just been dealt: welcome (first deal) or good luck (later deals). A reload in the middle of a deal says nothing.
  useEffect(() => {
    if (table.lastActionId > 2) return;
    const timer = setTimeout(() => say(round === 1 ? 'welcome' : 'start'), 2500);
    return () => clearTimeout(timer);
  }, [round, seed]);

  // Things that happen while the table is open.
  useEffect(() => {
    const before = prev.current;
    prev.current = { phase: table.phase, turn: table.turn, round };
    if (before.round !== round) return;
    // I just discarded: the turn passed on from me to someone else.
    if (reactToMyMoves && before.turn !== table.turn && before.phase === 'discard' && table.players[before.turn]?.id === myId) say('move');
    // The deal just ended.
    if (before.phase !== 'over' && table.phase === 'over') {
      const iWon = table.winner === myId;
      const timer = setTimeout(() => say(iWon ? 'declare' : 'end'), 1200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [table.phase, table.turn, round]);

  return lines;
}
