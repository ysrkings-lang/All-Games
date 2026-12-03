import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { avdb as supabase } from "@/features/aviator/db";

/** Multiplier growth per millisecond. Must match v_k in the database engine. */
export const GROWTH = 0.00007;

export type BetStatus = "active" | "cashed_out" | "lost";

export interface BoardBet {
  id: string;
  label: string;
  is_bot: boolean;
  amount: number;
  multiplier: number | null;
  payout: number | null;
  status: BetStatus;
}

export interface MyBet {
  id: string;
  panel: number;
  amount: number;
  auto_cashout: number | null;
  multiplier: number | null;
  payout: number | null;
  status: BetStatus;
}

export interface RoundInfo {
  id: number;
  status: "betting" | "running" | "crashed";
  betting_opens_at: number;
  starts_at: number;
  server_seed_hash: string;
  crash_point: number | null;
  crashed_at: number | null;
}

export interface GameState {
  server_now: number;
  round: RoundInfo | null;
  history: { id: number; crash_point: number }[];
  bets: BoardBet[];
  my_bets: MyBet[];
  balance: number | null;
  currency: string | null;
}

export type Phase = "loading" | "betting" | "running" | "crashed";

export interface Live {
  phase: Phase;
  multiplier: number;
  msToStart: number;
  progress: number;
}

export function multiplierAt(elapsedMs: number): number {
  return Math.max(1, Math.floor(Math.exp(GROWTH * Math.max(0, elapsedMs)) * 100) / 100);
}

export function computeLive(s: GameState | null, now: number): Live {
  const r = s?.round;
  if (!r) return { phase: "loading", multiplier: 1, msToStart: 0, progress: 0 };
  if (r.status === "crashed") {
    return { phase: "crashed", multiplier: r.crash_point ?? 1, msToStart: 0, progress: 1 };
  }
  if (now < r.starts_at) {
    const total = Math.max(1, r.starts_at - r.betting_opens_at);
    const progress = Math.min(1, Math.max(0, (now - r.betting_opens_at) / total));
    return { phase: "betting", multiplier: 1, msToStart: r.starts_at - now, progress };
  }
  return { phase: "running", multiplier: multiplierAt(now - r.starts_at), msToStart: 0, progress: 1 };
}

export interface GameApi {
  state: GameState | null;
  stateRef: RefObject<GameState | null>;
  serverNow: () => number;
  refresh: () => Promise<void>;
}

export function useGame(userId: string | null): GameApi {
  const [state, setState] = useState<GameState | null>(null);
  const stateRef = useRef<GameState | null>(null);
  const offsetRef = useRef<number | null>(null);

  const serverNow = useCallback(() => Date.now() + (offsetRef.current ?? 0), []);

  const refresh = useCallback(async () => {
    const t0 = Date.now();
    const { data, error } = await supabase.rpc("av_get_state");
    if (error || !data) return;
    const t1 = Date.now();
    const s = data as unknown as GameState;
    const measured = s.server_now - (t0 + t1) / 2;
    offsetRef.current =
      offsetRef.current === null ? measured : offsetRef.current * 0.7 + measured * 0.3;
    stateRef.current = s;
    setState(s);
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loop = async () => {
      await refresh();
      if (stopped) return;
      const live = computeLive(stateRef.current, serverNow());
      const delay = document.hidden ? 4000 : live.phase === "running" ? 350 : 700;
      timer = setTimeout(() => void loop(), delay);
    };
    void loop();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [refresh, serverNow, userId]);

  return { state, stateRef, serverNow, refresh };
}

export function useLive(game: GameApi): Live {
  const [live, setLive] = useState<Live>(() => computeLive(null, 0));
  const { stateRef, serverNow } = game;
  useEffect(() => {
    const id = setInterval(() => setLive(computeLive(stateRef.current, serverNow())), 80);
    return () => clearInterval(id);
  }, [stateRef, serverNow]);
  return live;
}
