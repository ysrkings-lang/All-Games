import {createServerFn} from '@tanstack/react-start';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {z} from 'zod';
import {MODES,matchOver,type Match,type Mode} from '@/game/match';
import {applyAction} from '@/game/actions';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Json} from '@/integrations/supabase/types';
import {ENTRY_TIERS} from './policy';
import {CHIP_TABLES_OPEN} from './flag';
const roomInput=z.object({id:z.string().uuid()});
export const enterChipSession=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({chips:z.number().refine(n=>ENTRY_TIERS.some(t=>t===n)),mode:z.number().refine(n=>MODES.includes(n as Mode)),seats:z.union([z.literal(2),z.literal(4),z.literal(6)]),speed:z.union([z.literal(30),z.literal(60)])}).parse(v)).handler(async({context,data})=>{
 if(!CHIP_TABLES_OPEN)throw new Error('Chip tables are not open yet.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const r=await (supabaseAdmin as unknown as SupabaseClient).rpc('join_virtual_session',{uid:context.userId,chips:data.chips,game_mode:data.mode,seats:data.seats,speed:data.speed});
 if(r.error||!r.data)throw new Error(r.error?.message??'Unable to reserve entry.');return r.data;
});
export const leaveChipSession=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>roomInput.parse(v)).handler(async({context,data})=>{
 const member=await context.supabase.from('room_players').select('seat').eq('room_id',data.id).eq('user_id',context.userId).single();
 const session=await (context.supabase as unknown as SupabaseClient).from('virtual_sessions').select('status').eq('room_id',data.id).single();
 if(member.error||!member.data||session.error)throw new Error('Not a chip session member.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 for(let attempt=0;attempt<3;attempt++){
 const game=await supabaseAdmin.from('game_state').select('*').eq('room_id',data.id).maybeSingle();if(game.error)throw new Error('Unable to leave session.');
 if(!game.data){const r=await (supabaseAdmin as unknown as SupabaseClient).rpc('cancel_virtual_session',{actor:context.userId,rid:data.id});if(r.error)throw new Error(r.error.message);return {saved:true};}
 const match=game.data.state as unknown as Match;const me=match.table.players[member.data.seat];if(!me||matchOver(match)||(match.left??[]).includes(me.id))return {saved:true};
 // Preserve the existing grouping window; the session reservation stays locked until its verified result.
 if(match.table.phase==='over'&&!match.settled)return {saved:true};
 const next=applyAction(match,member.data.seat,{type:'forfeit'});
 const commit=await supabaseAdmin.rpc('commit_rummy_state',{rid:data.id,expected:game.data.version,payload:JSON.parse(JSON.stringify(next)) as Json,room_status:matchOver(next)?'finished':'playing'});
 if(commit.error)throw new Error('Unable to record session exit.');if(commit.data)return {saved:true};
 }
 throw new Error('Session changed. Try again.');
});
