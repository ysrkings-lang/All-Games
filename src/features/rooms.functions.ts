import {rummyDisconnectEvents} from '@/game/liveness';import {recordRummyEvents,rummyOfflineIds} from '@/features/presence/liveness.server';import {enforceRateLimit} from '@/server/rate-limit';import {createServerFn} from '@tanstack/react-start';import {coinOutcome} from '@/features/coin-outcome.server';import {loadAiConfig} from '@/features/ai-config.server';import {aiRuntime,aiSeatsAllowed} from '@/game/ai-config';import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';import {z} from 'zod';import {RESULT_SECONDS,createMatch,matchOver,matchWinners,playerView,MODES,type Match,type Mode} from '@/game/match';import {scoreboard} from '@/game/scoreboard';import {advanceTimedTurn,applyAction} from '@/game/actions';import {matchmakingReady,validMatchCoins} from '@/game/coin-policy';import type {Json} from '@/integrations/supabase/types';
/** If this table belongs to a tournament, record its winner now (no-op otherwise). */
async function tournamentFinished(roomId:string){const {tournamentOnMatchFinished}=await import('./tournaments.server');await tournamentOnMatchFinished(roomId);}
import type {SupabaseClient} from '@supabase/supabase-js';
import {prizeQuote,CHIP_WAIT_SECONDS} from '@/features/virtual-coins/policy';
import {seededRandom} from '@/game/chatter';
import {seatNames} from '@/game/names';
import type {ChipSessionData,SessionRow} from '@/features/virtual-coins/types';
import {planStart} from '@/game/friends-room';
const roomInput=z.object({id:z.string().uuid()});
export const joinRoom=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({code:z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/).or(z.literal('')),kind:z.enum(['friends','online']),mode:z.number().int().refine(m=>MODES.includes(m as Mode),'Choose a game mode.'),capacity:z.union([z.literal(2),z.literal(4),z.literal(6)]),coins:z.number().refine(validMatchCoins,'Choose one of the table levels.').default(100),speed:z.union([z.literal(30),z.literal(60)]).default(30)}).parse(v)).handler(async ({context,data})=>{
 enforceRateLimit('join',context.userId,10,60_000);
 const profile=await context.supabase.from('profiles').select('id').eq('id',context.userId).single();if(profile.error)throw new Error('Create your player profile first by visiting the lobby.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');await (supabaseAdmin as unknown as SupabaseClient).rpc('expire_idle_rooms'); // closes friends rooms idle for 30 minutes (their codes stop working); harmless if migration 0019 is not applied yet
 const r=await supabaseAdmin.rpc('join_social_table',{uid:context.userId,room_code:data.code,room_kind:data.kind,deal_mode:data.mode,seats:data.capacity,coins:data.coins,speed:data.speed});
 if(r.error||!r.data){const m=r.error?.message??'Unable to join room.';throw new Error(/Insufficient coins/.test(m)?(data.code?'You need more coins for this table.':`Need ${data.coins.toLocaleString('en-US')} coins`):m);}return r.data;
});
export const roomData=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>roomInput.parse(v)).handler(async ({context,data})=>{
 const membership=await context.supabase.from('room_players').select('seat').eq('room_id',data.id).eq('user_id',context.userId).single();if(membership.error||!membership.data)throw new Error('You are not in this room.');
 const seat=membership.data.seat;const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const aiCfg=await loadAiConfig(supabaseAdmin as unknown as SupabaseClient);
 const limits=await context.supabase.from('player_session_limits').select('*').eq('user_id',context.userId).maybeSingle();
 const restriction=await context.supabase.from('player_restrictions').select('suspended').eq('user_id',context.userId).maybeSingle();
 if(restriction.data?.suspended)throw new Error('Your account is suspended. Contact the administrator.');
 for(let attempt=0;attempt<3;attempt++){
 const [roomResult,playersResult,gameResult]=await Promise.all([context.supabase.from('rooms').select('*').eq('id',data.id).single(),context.supabase.from('room_players').select('*').eq('room_id',data.id).order('seat'),supabaseAdmin.from('game_state').select('state').eq('room_id',data.id).maybeSingle()]);
 for(const r of [roomResult,playersResult,gameResult])if(r.error)throw new Error(r.error.message);
 const room=roomResult.data;if(!room)throw new Error('Room not found.');const players=playersResult.data??[];let match=gameResult.data?.state as unknown as Match|null;
 // Chip table (migration 0021): starts by itself when full or after 20 seconds, open seats go to computer players. Tolerates a missing table (migration not applied yet).
 const chipRes=await (supabaseAdmin as unknown as SupabaseClient).from('virtual_sessions').select('*').eq('room_id',room.id).maybeSingle();
 const chipRow=chipRes.error?null:(chipRes.data as SessionRow|null);
 if(chipRow&&!match&&room.status==='waiting'&&chipRow.status==='reserved'&&(players.length>=room.capacity||Date.now()-new Date(room.created_at).getTime()>=CHIP_WAIT_SECONDS*1000)){
 const plan=planStart(players.map(p=>p.display_name),room.capacity,true,seededRandom(room.id));
 match=createMatch(plan.names,room.mode as Mode,room.turn_seconds as 30|60,RESULT_SECONDS);match.table.players=match.table.players.map((p,i)=>({...p,bot:plan.bots[i]??false}));if(plan.bots.some(Boolean))match.table.ai=aiRuntime(aiCfg);
 const commit=await supabaseAdmin.rpc('commit_rummy_state',{rid:room.id,expected:room.version,payload:JSON.parse(JSON.stringify(match)) as Json,room_status:'playing'});if(commit.error)throw new Error(commit.error.message);continue;
 }
 let chip:ChipSessionData|null=null;
 if(chipRow){const entries=await (supabaseAdmin as unknown as SupabaseClient).from('virtual_reservations').select('amount').eq('room_id',room.id).neq('status','released');chip={...chipRow,quote:prizeQuote(((entries.data??[]) as {amount:number}[]).map(e=>e.amount)),startsAt:new Date(room.created_at).getTime()+CHIP_WAIT_SECONDS*1000};}
 const tournament=await (supabaseAdmin as unknown as SupabaseClient).from('tournament_matches').select('room_id,entries').eq('room_id',room.id).maybeSingle();
 if(!match&&room.status!=='finished'&&(room.kind==='online'||tournament.data&&!tournament.data.entries&&players.length===2)){
 // Online table: waits for people (the admin sets how long), then the admin's limits decide how many computers may join. Tournament tables never get computers.
 const tm=Boolean(tournament.data);const aiN=tm?0:aiSeatsAllowed(aiCfg,players.length,room.capacity);
 if(tm?players.length===2:(players.length>=room.capacity||(Date.now()-new Date(room.created_at).getTime()>=aiCfg.waitSeconds*1000&&players.length+aiN>=2))){
 const humanNames=players.map(p=>p.display_name);const aiNames=seatNames(aiN,humanNames,seededRandom(room.id));
 match=createMatch([...humanNames,...aiNames],room.mode as Mode,room.turn_seconds as 30|60,RESULT_SECONDS);match.table.players=match.table.players.map((p,i)=>({...p,bot:i>=humanNames.length}));if(aiN>0)match.table.ai=aiRuntime(aiCfg);
 const commit=await supabaseAdmin.rpc('commit_rummy_state',{rid:room.id,expected:room.version,payload:JSON.parse(JSON.stringify(match)) as Json,room_status:'playing'});if(commit.error)throw new Error(commit.error.message);continue;
 }}
 if(match&&room.status!=='finished'){let advanced=advanceTimedTurn(match,Date.now());if(advanced!==match&&!match.table.players[match.table.turn]?.bot){const offline=await rummyOfflineIds(room.id);if(offline.size)advanced=advanceTimedTurn(match,Date.now(),{offline});}if(advanced!==match){const commit=await supabaseAdmin.rpc('commit_rummy_state',{rid:room.id,expected:room.version,payload:JSON.parse(JSON.stringify(advanced)) as Json,room_status:matchOver(advanced)?'finished':'playing'});if(commit.error)throw new Error(commit.error.message);if(commit.data){const ev=rummyDisconnectEvents(match,advanced);if(ev.length)await recordRummyEvents(room.id,ev);}if(commit.data&&matchOver(advanced)){await tournamentFinished(room.id);await coinOutcome(room.id,advanced,context.userId);}continue;}}
 const chat=await context.supabase.from('room_messages').select('id,display_name,body,created_at,user_id').eq('room_id',data.id).order('created_at',{ascending:false}).limit(30);
 await supabaseAdmin.from('player_session_history').update({last_seen_at:new Date().toISOString()}).eq('room_id',data.id).eq('user_id',context.userId).is('ended_at',null).lt('last_seen_at',new Date(Date.now()-30000).toISOString());
 const coins=match?await coinOutcome(room.id,match,context.userId):null;
 return {room,players,seat,coins,match:match?playerView(match,seat):null,scoreboard:match?scoreboard(match):[],serverNow:Date.now(),reminderMinutes:limits.data?.reminder_minutes??30,chat:(chat.data??[]).reverse(),chip,waitSeconds:aiCfg.waitSeconds,aiSeats:room.kind==='online'?aiSeatsAllowed(aiCfg,players.length,room.capacity):0,aiNames:room.kind==='online'?seatNames(aiSeatsAllowed(aiCfg,players.length,room.capacity),players.map(p=>p.display_name),seededRandom(room.id)):[]};
 }
 throw new Error('Room updated. Please retry.');
});
export const startRoom=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({id:z.string().uuid(),fillBots:z.boolean().optional()}).parse(v)).handler(async ({context,data})=>{
 const r=await context.supabase.from('rooms').select('*').eq('id',data.id).single();if(r.error||!r.data||r.data.host_id!==context.userId)throw new Error('Only the host can start.');if(r.data.status!=='waiting')return true;
 const players=await context.supabase.from('room_players').select('*').eq('room_id',data.id).order('seat');if(players.error)throw new Error(players.error.message);
 // Only people who joined play, unless the host chose to fill the empty seats with computer players (they take the last seats).
 // Admin settings for the computers: read now and copied into the match, so later changes never reach a running game.
 const {supabaseAdmin:aiAdmin}=await import('@/integrations/supabase/client.server');const aiCfg=await loadAiConfig(aiAdmin as unknown as SupabaseClient);const humanNames=(players.data??[]).map(p=>p.display_name);const aiAllowed=aiSeatsAllowed(aiCfg,humanNames.length,r.data.capacity);
 if(data.fillBots===true&&humanNames.length+aiAllowed<2)throw new Error(!aiCfg.enabled?'Computer players are switched off right now. Wait for another player.':humanNames.length<aiCfg.minHumans?'More players are needed before computer players can join.':'Wait for another player.');
 const plan=planStart(humanNames,r.data.capacity,data.fillBots===true,Math.random,aiAllowed);
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');{const chip=await (supabaseAdmin as unknown as SupabaseClient).from('virtual_sessions').select('room_id').eq('room_id',data.id).maybeSingle();if(chip.data)throw new Error('A chip table starts by itself.');}const match=createMatch(plan.names,r.data.mode as Mode,r.data.turn_seconds as 30|60,RESULT_SECONDS);match.table.players=match.table.players.map((p,i)=>({...p,bot:plan.bots[i]??false}));
 const commit=await supabaseAdmin.rpc('commit_rummy_state',{rid:data.id,expected:r.data.version,payload:JSON.parse(JSON.stringify(match)) as Json,room_status:'playing'});if(commit.error)throw new Error(commit.error.message);if(!commit.data)throw new Error('Room changed. Retry.');return true;
});

