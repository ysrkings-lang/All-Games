import {useState,type FormEvent} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {adminTournaments,adminTournamentSave,adminTournamentCancel} from '@/features/tournaments.functions';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {MODES,modeLabel,type Mode} from '@/game/match';
import {MAX_PRIZE_COINS,TOURNAMENT_SEATS,TOURNAMENT_SIZES,settingsProblems} from '@/game/tournament';

interface Row{id:string;title:string;mode:number;capacity:number;seats_per_table:number;turn_seconds:number;starts_at:string;registration_closes_at:string|null;prize_coins:number;fill_with_computers:boolean;status:string;registered:number;winner_name:string|null;cancelled_reason:string|null}
/** `datetime-local` wants "2026-12-01T18:30" in the viewer's own time zone. */
const toLocalInput=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);const p=(n:number)=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;};
const sel='h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

/** Admin "Tournaments" tab: create, edit before the start time, cancel. Every change is audited in the database. There is no entry fee field. */
export function AdminTournaments(){
 const query=useQueryClient();
 const list=useQuery({queryKey:['admin','tournaments'],queryFn:()=>adminTournaments(),refetchInterval:5000});
 const save=useServerFn(adminTournamentSave);const cancel=useServerFn(adminTournamentCancel);
 const [editing,setEditing]=useState<Row|null>(null);const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const rows=(list.data??[]) as unknown as Row[];
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const form=e.currentTarget;const f=new FormData(form); // keep the form: e.currentTarget is empty once we have waited for the server
 const close=String(f.get('closes')??'');
  const input={title:String(f.get('title')??''),mode:Number(f.get('mode')),capacity:Number(f.get('capacity')),seats_per_table:Number(f.get('seats')),turn_seconds:Number(f.get('speed')),
   starts_at:f.get('starts')?new Date(String(f.get('starts'))).toISOString():'',registration_closes_at:close?new Date(close).toISOString():null,prize_coins:Number(f.get('prize')),fill_with_computers:f.get('fill')==='on'};
  const problems=settingsProblems(input);if(problems.length){setMessage(problems[0]!);return;}
  setBusy(true);setMessage('');
  try{await save({data:{...input,...(editing?{id:editing.id}:{})}});setMessage(editing?'Tournament updated and recorded in the audit log.':'Tournament created and recorded in the audit log.');setEditing(null);form.reset();await query.invalidateQueries({queryKey:['admin']});await query.invalidateQueries({queryKey:['tournaments']});}
  catch(err){setMessage(err instanceof Error?err.message:'Could not save.');}finally{setBusy(false);}
 }
 async function doCancel(t:Row){
  const reason=window.prompt(`Cancel "${t.title}"? Give a reason (at least 5 characters):`);if(!reason)return;
  setBusy(true);setMessage('');
  try{await cancel({data:{id:t.id,reason}});setMessage('Tournament cancelled and recorded in the audit log.');await query.invalidateQueries({queryKey:['admin']});await query.invalidateQueries({queryKey:['tournaments']});}
  catch(err){setMessage(err instanceof Error?err.message:'Could not cancel.');}finally{setBusy(false);}
 }
 const d=editing;
 return <div data-testid="admin-tournaments">
  <h2 className="my-6 font-bold">{d?`Edit “${d.title}”`:'Create a tournament'}</h2>
  <form key={d?.id??'new'} onSubmit={submit} className="grid max-w-2xl gap-4 sm:grid-cols-2">
   <div className="sm:col-span-2"><Label htmlFor="t-title">Name</Label><Input id="t-title" name="title" required minLength={3} maxLength={60} defaultValue={d?.title??''}/></div>
   <div><Label htmlFor="t-mode">Game mode</Label><select id="t-mode" name="mode" className={sel} defaultValue={d?.mode??1}>{MODES.map(m=><option key={m} value={m}>{modeLabel(m as Mode)}</option>)}</select></div>
   <div><Label htmlFor="t-size">Players</Label><select id="t-size" name="capacity" className={sel} defaultValue={d?.capacity??8}>{TOURNAMENT_SIZES.map(n=><option key={n} value={n}>{n} players</option>)}</select></div>
   <div><Label htmlFor="t-seats">Seats per table</Label><select id="t-seats" name="seats" className={sel} defaultValue={d?.seats_per_table??2}>{TOURNAMENT_SEATS.map(n=><option key={n} value={n}>{n} seats</option>)}</select></div>
   <div><Label htmlFor="t-speed">Turn speed</Label><select id="t-speed" name="speed" className={sel} defaultValue={d?.turn_seconds??30}><option value={30}>Fast · 30s</option><option value={60}>Normal · 60s</option></select></div>
   <div><Label htmlFor="t-starts">Start time</Label><Input id="t-starts" name="starts" type="datetime-local" required defaultValue={toLocalInput(d?.starts_at??null)}/></div>
   <div><Label htmlFor="t-closes">Registration closes (optional)</Label><Input id="t-closes" name="closes" type="datetime-local" defaultValue={toLocalInput(d?.registration_closes_at??null)}/></div>
   <div><Label htmlFor="t-prize">Prize for the champion (coins, 0 to {MAX_PRIZE_COINS.toLocaleString()})</Label><Input id="t-prize" name="prize" type="number" min={0} max={MAX_PRIZE_COINS} step={1} required defaultValue={d?.prize_coins??0}/></div>
   <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="fill" defaultChecked={d?.fill_with_computers??true} className="h-4 w-4"/>Fill empty places with computer players (otherwise cancel if not full)</label>
   <div className="flex gap-2 sm:col-span-2"><Button data-testid="save-tournament" disabled={busy}>{d?'Save changes':'Create tournament'}</Button>{d&&<Button type="button" variant="outline" onClick={()=>setEditing(null)}>Stop editing</Button>}</div>
  </form>
  {message&&<p role="status" className="mt-4 text-sm">{message}</p>}
  <p className="mt-2 text-xs text-muted-foreground">Entering a tournament is always free. Seats are given at the start time by the server; if too few people registered, computers fill the empty places or the tournament is cancelled, as set above.</p>
  <h2 className="my-6 font-bold">Tournaments · {rows.length}</h2>
  {list.isError&&<p role="alert" className="text-sm text-destructive">Tournaments are not available yet.</p>}
  {rows.map(t=>{const editable=t.status==='registration'&&Date.parse(t.starts_at)>Date.now();return <div key={t.id} data-testid="admin-tournament-row" className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 text-sm">
   <span><strong>{t.title}</strong> · {modeLabel(t.mode as Mode)} · {t.capacity} players · {t.seats_per_table} seats · prize {t.prize_coins.toLocaleString()} coins · starts {new Date(t.starts_at).toLocaleString()}</span>
   <span className="text-muted-foreground">{t.status}{t.status==='finished'&&t.winner_name?` · ${t.winner_name}`:''}{t.status==='cancelled'&&t.cancelled_reason?` · ${t.cancelled_reason}`:''} · {t.registered} registered</span>
   <span className="flex gap-2">{editable&&<Button size="sm" variant="secondary" onClick={()=>setEditing(t)}>Edit</Button>}{(t.status==='registration'||t.status==='playing')&&<Button size="sm" variant="destructive" disabled={busy} onClick={()=>doCancel(t)}>Cancel</Button>}</span>
  </div>;})}
 </div>;
}
