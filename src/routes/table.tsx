import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import logo from "@/assets/jsk-logo.png";
import { Hand } from "@/components/game/Hand";
import { CardBack, PlayingCard } from "@/components/game/PlayingCard";
import { makeGroup, moveCard, moveGroup, syncGroups, type Groups } from "@/game/arrange";
import { TableStatus } from "@/components/game/TableStatus";
import { autoGroup, classifyGroup, handPoints, sortBySuit, type Card } from "@/game/engine";
import { enterLandscape, exitLandscape } from "@/game/orientation";
import { botThinkMs, botTurn, deal, declare, discard, draw, drop, finishShow, submitShow, SHOW_SECONDS, WRONG_SHOW_POINTS, type Table } from "@/game/table";
import { cn } from "@/lib/utils";
import { createMatch, isPool, matchOver, matchWinners, modeLabel, nextDeal, settleMatch, MODES, type Match, type Mode } from "@/game/match";
import { seatNames } from "@/game/names";
import { useGameSounds } from "@/hooks/use-game-sounds";
import { SoundToggle } from "@/components/game/SoundToggle";
import { PointsBadge, ScoresButton } from "@/components/game/TablePoints";
import { Avatar, TableWatermark } from "@/components/game/TableDecor";
import { OpponentSeat } from "@/components/game/OpponentSeat";
import { useCardFlights } from "@/components/game/CardFlights";
import { TableChat, mergeChat, type ChatLine } from "@/components/game/TableChat";
import { useComputerChat } from "@/features/useComputerChat";
import { ShownHands } from "@/components/game/ShownHands";
import { displayOrder } from "@/game/deal-plan";
import { DealResult } from "@/components/game/DealResult";
import { seatPositions, CENTER_SCALE } from "@/game/seat-layout";
import { rigAiDeclare, rigLowDeck } from "@/game/test-scenarios";
import {DealAnimation} from "@/components/game/DealAnimation";
import { DEAL_ANIM_MS, TOSS_TOTAL_MS } from "@/game/toss";
import {scoreboard,scoreText} from '@/game/scoreboard';
import {validMatchCoins} from '@/game/coin-policy';
import { useReshuffleNotice } from '@/components/game/useReshuffleNotice';
import { ReshuffleAnimation } from '@/components/game/ReshuffleAnimation';
import { Seat, CtlButton, Modal } from "@/components/game/TableParts";

