import {createServerFn} from '@tanstack/react-start';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import {operation} from './schemas';
import {CHIP_TABLES_OPEN} from './flag';
export const virtualWallet=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const db=context.supabase as unknown as SupabaseClient;
 const [main,extra,tiers,active]=await Promise.all([
 db.from('wallets').select('coins').eq('user_id',context.userId).single(),
 db.from('virtual_wallets').select('*').eq('user_id',context.userId).maybeSingle(),
 db.from('virtual_entry_tiers').select('*').order('chips'),
 db.from('virtual_reservations').select('room_id,amount').eq('user_id',context.userId).eq('status','reserved'),
 ]);
 // Before migration 0021 is applied the chip tables do not exist: report "not available" instead of breaking the wallet page.
 if([extra,tiers,active].some(r=>r.error&&['42P01','PGRST205','PGRST200'].includes(r.error.code)))return {available:false,main:(main.data?.coins??0) as number,game:0,bonus:0,reserved:0,tiers:[] as {chips:number;active:boolean}[],active:[] as {room_id:string;amount:number}[]};
 for(const r of [main,extra,tiers,active])if(r.error)throw new Error('Unable to load virtual wallets.');
 return {available:true,main:(main.data?.coins??0) as number,game:(extra.data?.game_coins??0) as number,bonus:(extra.data?.bonus_coins??0) as number,reserved:(extra.data?.reserved_coins??0) as number,tiers:(tiers.data??[]) as {chips:number;active:boolean}[],active:(active.data??[]) as {room_id:string;amount:number}[]};
});
export const moveVirtualCoins=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({id:z.string().uuid(),operation}).parse(v)).handler(async({context,data})=>{
 if(!CHIP_TABLES_OPEN)throw new Error('Chip wallets are not open yet.');
 if(data.operation.action==='grant'||data.operation.action==='tier'){
 const role=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error||!role.data)throw new Error('Admin access required.');
 }
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const r=await (supabaseAdmin as unknown as SupabaseClient).rpc('virtual_wallet_operation',{actor:context.userId,operation_id:data.id,payload:data.operation});
 if(r.error)throw new Error(r.error.message);return {saved:true};
});
