import {createServerFn} from '@tanstack/react-start';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import type {SupabaseClient} from '@supabase/supabase-js';
import {pageSchema} from './schemas';
import type {AuditRow,InternalRow,MovementRow,ScoreRow,SessionRow,TierRow,WalletRow} from './types';
export const coinStatements=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>pageSchema.parse(v)).handler(async({context,data})=>{
 const db=context.supabase as unknown as SupabaseClient;const uid=data.userId??context.userId;
 if(uid!==context.userId){const role=await db.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error||!role.data)throw new Error('Admin access required.');}
 let q=db.from('virtual_coin_movements').select('*',{count:'exact'}).eq('user_id',uid).order('created_at',{ascending:false}).order('id',{ascending:false});
 if(data.from)q=q.gte('created_at',data.from);if(data.to)q=q.lte('created_at',data.to);
 const r=await q.range(data.page*50,data.page*50+49);if(r.error)throw new Error('Unable to load coin statements.');
 const movements=(r.data??[]) as MovementRow[];const ids=[...new Set(movements.flatMap(m=>m.room_id?[m.room_id]:[]))];
 const sessions=ids.length?await db.from('virtual_sessions').select('*').in('room_id',ids):{data:[],error:null};
 const scores=ids.length?await db.from('game_result_statements').select('room_id,result,total_points,position').eq('user_id',uid).in('room_id',ids):{data:[],error:null};
 if(sessions.error||scores.error)throw new Error('Unable to read settlement reports.');
 return {movements,count:r.count??0,sessions:(sessions.data??[]) as SessionRow[],scores:(scores.data??[]) as ScoreRow[]};
});
export const virtualAdminReports=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>pageSchema.parse(v)).handler(async({context,data})=>{
 const db=context.supabase as unknown as SupabaseClient;
 const role=await db.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error||!role.data)throw new Error('Admin access required.');
 const [sessions,internal,movements,audit,tiers,wallets]=await Promise.all([
 db.from('virtual_sessions').select('*',{count:'exact'}).order('created_at',{ascending:false}).range(data.page*50,data.page*50+49),
 db.from('virtual_internal_allocations').select('*',{count:'exact'}).order('created_at',{ascending:false}).range(data.page*50,data.page*50+49),
 db.from('virtual_coin_movements').select('*',{count:'exact'}).order('created_at',{ascending:false}).range(data.page*50,data.page*50+49),
 db.from('admin_audit').select('*',{count:'exact'}).like('action','virtual_%').order('created_at',{ascending:false}).range(data.page*50,data.page*50+49),
 db.from('virtual_entry_tiers').select('*').order('chips'),
 db.from('virtual_wallets').select('*',{count:'exact'}).order('user_id').range(data.page*50,data.page*50+49),
 ]);
 for(const r of [sessions,internal,movements,audit,tiers,wallets])if(r.error)throw new Error('Unable to load virtual coin reports.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const reconciliation=await (supabaseAdmin as unknown as SupabaseClient).rpc('virtual_reconciliation',{actor:context.userId});
 if(reconciliation.error)throw new Error('Unable to reconcile virtual coins.');
 return {reconciliation:reconciliation.data as Record<string,number>,sessions:(sessions.data??[]) as SessionRow[],internal:(internal.data??[]) as InternalRow[],movements:(movements.data??[]) as MovementRow[],audit:(audit.data??[]) as AuditRow[],tiers:(tiers.data??[]) as TierRow[],wallets:(wallets.data??[]) as WalletRow[],counts:{sessions:sessions.count??0,internal:internal.count??0,movements:movements.count??0,audit:audit.count??0,wallets:wallets.count??0}};
});
