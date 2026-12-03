import {createServerFn} from '@tanstack/react-start';
import type {SupabaseClient} from '@supabase/supabase-js';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {z} from 'zod';
import {settingsProblems} from '@/game/tournament';

const loose=(c:unknown)=>c as SupabaseClient;
async function requireAdmin(context:{supabase:any;userId:string}){const role=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error||!role.data)throw new Error('Admin access required.');}

/** One tournament as a player sees it. Other people appear only by their table alias; no user ids are sent. */
export interface TournamentView {
 id:string;title:string;mode:number;capacity:number;seats_per_table:number;turn_seconds:number;starts_at:string|null;registration_closes_at:string|null;
 prize_coins:number;status:string;winner_name:string|null;finished_at:string|null;cancelled_reason:string|null;fill_with_computers:boolean;registered:number;
 me:{registered:boolean;entryStatus:string|null;tableRoomId:string|null};
 rounds:Array<{round:number;tables:Array<{slot:number;winnerEntryId:string|null;players:Array<{entryId:string;name:string;computer:boolean;mine:boolean}>}>}>;
}

export const tournamentData=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 // Runs the scheduler first: starts tournaments whose time has come and moves running tables forward (see tournaments.server.ts).
 const {tournamentTick}=await import('./tournaments.server');await tournamentTick();
 const [tournaments,entries,matches]=await Promise.all([context.supabase.from('social_tournaments').select('*').order('created_at',{ascending:false}).limit(100),context.supabase.from('tournament_entries').select('*').eq('user_id',context.userId),context.supabase.from('tournament_matches').select('*').or(`player_a.eq.${context.userId},player_b.eq.${context.userId}`).order('round')]);
 for(const r of [tournaments,entries,matches])if(r.error)throw new Error('Could not load tournaments.');
 const all=(tournaments.data??[]) as unknown as Array<Record<string,unknown>&{id:string;v2?:boolean}>;
 // New-style (scheduled) tournaments: the whole bracket, from the server (aliases only).
 const ids=all.filter(t=>t.v2).map(t=>t.id);
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const admin=loose(supabaseAdmin);
 const [allEntries,allMatches]=ids.length?await Promise.all([admin.from('tournament_entries').select('id,tournament_id,user_id,alias,bot_name,status').in('tournament_id',ids),admin.from('tournament_matches').select('tournament_id,round,slot,room_id,entries,winner_entry').in('tournament_id',ids).not('entries','is',null).order('round').order('slot')]):[{data:[],error:null},{data:[],error:null}];
 type E={id:string;tournament_id:string;user_id:string|null;alias:string;bot_name:string|null;status:string};type M={tournament_id:string;round:number;slot:number;room_id:string;entries:string[];winner_entry:string|null};
 const eRows=(allEntries.data??[]) as E[];const mRows=(allMatches.data??[]) as M[];
 const scheduled:TournamentView[]=all.filter(t=>t.v2).map(t=>{
  const es=eRows.filter(e=>e.tournament_id===t.id);const mine=es.find(e=>e.user_id===context.userId);const ms=mRows.filter(m=>m.tournament_id===t.id);
  const byId=new Map(es.map(e=>[e.id,e]));
  const myTable=mine&&mine.status!=='Eliminated'?ms.find(m=>!m.winner_entry&&m.entries.includes(mine.id)):undefined;
  const rounds=[...new Set(ms.map(m=>m.round))].map(round=>({round,tables:ms.filter(m=>m.round===round).map(m=>({slot:m.slot,winnerEntryId:m.winner_entry,players:m.entries.map(id=>{const e=byId.get(id);return {entryId:id,name:e?.alias??'Player',computer:e?.user_id==null,mine:e?.user_id===context.userId};})}))}));
  return {id:t.id,title:String(t['title']),mode:Number(t['mode']),capacity:Number(t['capacity']),seats_per_table:Number(t['seats_per_table']),turn_seconds:Number(t['turn_seconds']),starts_at:(t['starts_at'] as string|null)??null,registration_closes_at:(t['registration_closes_at'] as string|null)??null,prize_coins:Number(t['prize_coins']),status:String(t['status']),winner_name:(t['winner_name'] as string|null)??null,finished_at:(t['finished_at'] as string|null)??null,cancelled_reason:(t['cancelled_reason'] as string|null)??null,fill_with_computers:Boolean(t['fill_with_computers']),registered:es.filter(e=>e.user_id!=null).length,me:{registered:!!mine,entryStatus:mine?.status??null,tableRoomId:myTable?.room_id??null},rounds};
 });
 const legacy=(tournaments.data??[]).filter(t=>!(t as unknown as {v2?:boolean}).v2);
 return {tournaments:legacy,entries:entries.data??[],matches:matches.data??[],scheduled,userId:context.userId,now:Date.now()};
});

