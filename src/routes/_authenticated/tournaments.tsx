import {createFileRoute,Link,useNavigate} from '@tanstack/react-router';
import {queryOptions,useSuspenseQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {useEffect,useState} from 'react';
import {tournamentData,tournamentAction,tournamentRegistration,type TournamentInput,type TournamentView} from '@/features/tournaments.functions';
import {AccountShell} from '@/features/AccountShell';
import {pageHead} from '@/features/meta';
import {Button} from '@/components/ui/button';
import {Coins,Trophy,Crown} from 'lucide-react';
import {modeLabel,type Mode} from '@/game/match';
import {cn} from '@/lib/utils';
const options=queryOptions({queryKey:['tournaments'],queryFn:()=>tournamentData(),refetchInterval:5000});
export const Route=createFileRoute('/_authenticated/tournaments')({head:()=>pageHead('Tournaments','JSK Rummy tournaments: free to enter, with a coin prize set by the organisers.'),loader:({context})=>context.queryClient.ensureQueryData(options),component:Tournaments});

const when=(iso:string|null)=>iso?new Date(iso).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}):'—';
function countdown(ms:number){if(ms<=0)return 'starting…';const s=Math.floor(ms/1000);const d=Math.floor(s/86400),h=Math.floor((s%86400)/3600),m=Math.floor((s%3600)/60);return d?`${d}d ${h}h`:h?`${h}h ${m}m`:m?`${m}m ${s%60}s`:`${s}s`;}

function Tournaments(){
 const {data}=useSuspenseQuery(options);const query=useQueryClient();const navigate=useNavigate();
 const action=useServerFn(tournamentAction);const registration=useServerFn(tournamentRegistration);
 const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const [offset]=useState(()=>data.now-Date.now());const [tick,setTick]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(t);},[]);
 const serverNow=tick+offset;
 async function run(fn:()=>Promise<unknown>,done:string){setBusy(true);setMessage('');try{await fn();await query.invalidateQueries({queryKey:['tournaments']});if(done)setMessage(done);}catch(e){setMessage(e instanceof Error?e.message:'Could not update.');}finally{setBusy(false);}}
 const open=data.scheduled.filter(t=>t.status==='registration'||t.status==='playing');
 const past=data.scheduled.filter(t=>t.status==='finished'||t.status==='cancelled');
 return <AccountShell title="Tournaments">
  <p className="mb-6 text-sm text-muted-foreground">Free to enter · The prize in coins is set by the organisers · The table winner moves on until one champion is left</p>
  {message&&<p role="status" className="mb-5 text-sm">{message}</p>}
  <h2 className="mb-2 font-bold">Open and running</h2>
  {!open.length&&<p data-testid="no-open-tournaments" className="mb-8 text-sm text-muted-foreground">No tournament is open right now.</p>}
  {open.map(t=><Card key={t.id} t={t} serverNow={serverNow} busy={busy}
    onRegister={()=>run(()=>registration({data:{id:t.id,register:true}}),'You are registered. Your table is chosen at the start time.')}
    onLeave={()=>run(()=>registration({data:{id:t.id,register:false}}),'You left the tournament.')}
    onOpen={(roomId)=>navigate({to:'/room/$roomId',params:{roomId}})}/>)}
  <h2 className="mb-2 mt-10 font-bold">Winners and past tournaments</h2>
  {!past.length&&<p data-testid="no-past-tournaments" className="text-sm text-muted-foreground">No tournament has finished yet.</p>}
  {past.map(t=><div key={t.id} data-testid="past-tournament" className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 text-sm">
    <span className="font-medium">{t.title}</span>
    {t.status==='finished'?<span className="flex items-center gap-2"><Crown className="h-4 w-4 text-gold"/>{t.winner_name??'—'}{t.prize_coins>0&&<span className="text-muted-foreground"> · {t.prize_coins.toLocaleString()} coins</span>}</span>:<span className="text-muted-foreground">Cancelled{t.cancelled_reason?` · ${t.cancelled_reason}`:''}</span>}
    <span className="text-xs text-muted-foreground">{when(t.finished_at)}</span>
  </div>)}
  {!!data.tournaments.length&&<>
   <h2 className="mb-2 mt-10 font-bold">Earlier tournaments</h2>
   {data.tournaments.map(t=>{const entry=data.entries.find(e=>e.tournament_id===t.id);const matches=data.matches.filter(m=>m.tournament_id===t.id);return <section key={t.id} className="border-t border-border py-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-3"><span><strong className="text-gold">{t.title}</strong> · {t.capacity} players · {t.status}{entry?` · ${entry.status}`:''}</span><div className="flex gap-2">{t.status==='registration'&&!entry&&<Button disabled={busy} size="sm" onClick={()=>run(()=>action({data:{action:'join',id:t.id}} as {data:TournamentInput}),'Tournament updated.')}>Join</Button>}{t.host_id===data.userId&&t.status==='registration'&&<Button disabled={busy} size="sm" variant="outline" onClick={()=>run(()=>action({data:{action:'start',id:t.id}}),'Tournament updated.')}>Start bracket</Button>}</div></div>{matches.map(m=><div key={m.room_id} className="mt-2 flex flex-wrap items-center justify-between gap-3"><span>Round {m.round} · Table {m.slot+1} · {m.winner_id?m.winner_id===data.userId?'You advanced':'Completed':m.player_a&&m.player_b?'Ready':'Waiting for opponent'}</span>{!m.winner_id&&m.player_a&&m.player_b&&<Button disabled={busy} size="sm" variant="secondary" onClick={()=>run(async()=>{const id=await action({data:{action:'enter',id:t.id,room_id:m.room_id}});await navigate({to:'/room/$roomId',params:{roomId:id as string}});},'')}>Enter table</Button>}</div>)}</section>;})}
  </>}
 </AccountShell>;
}

