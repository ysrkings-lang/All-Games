// Server only. Free coins at the end of a match (migration 0027): shared by the room functions and the background worker.
import type {SupabaseClient} from '@supabase/supabase-js';
import {coinStakesApply} from '@/game/social-policy';
import {amountsByPlayer} from '@/game/coin-settlement';
import {matchOver,matchWinners,type Match} from '@/game/match';
/** Free coins at the end of a match (migration 0027): losers pay the table level, the winner is paid. Repeating the call changes nothing. Returns what this player won or lost. */
export async function coinOutcome(roomId:string,match:Match,userId:string):Promise<{delta:number;balance:number;amounts?:Record<string,number>}|null>{
 if(!coinStakesApply()||!matchOver(match))return null; // RUMMY_COIN_STAKES is off: matches are played, no coins move
 try{
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const admin=supabaseAdmin as unknown as SupabaseClient;
  const winners=new Set(matchWinners(match));
  const args={rid:roomId,winner_seats:match.table.players.flatMap((p,i)=>winners.has(p.id)?[i]:[]),seat_count:match.table.players.length,dropped_seats:match.table.players.flatMap((p,i)=>p.dropped&&!p.left&&!(match.left??[]).includes(p.id)?[i]:[])};
  // the computers' names by seat go with it: the database writes the separate AI ledger in the same transaction (migration 0045); without 0045 the older call still works
  let settled=await admin.rpc('settle_rummy_coins',{...args,ai_names:match.table.players.map(p=>p.bot?p.name:'')});
  if(settled.error&&/ai_names|function/i.test(settled.error.message))settled=await admin.rpc('settle_rummy_coins',args);
  if(settled.error)return null; // for example migration 0027 is not applied yet: the game itself carries on
  const deltas=(settled.data??{}) as Record<string,number>;
  const wallet=await admin.from('wallets').select('coins').eq('user_id',userId).maybeSingle();
  // every person's amount, straight from what the database settled (nothing is worked out here), keyed by the table's player id (seat -> person via room_players);
  // computers are not in this record, and if the seats cannot be read the screens fall back to the viewer's own amount.
  const seats=await admin.from('room_players').select('seat,user_id').eq('room_id',roomId);
  const rows=(seats.data??[]) as {seat:number;user_id:string}[];
  const amounts:Record<string,number>|undefined=seats.error?undefined:amountsByPlayer(match.table.players,rows,deltas);
  return {delta:Number(deltas[userId]??0),...(amounts?{amounts}:{}),balance:Number((wallet.data as {coins?:number}|null)?.coins??0)};
 }catch{return null;}
}