// Old tournaments (made by players before the admin-run ones) can still be joined, started and entered; nobody can create one any more.
const tournamentInput=z.discriminatedUnion('action',[
 z.object({action:z.enum(['join','start']),id:z.string().uuid()}),
 z.object({action:z.literal('enter'),id:z.string().uuid(),room_id:z.string().uuid()}),
]);
export type TournamentInput=z.infer<typeof tournamentInput>;
export const tournamentAction=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>tournamentInput.parse(v)).handler(async({context,data})=>{const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const r=await supabaseAdmin.rpc('tournament_action',{uid:context.userId,payload:JSON.parse(JSON.stringify(data))});if(r.error||!r.data)throw new Error(r.error?.message??'Could not update tournament.');return r.data;});

/** Register for / leave a scheduled tournament (only while registration is open). Nothing is ever charged. */
export const tournamentRegistration=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({id:z.string().uuid(),register:z.boolean()}).parse(v)).handler(async({context,data})=>{
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const r=await loose(supabaseAdmin).rpc(data.register?'tournament_register':'tournament_unregister',{uid:context.userId,tid:data.id});
 if(r.error)throw new Error(r.error.message);return true;
});

// ---------- Admin ----------
const settingsInput=z.object({
 id:z.string().uuid().optional(),title:z.string(),mode:z.number(),capacity:z.number(),seats_per_table:z.number(),turn_seconds:z.number(),
 starts_at:z.string(),registration_closes_at:z.string().nullable().optional(),prize_coins:z.number(),fill_with_computers:z.boolean(),
}).strict(); // .strict(): any extra field (for example an "entry fee") is refused

export const adminTournaments=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 await requireAdmin(context);
 const {tournamentTick}=await import('./tournaments.server');await tournamentTick();
 const r=await context.supabase.from('social_tournaments').select('*').order('created_at',{ascending:false}).limit(100);if(r.error)throw new Error('Could not load tournaments.');
 const rows=((r.data??[]) as unknown as Array<Record<string,unknown>&{id:string;v2?:boolean}>).filter(t=>t.v2);
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const counts=rows.length?await loose(supabaseAdmin).from('tournament_entries').select('tournament_id,user_id').in('tournament_id',rows.map(t=>t.id)):{data:[]};
 const n=new Map<string,number>();for(const e of ((counts.data??[]) as Array<{tournament_id:string;user_id:string|null}>))if(e.user_id)n.set(e.tournament_id,(n.get(e.tournament_id)??0)+1);
 return rows.map(t=>({...t,registered:n.get(t.id)??0}));
});

export const adminTournamentSave=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>settingsInput.parse(v)).handler(async({context,data})=>{
 await requireAdmin(context);
 const problems=settingsProblems(data as unknown as Record<string,unknown>);if(problems.length)throw new Error(problems[0]);
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const payload={...data,starts_at:new Date(data.starts_at).toISOString(),registration_closes_at:data.registration_closes_at?new Date(data.registration_closes_at).toISOString():null};
 const r=await loose(supabaseAdmin).rpc('tournament_admin_save',{actor:context.userId,payload});
 if(r.error)throw new Error(r.error.message);return r.data as string;
});

export const adminTournamentCancel=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({id:z.string().uuid(),reason:z.string().trim().min(5).max(200)}).parse(v)).handler(async({context,data})=>{
 await requireAdmin(context);
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const r=await loose(supabaseAdmin).rpc('tournament_admin_cancel',{actor:context.userId,tid:data.id,reason:data.reason});
 if(r.error)throw new Error(r.error.message);return true;
});
