import {useState} from 'react';
import {useNavigate,Link} from '@tanstack/react-router';
import {useSuspenseQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {Button} from '@/components/ui/button';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {Label} from '@/components/ui/label';
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {Coins,Users,ArrowRight} from 'lucide-react';
import {modeLabel,type Mode} from '@/game/match';
import {virtualWalletOptions} from '@/features/virtual-coins/wallet-query';
import {enterChipSession} from '@/features/virtual-coins/entry.functions';
import {prizeQuote} from '@/features/virtual-coins/policy';
import {enterLandscape} from '@/game/orientation';

const GAMES: {id: string; label: string; modes: Mode[]}[] = [
  {id: 'points', label: 'Points', modes: [1]},
  {id: 'pool', label: 'Pool 101 / 201', modes: [101, 201]},
  {id: 'deals', label: 'Deals', modes: [2, 3]},
  {id: 'best', label: 'Best of Three', modes: [300]},
];

export function VirtualEntryLobby(){
 const {data}=useSuspenseQuery(virtualWalletOptions);const join=useServerFn(enterChipSession);const navigate=useNavigate();const query=useQueryClient();
 const [chips,setChips]=useState(20);const [game,setGame]=useState(GAMES[0]!.id);const [speed,setSpeed]=useState<30|60>(30);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
 const active=data.tiers.filter(t=>t.active);const enabled=active.some(t=>t.chips===chips);const category=GAMES.find(g=>g.id===game)??GAMES[0]!;
 async function play(seats:2|4|6,mode:Mode){setBusy(true);setMessage('');try{const id=await join({data:{chips,mode,seats,speed}});await query.invalidateQueries({queryKey:['virtual-wallet']});await enterLandscape();await navigate({to:'/room/$roomId',params:{roomId:id}});}catch(e){setMessage(e instanceof Error?e.message:'Unable to enter.');}finally{setBusy(false);}}
 return <>
  <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5"><p className="flex items-center gap-2 text-lg font-bold"><Coins className="text-primary"/>Game Wallet · <span data-testid="game-wallet">{data.game.toLocaleString()}</span></p><Button asChild variant="outline"><Link to="/wallet">Manage wallets</Link></Button></div>
  <section aria-label="Chip tables">
   <Tabs value={game} onValueChange={setGame} className="mb-5"><TabsList className="h-auto flex-wrap">{GAMES.map(g=><TabsTrigger key={g.id} value={g.id}>{g.label}</TabsTrigger>)}</TabsList></Tabs>
   <div className="mb-5 flex flex-wrap items-end gap-5"><div className="w-44"><Label>Entry chips</Label><Select value={String(chips)} onValueChange={v=>setChips(Number(v))}><SelectTrigger className="mt-2" aria-label="Entry chips"><SelectValue/></SelectTrigger><SelectContent>{active.map(t=><SelectItem value={String(t.chips)} key={t.chips}>{t.chips.toLocaleString()} chips</SelectItem>)}</SelectContent></Select></div><div><Label>Turn speed</Label><Tabs value={String(speed)} onValueChange={v=>setSpeed(v==='60'?60:30)} className="mt-2"><TabsList><TabsTrigger value="30">Fast · 30s</TabsTrigger><TabsTrigger value="60">Normal · 60s</TabsTrigger></TabsList></Tabs></div></div>
   <div className="overflow-x-auto border-y border-border"><table className="w-full min-w-[740px] text-left text-sm"><thead className="bg-secondary text-muted-foreground"><tr>{['Game type','Max players','Entry chips','Full-table pool','Allocation','Prize',''].map((label,i)=><th key={i} scope="col" className="px-4 py-3 font-medium">{label}</th>)}</tr></thead><tbody>{category.modes.flatMap(mode=>([2,4,6] as const).map(seats=>{const quote=prizeQuote(Array.from({length:seats},()=>chips));return <tr key={`${mode}-${seats}`} className="border-t border-border odd:bg-card even:bg-secondary/40 hover:bg-secondary"><td className="px-4 py-4 font-bold">{modeLabel(mode)}</td><td className="px-4 py-4"><span className="flex items-center gap-2 whitespace-nowrap"><Users className="h-4 w-4 text-primary"/>{seats} players</span></td><td className="px-4 py-4 font-semibold text-primary">{chips.toLocaleString()}</td><td className="px-4 py-4">{quote.pool.toLocaleString()}</td><td className="px-4 py-4">{quote.allocation.toLocaleString()}</td><td className="px-4 py-4 font-bold text-success">{quote.prize.toLocaleString()}</td><td className="px-4 py-3 text-right"><Button size="sm" data-testid={`chip-play-${mode}-${seats}`} disabled={busy||!enabled||data.game<chips} onClick={()=>play(seats,mode)}>{data.game<chips?'Insufficient game coins':<>Play now<ArrowRight/></>}</Button></td></tr>;}))}</tbody></table></div>
  </section>
  <div className="mt-5 flex flex-wrap gap-3">{data.active.map(s=><Button asChild variant="secondary" key={s.room_id}><Link to="/room/$roomId" params={{roomId:s.room_id}}>Rejoin reserved session</Link></Button>)}</div>
  {message&&<p role="alert" className="mt-5">{message}</p>}
  <footer className="mt-6 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground"><p>Entry is reserved from your Game Wallet. If you win, the prize goes to your Main Wallet; leaving the game uses your entry without an extra charge. 10% of the pool is the table allocation. The pool and prize shown assume every seat pays; only real player entries count.</p><p className="mt-2">Open seats fill with computer players (marked AI) after 20 seconds. If a computer wins, its prize is not paid out to any player.</p></footer>
 </>;
}