export const roomAction=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({id:z.string().uuid(),version:z.number().int().min(0),action:z.object({type:z.enum(['draw','discard','declare','drop','next','show','arrange']),cardId:z.string().max(40).optional(),from:z.enum(['deck','discard']).optional(),groups:z.array(z.array(z.string().max(40)).max(14)).max(14).optional()})}).parse(v)).handler(async ({context,data})=>{
 enforceRateLimit('action',context.userId,10,1_000);
 const member=await context.supabase.from('room_players').select('seat').eq('room_id',data.id).eq('user_id',context.userId).single();if(member.error||!member.data)throw new Error('Not a room member.');const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 // While hands are being shown, every player saves a draft and submits at the same time. Those two actions do not depend on whose turn it is,
 // so they use the latest stored version (and retry if another player's save landed first) instead of the version the browser last saw.
 // Every other action still needs the exact version the player saw: stale or concurrent moves cannot overwrite a newer turn.
 const concurrent=data.action.type==='show'||data.action.type==='arrange';
 for(let attempt=0;attempt<(concurrent?4:1);attempt++){
 const game=await supabaseAdmin.from('game_state').select('*').eq('room_id',data.id).single();if(game.error||!game.data)throw new Error('Game not started.');if(!concurrent&&game.data.version!==data.version)throw new Error('The table changed. Try again.');
 const roomRow=await supabaseAdmin.from('rooms').select('status').eq('id',data.id).single();if(roomRow.data?.status==='finished')throw new Error('This table has been closed.');
 const match=game.data.state as unknown as Match;
 const action={type:data.action.type,...(data.action.cardId?{cardId:data.action.cardId}:{}),...(data.action.from?{from:data.action.from}:{}),...(data.action.groups?{groups:data.action.groups}:{})};
 const next=applyAction(match,member.data.seat,action);
 const commit=await supabaseAdmin.rpc('commit_rummy_state',{rid:data.id,expected:game.data.version,payload:JSON.parse(JSON.stringify(next)) as Json,room_status:matchOver(next)?'finished':'playing'});if(commit.error)throw new Error(commit.error.message);
 if(commit.data&&matchOver(next))await tournamentFinished(data.id); // a tournament table: advance the bracket at once
 // Fraud rule 4 (migration 0037, quiet until applied): the FIRST action of a turn (the draw) is never made by a person within 300 ms of the turn starting.
 if(commit.data&&action.type==='draw'&&match.table.turn===member.data.seat){const ms=Date.now()-(match.deadline-(match.turnSeconds??30)*1000);if(ms>=0&&ms<300){const {recordEvent}=await import('@/features/analytics/session.server');void recordEvent(supabaseAdmin as never,{user_id:context.userId,event:'fast_move',game:'rummy',meta:{ms:Math.round(ms)}});}}
 if(commit.data)return {match:playerView(next,member.data.seat),scoreboard:scoreboard(next),version:game.data.version+1,serverNow:Date.now(),status:matchOver(next)?'finished':'playing',coins:await coinOutcome(data.id,next,context.userId)};
 }
 throw new Error('Another move completed first. Refreshing the table.');
});