export const Route = createFileRoute("/table")({
  validateSearch: (s: Record<string, unknown>) => ({
    players: ([2, 4, 6].includes(Number(s["players"])) ? Number(s["players"]) : 2) as 2 | 4 | 6,
    entry: validMatchCoins(Number(s["entry"])) ? Number(s["entry"]) : 100,
    speed: Number(s["speed"])===60?60 as const:30 as const,
    mode: (MODES.includes(Number(s["mode"]) as Mode) ? Number(s["mode"]) : 1) as Mode,
    // Test setups for the browser tests. Ignored everywhere except the development server.
    ...(import.meta.env.DEV && (s["scenario"] === "ai-declares" || s["scenario"] === "low-deck") ? { scenario: s["scenario"] as "ai-declares" | "low-deck" } : {}),
  }),
  head: () => ({
    meta: [
      { title: "JSK Rummy Table — 13-Card Game" },
      { name: "description", content: "Your JSK Rummy table: arrange 13 cards, form sequences and sets, and declare." },
      { property: "og:title", content: "JSK Rummy Table" },
      { property: "og:description", content: "Arrange 13 cards, form sequences and sets, and declare." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  ssr: false,
  component: TablePage,
});

const TURN_SECONDS = 30;
const KIND_LABEL = { pure: "Pure Sequence", impure: "Sequence", set: "Set", invalid: "Invalid" } as const;
const ME = "p0";

function TablePage() {
  const { players, entry, mode, speed, scenario } = Route.useSearch();
  const navigate = useNavigate();
  const [names] = useState(() => ["You", ...seatNames(players - 1)]);
  const [match, setMatch] = useState<Match>(() => { const m = createMatch(names, mode, speed); return scenario === "ai-declares" ? { ...m, table: rigAiDeclare(m.table) } : scenario === "low-deck" ? { ...m, table: rigLowDeck(m.table) } : m; });
  const table = match.table; const round = match.round; const totals = match.totals; const settled = match.settled;
  const setTable = (u: Table | ((t: Table) => Table)) => setMatch((m) => ({ ...m, table: typeof u === "function" ? u(m.table) : u }));
  const [groups, setGroups] = useState<Groups>(() => sortBySuit(table.players[0]!.hand, table.wildRank).map((g) => g.map((c) => c.id)));
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<null | "drop" | "declare" | "exit">(null);
  const [peek, setPeek] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [seconds, setSeconds] = useState<number>(speed);
  const [portrait, setPortrait] = useState(false);
  const [dealt, setDealt] = useState(false);
  const [freshId, setFreshId] = useState<string | null>(null);

  const me = table.players[0]!;
  // Table chat for practice: the computers talk (AI tag) and you can send messages; everything stays on this screen.
  const [myChat, setMyChat] = useState<ChatLine[]>([]);
  const computerChat = useComputerChat({ table, round, seed: String(match.startedAt), myId: ME, reactToMyMoves: true });
  const flights = useCardFlights({ table, mySeat: 0, dealKey: `${match.startedAt}-${round}`, enabled: !portrait });
  const byId = useMemo(() => new Map(me.hand.map((c) => [c.id, c])), [me.hand]);
  useEffect(() => { if (!table.players[0]?.dropped) setPeek(false); }, [table.players]);
  const myTurn = table.turn === 0 && table.phase !== "over" && table.phase !== "show" && !me.dropped;
  const mustShow = table.phase === "show" && !me.dropped && !me.submitted && table.winner !== ME;
  const handLocked = table.phase === "show" && !!me.submitted;
  const cardGroups: Card[][] = groups.map((g) => g.map((id) => byId.get(id)!).filter(Boolean));

  // Orientation: lock landscape on enter, restore on exit; CSS fallback where the device refuses.
  useEffect(() => {
    enterLandscape();
    const mq = window.matchMedia("(orientation: portrait)");
    const upd = () => setPortrait(mq.matches);
    upd(); mq.addEventListener("change", upd);
    const t = setTimeout(() => setDealt(true), 1400);
    return () => { mq.removeEventListener("change", upd); clearTimeout(t); exitLandscape(); };
  }, []);

  // keep manual arrangement stable when cards come and go
  useEffect(() => {
    const ids = me.hand.map((c) => c.id);
    setGroups((g) => syncGroups(g, ids));
    setSelected((s) => s.filter((id) => ids.includes(id)));
  }, [me.hand]);

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2600); };
  const [reshuffling, setReshuffling] = useState(false);
  const onReshuffle = useCallback(() => { setReshuffling(true); setTimeout(() => setReshuffling(false), 2200); }, []);
  useReshuffleNotice(table.reshuffles, onReshuffle);

  // bots
  useEffect(() => {
    if (table.phase === "over" || table.phase === "show" || !table.players[table.turn]!.bot) return;
    // A computer that plays first waits until the toss and the deal animation are over, so the player sees the joker and the cards first.
    const lead = table.lastActionId === 0 ? (table.toss ? TOSS_TOTAL_MS : 0) + DEAL_ANIM_MS : 0;
    const t = setTimeout(() => setTable((cur) => botTurn(cur)), lead + botThinkMs(table));
    return () => clearTimeout(t);
  }, [table.turn, table.phase, table.lastActionId]);

  // turn timer
  useEffect(() => { setSeconds(speed); }, [table.turn, round]);
  useEffect(() => {
    if (table.phase === "over") return;
    const t = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [table.phase]);
  // Another seat declared: I get SHOW_SECONDS to arrange and submit; at zero my current grouping is submitted, and the others are finished.
  useEffect(() => { if (table.phase === "show") setSeconds(SHOW_SECONDS); }, [table.phase, round]);
  const doShow = () => setTable((cur) => submitShow(cur, ME, cardGroups));
  useEffect(() => {
    if (table.phase !== "show" || seconds > 0) return;
    setTable((cur) => finishShow(cur.players[0]!.submitted || cur.players[0]!.dropped ? cur : submitShow(cur, ME, cardGroups)));
  }, [seconds, table.phase]);
  useEffect(() => {
    if (seconds > 0 || !myTurn) return;
    setTable((cur) => {
      let t = cur.phase === "draw" ? draw(cur, ME, "deck") : cur;
      const last = t.players[0]!.hand[t.players[0]!.hand.length - 1]!;
      t = discard(t, ME, last.id);
      return t;
    });
    flash("Time up — auto discard");
  }, [seconds, myTurn]);

  const doDraw = (from: "deck" | "discard") => {
    if (!myTurn || table.phase !== "draw") return;
    const next = draw(table, ME, from);
    const added = next.players[0]!.hand.find((c) => !byId.has(c.id));
    setFreshId(null); // the flight animation shows the new card arriving
    void added;
    setTable(next);
  };
  const doDiscard = () => {
    if (selected.length !== 1) return;
    setTable(discard(table, ME, selected[0]!)); setSelected([]);
  };
  const doDeclare = () => {
    setConfirm(null);
    const r = declare(table, ME, selected[0]!, cardGroups);
    if (!r.ok) flash(r.reason ?? "Invalid declaration."); else { setTable(r.table); if (r.wrong) flash(`Wrong declaration: ${WRONG_SHOW_POINTS} points. ${r.reason ?? ""}`); }
  };
  const doDrop = () => { setConfirm(null); setTable(drop(table, ME)); };
  const doSort = () => setGroups(sortBySuit(me.hand, table.wildRank).map((g) => g.map((c) => c.id)));
  const doGroup = () => {
    if (selected.length >= 2) { setGroups((g) => makeGroup(g, selected)); setSelected([]); }
    else setGroups(autoGroup(me.hand, table.wildRank).map((g) => g.map((c) => c.id)));
  };
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  useEffect(() => {
    if (table.phase !== "over" || settled) return;
    setMatch((m) => settleMatch(m));
  }, [table.phase, settled]);
  useEffect(()=>{if(!settled||matchOver(match))return;const t=setTimeout(()=>setMatch(m=>nextDeal(m)),Math.max(0,(match.nextDealAt??Date.now())-Date.now()));return()=>clearTimeout(t);},[settled,match.nextDealAt]);
  const restart = () => {
    const next = matchOver(match) || mode === 1 ? createMatch(names, mode,speed) : nextDeal(match);
    const t = next.table;
    setMatch(next); setGroups(sortBySuit(t.players[0]!.hand, t.wildRank).map((g) => g.map((c) => c.id)));
    setSelected([]); setDealt(false); setTimeout(() => setDealt(true), 1400);
  };
  const leave = async () => { await exitLandscape(); navigate({ to: "/" }); };
  const [tick, setTick] = useState(Date.now());
  useEffect(() => { if (table.phase !== "over") return; const t = setInterval(() => setTick(Date.now()), 250); return () => clearInterval(t); }, [table.phase]);
  const resultLeft = Math.max(0, Math.ceil(((match.nextDealAt ?? tick) - tick) / 1000));
  useEffect(() => { if (table.phase === "over" && settled && matchOver(match) && resultLeft === 0 && !confirm) void leave(); }, [resultLeft === 0, settled]);

  useGameSounds(table, 0, seconds);
  const top = table.discard[table.discard.length - 1];
  // Turns go right to left (anticlockwise): the player after me sits on my RIGHT, then the top, then the left. The array runs left to right, so it is reversed.
  const seatOrder = displayOrder(table.order, table.players.length);
  const opponents = Array.from({ length: seatOrder.length - 1 }, (_, k) => table.players[seatOrder[(seatOrder.indexOf(0) + 1 + k) % seatOrder.length]!]!).reverse();
  const scoreRows = scoreboard(match);
  const scoreAt = (seat: number) => { const r = scoreRows[seat]; return r ? scoreText(r) : undefined; };

  return (
    <div ref={flights.rootRef} className={cn("game-root bg-felt table-rail overflow-hidden text-foreground touch-none", portrait ? "rotate-landscape" : "fixed inset-0")}>
      <TableWatermark />
      {/* top bar */}
      <div data-testid="table-header" className="absolute left-0 right-0 top-0 flex items-center items-start justify-between px-[2cqw] pt-[1.5cqh]">
        <button onClick={() => setConfirm("exit")} className="whitespace-nowrap rounded-full bg-background/60 px-[max(2.2cqw,12px)] py-[max(1.8cqh,7px)] text-[length:max(3.6cqh,18px)] font-semibold">← Lobby</button>
        <TableStatus className="absolute left-[2cqw] top-[13cqh]" />
        <img src={logo} alt="JSK Rummy" className="h-[11cqh] w-auto" />
        <div className="flex items-start gap-[1cqw]"><ScoresButton lines={table.players.map((pl,i)=>({name:pl.name,bot:pl.bot,score:scoreAt(i)??"",me:i===0,active:table.turn===i&&table.phase!=="over"}))} /><SoundToggle /><div className="whitespace-nowrap rounded-full bg-background/60 px-[max(1.8cqw,10px)] py-[max(1.8cqh,7px)] text-[length:max(min(3.4cqh,1.9cqw),12px)] font-semibold">{isPool(mode) ? `${modeLabel(mode)} · Deal ${round} · ${totals[ME]}/${mode}` : mode === 1 ? "Points Rummy · Practice" : `Deal ${round} / ${mode} · Practice`}</div></div>
      </div>

      {/* opponents: seated around the table edge (see src/game/seat-layout.ts) */}
      {opponents.map((p, i) => {
        const idx = table.players.indexOf(p);
        const pos = seatPositions(opponents.length)[i]!;
        return <OpponentSeat key={p.id} name={p.name} bot={p.bot} out={p.eliminated} active={table.turn === idx && table.phase !== "over"} dropped={p.dropped} seconds={table.turn === idx ? seconds : undefined} count={p.hand.length - (flights.pending[idx] ?? 0)} score={scoreAt(idx)} pos={pos} seatIndex={idx} />;
      })}

      {/* center */}
      <div data-testid="center-area" style={{ ['--cw' as string]: `calc(min(6.4cqw, 15cqh) * ${CENTER_SCALE})`, ['--ch' as string]: `calc(min(6.4cqw, 15cqh) * ${CENTER_SCALE} * 1.4)` }} className="absolute left-1/2 top-[33cqh] flex -translate-x-1/2 items-end gap-[3cqw]">
        <div className="flex flex-col items-center gap-[0.6cqh]">
          <div className="relative">
            <PlayingCard card={table.wild} wild />
          </div>
          <span className="text-[length:calc(2cqh*var(--tx,1))] font-bold text-gold">WILD JOKER</span>
        </div>
        <button disabled={!myTurn || table.phase !== "draw"} onClick={() => doDraw("deck")} className={cn("flex flex-col items-center gap-[0.6cqh] rounded-lg", myTurn && table.phase === "draw" && "animate-turn")}>
          <div data-flight="closed-deck" className="relative"><CardBack style={{ position: "absolute", left: 3, top: -3 }} /><CardBack /></div>
          <span className="text-[length:calc(2cqh*var(--tx,1))] font-bold">CLOSED DECK</span>
        </button>
        <button disabled={!myTurn || table.phase !== "draw" || !top} onClick={() => doDraw("discard")} className={cn("flex flex-col items-center gap-[0.6cqh] rounded-lg", myTurn && table.phase === "draw" && "animate-turn")}>
          <div data-flight="open-deck" data-top-id={top?.id} style={{ width: "var(--cw)", height: "var(--ch)" }}>{top ? <PlayingCard key={top.id} card={top} wild={top.rank === table.wildRank} /> : <div style={{ width: "var(--cw)", height: "var(--ch)" }} className="rounded-lg border-2 border-dashed border-foreground/30" />}</div>
          <span className="text-[length:calc(2cqh*var(--tx,1))] font-bold">OPEN DECK</span>
        </button>
      </div>

      {/* my seat + status: bottom centre, in the free space between Sort/Group and Drop/Declare */}
      <div data-testid="my-hud" className="absolute bottom-[2cqh] left-1/2 flex h-[9cqh] w-[42cqw] -translate-x-1/2 items-center justify-center gap-[1.5cqw]">
        <Seat name="You" active={myTurn} seconds={myTurn ? seconds : undefined} dropped={me.dropped} score={scoreAt(0)} />
        <p data-testid="turn-status" className={cn("min-w-0 text-[length:calc(2.3cqh*var(--tx,1))] font-semibold leading-tight", myTurn && table.phase !== "over" && table.phase !== "show" && (seconds <= (speed === 60 ? 15 : 10) ? "rounded-full bg-destructive px-[1.4cqw] py-[0.6cqh] text-destructive-foreground" : "rounded-full bg-success px-[1.4cqw] py-[0.6cqh] text-success-foreground"))}>
          {table.phase === "over" ? "Game over" : table.phase === "show" ? (mustShow ? "Submit your cards" : "Waiting for the others…") : myTurn ? `YOUR TURN · ${table.phase === "draw" ? "pick a card" : "select a card to discard"} · ${seconds}s` : `${table.players[table.turn]!.name} is playing…`}
        </p>
      </div>

      {table.phase !== "over" && table.phase !== "show" && !me.dropped && <PointsBadge groups={cardGroups} wildRank={table.wildRank} />}
      {/* hand */}
      {me.dropped && table.phase !== "over" && table.phase !== "show" && peek && (
        <button type="button" data-testid="close-dropped-hand" onClick={() => setPeek(false)} className="absolute bottom-[2cqh] left-[2cqw] z-20 rounded-full bg-background/80 px-[2cqw] py-[1.2cqh] text-[length:calc(2cqh*var(--tx,1))] font-bold">Tap to close your cards</button>
      )}
      {me.dropped && table.phase !== "over" && table.phase !== "show" && !peek ? (
        <button type="button" data-testid="dropped-hand" aria-label="Open your cards" onClick={() => setPeek(true)} style={{ ["--cw" as string]: "calc(min(6.4cqw, 15cqh) * 1.1)", ["--ch" as string]: "calc(min(6.4cqw, 15cqh) * 1.1 * 1.4)" }} className="absolute bottom-[14cqh] left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-[0.6cqh]">
          <div className="relative"><CardBack style={{ position: "absolute", left: 3, top: -3 }} /><CardBack /></div>
          <span className="text-[length:calc(2cqh*var(--tx,1))] font-bold">YOUR CARDS · TAP TO OPEN</span>
        </button>
      ) : (
      <Hand groups={cardGroups} wildRank={table.wildRank} selected={selected} portrait={portrait} dealt={dealt} freshId={freshId} locked={handLocked || me.dropped}
        onDiscard={myTurn && table.phase === "discard" ? (id) => { setTable(discard(table, ME, id)); setSelected([]); } : undefined}
        onTap={toggle} onMove={(id, g, i) => setGroups((cur) => moveCard(cur, id, g, i))} onMoveGroup={(g, dir) => setGroups((cur) => moveGroup(cur, g, dir))} />
      )}

      {/* controls */}
      {!me.dropped && <div className="absolute bottom-[2cqh] left-[2cqw] flex gap-[1cqw]">
        <CtlButton onClick={doSort} tone="neutral" disabled={handLocked}>Sort</CtlButton>
        <CtlButton onClick={doGroup} tone="neutral" disabled={handLocked}>Group</CtlButton>
      </div>}
      <div className="absolute bottom-[2cqh] right-[2cqw] flex gap-[1cqw]">
        {me.dropped && table.phase !== "over" && table.phase !== "show" ? <CtlButton tone="danger" data-testid="leave-after-drop" onClick={() => setConfirm("exit")}>Leave table</CtlButton> : <CtlButton tone="danger" disabled={!myTurn} onClick={() => setConfirm("drop")}>Drop</CtlButton>}
        {!me.dropped && table.phase !== "show" && <CtlButton tone="success" disabled={!myTurn || table.phase !== "discard" || selected.length !== 1} onClick={() => setConfirm("declare")}>Declare</CtlButton>}
      </div>
      {myTurn && table.phase === "discard" && selected.length === 1 && (
        <div className="absolute left-[65.5cqw] top-[47cqh]">
          <CtlButton tone="gold" onClick={doDiscard}>Discard</CtlButton>
        </div>
      )}

      {table.phase === "show" && (
        <div data-testid="show-panel" className="absolute inset-x-[6cqw] top-[12cqh] z-30 max-h-[44cqh] overflow-auto rounded-xl border border-gold bg-card/95 p-[1.2cqh] text-center shadow-gold">
          <div className="flex flex-wrap items-center justify-center gap-x-[2cqw] gap-y-[0.4cqh]">
            <p className="text-[length:max(3cqh,15px)] font-bold text-gold">{table.players.find((p) => p.id === table.winner)?.name} declared!</p>
            <p data-testid="show-text" className="text-[length:max(2.4cqh,12px)]">{mustShow ? `Arrange your cards into sequences and sets to lower your points · ${seconds}s` : "Waiting for the others to show their cards…"}</p>
            {mustShow && <p className="text-[length:max(2.8cqh,14px)] font-bold">Your points now: <span data-testid="live-points">{handPoints(cardGroups, table.wildRank)}</span></p>}
            {mustShow && <CtlButton tone="success" className="h-[7cqh] min-w-0" onClick={doShow}>Submit cards</CtlButton>}
          </div>
          <div className="mt-[0.6cqh]"><ShownHands compact players={table.players} wildRank={table.wildRank} winnerId={table.winner} only={table.winner} /></div>
        </div>
      )}

      {reshuffling && <ReshuffleAnimation />}
      {toast && <div className="absolute left-1/2 top-[28cqh] -translate-x-1/2 rounded-lg bg-background/90 px-[2cqw] py-[1.2cqh] text-[length:calc(2.6cqh*var(--tx,1))] font-semibold shadow-gold animate-in fade-in">{toast}</div>}

      {confirm && (
        <Modal>
          <h2 className="font-display text-[length:calc(4cqh*var(--tx,1))] font-extrabold text-gold">
            {confirm === "drop" ? "Drop this game?" : confirm === "declare" ? "Declare your hand?" : "Are you sure you want to exit?"}
          </h2>
          <p className="mt-[1cqh] text-[length:calc(2.6cqh*var(--tx,1))] text-muted-foreground">
            {confirm === "drop" ? `You will lose ${table.dropPoints ? table.dropPoints[me.drawn ? 1 : 0] : me.drawn ? 40 : 20} points.` : confirm === "declare" ? "The selected card goes to Finish Slot and your groups are checked." : me.dropped || table.phase === "over" ? "Return to the lobby." : "Leaving counts as a drop."}
          </p>
          <div className="mt-[3cqh] flex justify-center gap-[1.5cqw]">
            <CtlButton tone="neutral" onClick={() => setConfirm(null)}>Cancel</CtlButton>
            {confirm === "drop" && <CtlButton tone="danger" onClick={doDrop}>Drop</CtlButton>}
            {confirm === "declare" && <CtlButton tone="success" onClick={doDeclare}>Declare</CtlButton>}
            {confirm === "exit" && <CtlButton tone="danger" onClick={leave}>Exit</CtlButton>}
          </div>
        </Modal>
      )}

      {table.phase === "over" && (
        <DealResult gameId={`${match.startedAt ?? 0}-${round}`} players={table.players} wildRank={table.wildRank} winnerId={table.winner} secondsLeft={resultLeft} continues={!matchOver(match)} onLeave={leave} onContinue={restart}
          note={mode > 1 ? `${isPool(mode) ? "Pool score" : "Match chips"}: ${table.players.map((p) => `${p.name} ${totals[p.id]}${p.eliminated ? " (out)" : ""}`).join(" · ")}` : undefined} />
      )}
      <TableChat lines={mergeChat(computerChat, myChat)} me="you" onSend={(body) => setMyChat((c) => [...c.slice(-39), { id: `me-${Date.now()}`, display_name: "You", user_id: "you", body, at: Date.now() }])} />
      <DealAnimation table={table} mySeat={0} dealKey={`${match.startedAt}-${round}`} />
      {flights.layer}
    </div>
  );
}
