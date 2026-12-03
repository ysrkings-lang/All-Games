import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { RotateCcw, Trash2, Play, Coins, Timer, ShieldCheck } from "lucide-react";
import { getRouletteState, openBettingSession, placeAndSpinRound, settlePlayerRounds } from "@/features/roulette/roulette.functions";
import { publicOptions } from "@/features/roulette/queries";
import { pageHead } from "@/features/meta";
import { getNumberColor, type RouletteBetInput } from "@/features/roulette/roulette-engine";
import { useAccountSession } from "@/features/auth";
import { RouletteWheel } from "@/components/roulette/RouletteWheel";
import { RouletteBettingTable } from "@/components/roulette/RouletteBettingTable";
import { Button } from "@/components/ui/button";
import { RlShell } from "@/components/roulette/RlShell";
import { WalletRefill } from "@/components/wallet/WalletRefill";
import { coinsRule } from "@/game/wallet-copy";
import { NotEnoughCoins } from "@/components/wallet/NotEnoughCoins";
import { PageError, PagePending } from "@/components/roulette/PageStates";
export const Route = createFileRoute("/_authenticated/roulette/")({
 head:()=>pageHead("Play Royal European Roulette","Single-zero European Roulette played with your JSK coins, timed rounds, and verifiable results."),
 loader:({context})=>context.queryClient.ensureQueryData(publicOptions),pendingComponent:PagePending,errorComponent:PageError,component:RouletteMainPage,
});
type Session = {id:string;closesAt:string;serverTime:string;seedHash:string};
type Phase="Waiting"|"Betting Open"|"Betting Locked"|"Spinning"|"Result Declared"|"Settlement"|"Round Completed"|"Next Round";
function RouletteMainPage(){
 const qc=useQueryClient(),{data:publicData}=useSuspenseQuery(publicOptions),{user}=useAccountSession();
 const fetchPlayer=useServerFn(getRouletteState),open=useServerFn(openBettingSession),spin=useServerFn(placeAndSpinRound),settle=useServerFn(settlePlayerRounds);
 const signedIn=Boolean(user);
 const player=useQuery({queryKey:["player-dashboard"],queryFn:()=>fetchPlayer(),enabled:signedIn});
 const [short,setShort]=useState(false),[chip,setChip]=useState(10),[bets,setBets]=useState<RouletteBetInput[]>([]),[phase,setPhase]=useState<Phase>("Waiting"),[session,setSession]=useState<Session|null>(null),[remaining,setRemaining]=useState(0),[spinning,setSpinning]=useState(false),[winner,setWinner]=useState<number|null>(null),[roundNumber,setRoundNumber]=useState<number|null>(null),[last,setLast]=useState<{stake:number;payout:number;hash:string}|null>(null);
 const deadline=useRef(0),requestKey=useRef(""),spinAction=useRef(()=>{}),timers=useRef<number[]>([]),lock=useRef(false);
 const config=publicData.config,available=player.data?.wallet?.available_coins??0,total=bets.reduce((s,b)=>s+b.stake,0),spinDuration=config?.spin_duration_sec??10;
 const start=useMutation({mutationFn:()=>open(),onSuccess:s=>{deadline.current=Date.now()+new Date(s.closesAt).getTime()-new Date(s.serverTime).getTime();setSession(s);setRemaining(Math.ceil((deadline.current-Date.now())/1000));setPhase("Betting Open");setBets([]);requestKey.current=crypto.randomUUID();lock.current=false;},onError:e=>toast.error(e.message)});
 const spinMutation=useMutation({mutationFn:async()=>{if(!session)throw new Error("Open a betting round first.");setPhase("Betting Locked");return spin({data:{sessionId:session.id,bets,clientSeed:`royal-${crypto.randomUUID()}`,idempotencyKey:requestKey.current}});},onSuccess:res=>{
   setWinner(res.winningNumber);setRoundNumber(res.round.round_number);setSpinning(true);setPhase("Spinning");setBets([]);
   void qc.invalidateQueries({queryKey:["player-dashboard"]});
   timers.current.push(window.setTimeout(async()=>{setSpinning(false);setPhase("Result Declared");setLast({stake:res.totalStake,payout:res.totalPayout,hash:res.round.server_seed_hash});setPhase("Settlement");
    try{await settle();await qc.invalidateQueries({queryKey:["player-dashboard"]});await qc.invalidateQueries({queryKey:["roulette-public"]});setPhase("Result Declared");toast.success(`Result ${res.winningNumber} ${res.winningColor.toUpperCase()} · ${res.totalPayout} coins returned.`);}catch(e){toast.error(e instanceof Error?e.message:"Settlement will recover when you open your account.");}
    timers.current.push(window.setTimeout(()=>{setPhase("Round Completed");setSession(null);lock.current=false;timers.current.push(window.setTimeout(()=>setPhase("Next Round"),500));},(config?.result_display_sec??5)*1000));
   },spinDuration*1000+350));
 },onError:e=>{setPhase("Next Round");setSession(null);setBets([]);setSpinning(false);lock.current=false;toast.error(e.message);}});
 spinAction.current=()=>{if(lock.current||!bets.length||!session)return;lock.current=true;spinMutation.mutate();};
 useEffect(()=>{if(phase!=="Betting Open")return;const tick=window.setInterval(()=>{const ms=deadline.current-Date.now();setRemaining(Math.max(0,Math.ceil(ms/1000)));if(ms<=1000&&bets.length){spinAction.current();}else if(ms<=0&&!bets.length){setPhase("Next Round");setSession(null);}},200);return()=>window.clearInterval(tick);},[phase,bets.length]);
 useEffect(()=>()=>timers.current.forEach(window.clearTimeout),[]);
 useEffect(()=>{if(!signedIn)return;const mins=player.data?.responsiblePlay?.session_reminder_minutes??60;const id=window.setInterval(()=>toast.info("Time for a break from Roulette practice."),mins*60000);return()=>window.clearInterval(id);},[signedIn,player.data?.responsiblePlay?.session_reminder_minutes]);
 const disabled=phase!=="Betting Open"||remaining<=1||spinMutation.isPending;
 function addBet(bet:RouletteBetInput){if(disabled)return;if(bets.length>=40){toast.error("Maximum 40 bets per round.");return;}if(bet.stake<(config?.min_bet??1)||bet.stake>(config?.max_bet??500)){toast.error(`Bet must be ${config?.min_bet}–${config?.max_bet} chips.`);return;}if(total+bet.stake>available){setShort(true);toast.error("Not enough coins.");return;}setShort(false);setBets(prev=>[...prev,bet]);}
 return <RlShell><div className="game-page mx-auto max-w-7xl px-4 py-6"><header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5"><div><p className="text-xs uppercase text-primary">JSK Roulette · Played with JSK coins · 18+</p><h1 className="mt-2 font-display text-2xl sm:text-3xl">Royal European Roulette</h1></div><div className="flex items-center gap-3 text-sm"><Timer className="h-4 w-4 text-primary"/><span className="text-primary">{phase}{phase==="Betting Open"?` · ${remaining}s`:""}</span></div></header>
 <div className="my-5 flex items-center gap-2 overflow-x-auto py-2"><span className="shrink-0 text-xs uppercase text-muted-foreground">Latest</span>{publicData.rounds.slice(0,18).map(r=><span key={r.id} title={`Round #${r.round_number}`} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/40 text-sm ${getNumberColor(r.winning_number)==="red"?"bg-roulette-red":getNumberColor(r.winning_number)==="green"?"bg-roulette-green":"bg-roulette-black"}`}>{r.winning_number}</span>)}{!publicData.rounds.length&&<span className="text-xs text-muted-foreground">No completed rounds yet.</span>}</div>
 <div className="grid gap-7 lg:grid-cols-[360px_minmax(0,1fr)]"><div className="space-y-5"><RouletteWheel spinning={spinning} winningNumber={winner} spinDurationSec={spinDuration} roundNumber={roundNumber}/><div className="border-y border-border py-4"><div className="flex justify-between text-sm"><span className="flex items-center gap-2 text-muted-foreground"><Coins className="h-4 w-4 text-primary"/>Available coins</span><strong className="text-primary">{Math.max(0,available-total)}</strong></div><div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>Draft chips on table</span><span>{total}</span></div><div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>Reserved for settlement</span><span>{player.data?.wallet?.reserved_coins??0}</span></div></div>
 {signedIn&&(short||available<(config?.min_bet??1))&&<NotEnoughCoins need={Math.max(config?.min_bet??1,total+chip)}/>}
 {!signedIn?<Button asChild className="w-full"><Link to="/auth" search={{ next: "/roulette", admin: false }}>Sign In to Play</Link></Button>:phase==="Waiting"||phase==="Next Round"?<Button disabled={start.isPending||!config?.is_active} onClick={()=>start.mutate()} className="w-full"><Play/>{start.isPending?"Opening…":"Start Betting Round"}</Button>:<Button className="w-full" disabled={disabled||!bets.length} onClick={()=>spinAction.current()}><Play/>{spinning?"Spinning…":"Spin Royal Wheel"}</Button>}
 <div className="grid grid-cols-2 gap-2"><Button variant="outline" title="Undo the last draft bet" disabled={disabled||!bets.length} onClick={()=>setBets(prev=>prev.slice(0,-1))}><RotateCcw/>Undo Bet</Button><Button variant="outline" title="Clear all draft chips" disabled={disabled||!bets.length} onClick={()=>{setBets([]);setShort(false);}}><Trash2/>Clear Table</Button></div>
 {!config?.is_active&&<p className="text-sm text-primary">The Roulette table is currently paused.</p>}
 {player.isError&&<p role="alert" className="text-sm text-destructive">Unable to load wallet. <Button variant="link" onClick={()=>void player.refetch()}>Try again</Button></p>}
 {session&&<p className="break-all text-[11px] text-muted-foreground">Seed commitment: {session.seedHash}</p>}{last&&<div className="border-l-2 border-primary pl-3"><p className="text-sm text-primary">Stake {last.stake} · Payout {last.payout}</p><Button asChild variant="link" className="px-0"><Link to="/roulette/fairness"><ShieldCheck/>Verify recorded round</Link></Button></div>}
 <WalletRefill enabled={signedIn}/><p className="text-xs leading-6 text-muted-foreground">Roulette is played with your JSK coins. {coinsRule()} 18+ only. Play responsibly.</p></div>
 <div className="min-w-0 space-y-6"><RouletteBettingTable bets={bets} selectedChip={chip} onSelectChip={setChip} onAddBet={addBet} disabled={disabled} winningNumber={!spinning?winner:null}/><section className="border-t border-border pt-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg text-primary">Current bets · {bets.length}</h2><Button asChild variant="link"><Link to="/roulette/history">Winning numbers</Link></Button></div>{bets.length?<ul className="mt-3 grid gap-2 sm:grid-cols-2">{bets.map((b,i)=><li key={i} className="flex justify-between border-b border-border py-2 text-xs"><span>{b.betLabel}</span><strong className="text-primary">{b.stake}</strong></li>)}</ul>:<p className="mt-3 text-xs text-muted-foreground">No draft bets on the table.</p>}</section><section className="grid grid-cols-2 gap-4 border-t border-border pt-5"><div><p className="text-xs text-muted-foreground">Completed rounds</p><p className="font-display text-xl text-primary">{player.data?.statistics?.rounds_played??0}</p></div><div><p className="text-xs text-muted-foreground">Winning bets</p><p className="font-display text-xl text-primary">{player.data?.statistics?.bets_won??0}</p></div></section></div></div></div></RlShell>;
}