// Leaving removes the seat from this match; social coins never represent cash.
export const leaveRoom=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>roomInput.parse(v)).handler(async ({context,data})=>{
 const member=await context.supabase.from('room_players').select('seat').eq('room_id',data.id).eq('user_id',context.userId).single();if(member.error||!member.data)throw new Error('Not a room member.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const chip=await (supabaseAdmin as unknown as SupabaseClient).from('virtual_sessions').select('room_id').eq('room_id',data.id).maybeSingle();if(chip.error)throw new Error('Could not verify the table type.');if(chip.data)throw new Error('This is a chip table. Use its Leave button on the table so your entry is handled correctly.');
 // A room that has not started: just leave it. Seats close up and, if the host left, the next player becomes host (migration 0019).
 const started=await supabaseAdmin.from('game_state').select('room_id').eq('room_id',data.id).maybeSingle();
 if(!started.error&&!started.data){const left=await (supabaseAdmin as unknown as SupabaseClient).rpc('leave_waiting_room',{uid:context.userId,rid:data.id});if(left.error){if(left.error.code==='PGRST202'||left.error.code==='42883')return {charged:0};throw new Error('Could not leave the room.');}if(left.data!=='started')return {charged:0};}
 for(let attempt=0;attempt<3;attempt++){
  const [game,room]=await Promise.all([supabaseAdmin.from('game_state').select('*').eq('room_id',data.id).maybeSingle(),supabaseAdmin.from('rooms').select('match_coins,status').eq('id',data.id).single()]);
  if(game.error||room.error||!room.data)throw new Error('Could not leave the table.');
  if(!game.data)return {charged:0};
  if(room.data.status==='finished')return {charged:0};
  const match=game.data.state as unknown as Match;const me=match.table.players[member.data.seat];
  if(matchOver(match)||!me||(match.left??[]).includes(me.id))return {charged:0};
  const next=applyAction(match,member.data.seat,{type:'forfeit'});
  const commit=await supabaseAdmin.rpc('commit_rummy_state',{rid:data.id,expected:game.data.version,payload:JSON.parse(JSON.stringify(next)) as Json,room_status:matchOver(next)?'finished':'playing'});
  if(commit.error)throw new Error(commit.error.message);if(!commit.data)continue;
  if(matchOver(next)){await tournamentFinished(data.id);await coinOutcome(data.id,next,context.userId);}
  return {charged:0};
 }
 throw new Error('The table is busy. Try again.');
});
export const sendChat=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({id:z.string().uuid(),body:z.string().trim().min(1).max(200)}).parse(v)).handler(async ({context,data})=>{
 enforceRateLimit('chat',context.userId,5,10_000);
 const member=await context.supabase.from('room_players').select('display_name').eq('room_id',data.id).eq('user_id',context.userId).single();if(member.error||!member.data)throw new Error('Not a room member.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const {filterChat}=await import('@/features/social/chat.server');const r=await supabaseAdmin.from('room_messages').insert({room_id:data.id,user_id:context.userId,display_name:member.data.display_name,body:await filterChat(data.body)});if(r.error)throw new Error('Message not sent.');return true;
});