function Card({t,serverNow,busy,onRegister,onLeave,onOpen}:{t:TournamentView;serverNow:number;busy:boolean;onRegister:()=>void;onLeave:()=>void;onOpen:(roomId:string)=>void}){
 const start=t.starts_at?Date.parse(t.starts_at):0;const close=t.registration_closes_at?Date.parse(t.registration_closes_at):start;
 const canRegister=t.status==='registration'&&serverNow<close&&!t.me.registered&&t.registered<t.capacity;
 const canLeave=t.status==='registration'&&serverNow<close&&t.me.registered;
 return <section data-testid="tournament-card" className="mb-6 rounded-lg border border-border bg-card p-5">
  <div className="flex flex-wrap items-start justify-between gap-4">
   <div>
    <h3 className="flex items-center gap-2 text-lg font-bold text-gold"><Trophy className="h-5 w-5"/>{t.title}</h3>
    <p className="mt-1 text-sm text-muted-foreground">{modeLabel(t.mode as Mode)} · {t.capacity} players · {t.seats_per_table}-seat tables · {t.turn_seconds}s turns</p>
    <p className="mt-1 text-sm">{t.status==='registration'?<>Starts {when(t.starts_at)} · <strong data-testid="tournament-countdown">{countdown(start-serverNow)}</strong></>:'Running now'}</p>
    <p className="mt-1 flex items-center gap-1 text-sm"><Coins className="h-4 w-4 text-gold"/>{t.prize_coins>0?<>Prize <strong data-testid="tournament-prize">{t.prize_coins.toLocaleString()}</strong> coins for the champion</>:'No prize'} · Free to enter</p>
    <p className="mt-1 text-xs text-muted-foreground">{t.registered} / {t.capacity} registered{t.fill_with_computers?' · empty places are filled with computer players':' · cancelled if not full'}</p>
   </div>
   <div className="flex flex-col items-end gap-2">
    {canRegister&&<Button data-testid="register" disabled={busy} onClick={onRegister}>Register</Button>}
    {canLeave&&<Button data-testid="unregister" disabled={busy} variant="outline" onClick={onLeave}>Leave tournament</Button>}
    {t.me.registered&&t.status==='registration'&&<span data-testid="registered-badge" className="text-xs text-success">You are registered</span>}
    {t.me.tableRoomId&&<Button data-testid="open-table" disabled={busy} variant="secondary" onClick={()=>onOpen(t.me.tableRoomId!)}>Open my table</Button>}
    {t.status==='playing'&&t.me.registered&&!t.me.tableRoomId&&<span className="text-xs text-muted-foreground">{t.me.entryStatus==='Eliminated'?'You are out':'Waiting for the next round'}</span>}
   </div>
  </div>
  {!!t.rounds.length&&<details className="mt-4" open={t.status==='playing'}><summary className="cursor-pointer text-sm font-semibold">Bracket</summary>
   <div data-testid="bracket" className="mt-3 flex flex-wrap gap-6">{t.rounds.map(r=><div key={r.round}><p className="mb-1 text-xs font-bold uppercase text-muted-foreground">{r.round===t.rounds.length&&r.tables.length===1?'Final':`Round ${r.round}`}</p>
    {r.tables.map(tb=><div key={tb.slot} className="mb-2 rounded border border-border p-2 text-xs">{tb.players.map(p=><p key={p.entryId} className={cn(p.mine&&'font-bold text-gold',tb.winnerEntryId===p.entryId&&'underline')}>{p.name}{p.computer&&' (AI)'}{tb.winnerEntryId===p.entryId&&' ✓'}</p>)}</div>)}
   </div>)}</div></details>}
 </section>;
}
