import {createServerFn} from '@tanstack/react-start';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {z} from 'zod';

const range=z.object({from:z.string().datetime(),to:z.string().datetime()}).refine(d=>d.from<=d.to,'Choose a valid date range.');
export const resultStatements=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>range.parse(v)).handler(async({context,data})=>{
 const r=await context.supabase.from('game_result_statements').select('*').eq('user_id',context.userId).gte('completed_at',data.from).lte('completed_at',data.to).order('completed_at',{ascending:false}).limit(2000);
 if(r.error)throw new Error('Could not load your statements.');
 const ids=(r.data??[]).map(s=>s.room_id);
 if(!ids.length)return {statements:r.data??[],deals:[],truncated:false};
 const deals=await context.supabase.from('deal_score_history').select('*').eq('user_id',context.userId).in('room_id',ids).order('round');
 if(deals.error)throw new Error('Could not load deal scores.');
 return {statements:r.data??[],deals:deals.data??[],truncated:(r.data?.length??0)===2000};
});
export const playerDashboard=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const [alias,results,sessions,limits,played,won,lost]=await Promise.all([
  context.supabase.from('player_aliases').select('alias').eq('user_id',context.userId).maybeSingle(),
  context.supabase.from('game_result_statements').select('*').eq('user_id',context.userId).order('completed_at',{ascending:false}).limit(10),
  context.supabase.from('player_session_history').select('*').eq('user_id',context.userId).order('started_at',{ascending:false}).limit(20),
  context.supabase.from('player_session_limits').select('*').eq('user_id',context.userId).maybeSingle(),
  context.supabase.from('game_result_statements').select('room_id',{count:'exact',head:true}).eq('user_id',context.userId),
  context.supabase.from('game_result_statements').select('room_id',{count:'exact',head:true}).eq('user_id',context.userId).eq('result','Won'),
  context.supabase.from('game_result_statements').select('room_id',{count:'exact',head:true}).eq('user_id',context.userId).neq('result','Won'),
 ]);
 for(const r of [alias,results,sessions,limits,played,won,lost])if(r.error)throw new Error('Could not load your game dashboard.');
 return {playerId:context.userId,alias:alias.data?.alias??'Assigned on first table',results:results.data??[],sessions:sessions.data??[],limits:limits.data,played:played.count??0,won:won.count??0,lost:lost.count??0};
});
export const saveSessionLimits=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({daily_minutes:z.number().int().min(5).max(720),reminder_minutes:z.number().int().min(5).max(120),breakMinutes:z.union([z.literal(0),z.literal(15),z.literal(60),z.literal(1440)])}).parse(v)).handler(async({context,data})=>{
 const current=await context.supabase.from('player_session_limits').select('break_until').eq('user_id',context.userId).maybeSingle();
 const oldBreak=current.data?.break_until;
 const newBreak=data.breakMinutes?new Date(Date.now()+data.breakMinutes*60000).toISOString():null;
 const until=oldBreak&&Date.parse(oldBreak)>Date.now()&&(!newBreak||oldBreak>newBreak)?oldBreak:newBreak;
 const r=await context.supabase.from('player_session_limits').upsert({user_id:context.userId,daily_minutes:data.daily_minutes,reminder_minutes:data.reminder_minutes,break_until:until});
 if(r.error)throw new Error('Could not save session limits.');return true;
});
export const operationalData=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const role=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error||!role.data)throw new Error('Admin access required.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const [tables,results,sessions,restrictions]=await Promise.all([
 supabaseAdmin.from('rooms').select('id,code,mode,capacity,status,turn_seconds,created_at').in('status',['waiting','playing']).order('created_at',{ascending:false}).limit(100),
 context.supabase.from('game_result_statements').select('*').order('completed_at',{ascending:false}).limit(200),
 context.supabase.from('player_session_history').select('*').is('ended_at',null).gte('last_seen_at',new Date(Date.now()-60000).toISOString()).limit(100),
 context.supabase.from('player_restrictions').select('*'),
 ]);for(const r of [tables,results,sessions,restrictions])if(r.error)throw new Error('Could not load game operations.');
 return {tables:tables.data??[],results:results.data??[],sessions:sessions.data??[],restrictions:restrictions.data??[]};
});
export const operationalAction=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.discriminatedUnion('action',[
 z.object({action:z.literal('suspend'),user_id:z.string().uuid(),suspended:z.boolean(),reason:z.string().trim().min(5).max(200)}),
 z.object({action:z.literal('countdown'),seconds:z.number().int().min(3).max(30)}),
 z.object({action:z.literal('close_table'),room_id:z.string().uuid(),reason:z.string().trim().min(5).max(200)}),
]).parse(v)).handler(async({context,data})=>{
 const role=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error||!role.data)throw new Error('Admin access required.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 if(data.action==='close_table'){
  // Force close: only the room status changes (to the existing 'finished' value). No coins move; the audit row is written right after.
  const room=await supabaseAdmin.from('rooms').select('id,code,status,mode,capacity').eq('id',data.room_id).maybeSingle();
  if(room.error)throw new Error('Could not load the table.');
  if(!room.data)throw new Error('Table not found.');
  if(room.data.status==='finished')throw new Error('This table is already finished.');
  // A chip table: give every reserved entry back first (idempotent), so no chips stay locked behind a closed room.
  const released=await (supabaseAdmin as unknown as import('@supabase/supabase-js').SupabaseClient).rpc('admin_release_virtual_session',{actor:context.userId,rid:data.room_id});
  if(released.error&&released.error.code!=='PGRST202'&&released.error.code!=='42883')throw new Error('Could not release the reserved chips: '+released.error.message);
  const closed=await supabaseAdmin.from('rooms').update({status:'finished'}).eq('id',data.room_id).in('status',['waiting','playing']).select('id');
  if(closed.error)throw new Error('Could not close the table.');
  if(!closed.data?.length)throw new Error('The table just changed state. Refresh and try again.');
  const audit=await supabaseAdmin.from('admin_audit').insert({admin_id:context.userId,action:'social_close_table',details:{action:'close_table',room_id:room.data.id,code:room.data.code,previous_status:room.data.status,mode:room.data.mode,capacity:room.data.capacity,reason:data.reason}});
  if(audit.error)throw new Error(`The table was closed, but its audit entry could not be saved: ${audit.error.message}`);
  return true;
 }
 const r=await supabaseAdmin.rpc('manage_social_operations',{actor:context.userId,payload:JSON.parse(JSON.stringify(data))});
 if(r.error)throw new Error(r.error.message);return true;
});