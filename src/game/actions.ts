import { botTurn,botThinkMs,declare,discard,draw,drop,finishShow,forfeit,saveDraft,submitShow,SHOW_SECONDS,type Table } from './table';
import { isPool,matchOver,nextDeal,settleMatch,type Match } from './match';
import { RUMMY_GRACE_MS } from './liveness';
export interface GameAction { type:'draw'|'discard'|'declare'|'drop'|'next'|'forfeit'|'show'|'arrange';cardId?:string;from?:'deck'|'discard';groups?:string[][] }
/** Any move by a person resets their count of missed turns. */
export function applyAction(m:Match,seat:number,action:GameAction):Match {
 const next=applyActionNow(m,seat,action);const id=m.table.players[seat]?.id;
 return id&&next.missed?.[id]?{...next,missed:{...next.missed,[id]:0}}:next;
}
function applyActionNow(m:Match,seat:number,action:GameAction):Match {
 const p=m.table.players[seat];if(!p || p.bot)throw new Error('Not a human seat.');
 if(action.type==='next'){if(Date.now()<(m.nextDealAt??0))throw new Error('The result countdown is still running.');return nextDeal(m);}
 if(action.type==='forfeit'){if(matchOver(m)||(m.left??[]).includes(p.id))throw new Error('You already left.');return forfeitPlayer(m,p.id,m.table.turn===seat?Date.now()+(m.turnSeconds??30)*1000:m.deadline);}
 if(action.type==='arrange'){
  // Keeps the player's latest grouping on the server while hands are being shown. It changes nothing else (no score, no deadline).
  if(m.table.phase!=='show')throw new Error('Nobody has declared.');
  const ids=(action.groups??[]).flat();
  if(ids.length!==p.hand.length||new Set(ids).size!==ids.length||p.hand.some(c=>!ids.includes(c.id)))throw new Error('Groups must contain all your cards exactly once.');
  const byId=new Map(p.hand.map(c=>[c.id,c]));
  const draftGroups=(action.groups??[]).map(g=>g.map(id=>byId.get(id)).filter(c=>c!==undefined)).filter(g=>g.length);
  const saved=saveDraft(m.table,p.id,draftGroups);
  return saved===m.table?m:{...m,table:saved};
 }
 if(action.type==='show'){
  if(m.table.phase!=='show')throw new Error('Nobody has declared.');
  if(p.id===m.table.winner||p.dropped||p.submitted)throw new Error('You cannot show cards now.');
  const ids=(action.groups??[]).flat();
  if(ids.length!==p.hand.length||new Set(ids).size!==ids.length||p.hand.some(c=>!ids.includes(c.id)))throw new Error('Groups must contain all your cards exactly once.');
  const byId=new Map(p.hand.map(c=>[c.id,c]));
  const shownGroups=(action.groups??[]).map(g=>g.map(id=>byId.get(id)).filter(c=>c!==undefined)).filter(g=>g.length);
  return settleMatch({...m,table:submitShow(m.table,p.id,shownGroups)});
 }
 if(m.table.turn!==seat || m.table.phase==='over' || m.table.phase==='show')throw new Error('Not your turn.');
 let t=m.table;
 if(action.type==='draw') t=draw(t,p.id,action.from??'deck');
 if(action.type==='discard'){if(!action.cardId)throw new Error('Select a card.');t=discard(t,p.id,action.cardId);}
 if(action.type==='drop')t=drop(t,p.id);
 if(action.type==='declare'){
  const finish=p.hand.find(c=>c.id===action.cardId);if(!finish)throw new Error('Select your finish card.');
  const ids=(action.groups??[]).flat().filter(id=>id!==finish.id);
  const expected=p.hand.filter(c=>c.id!==finish.id).map(c=>c.id);
  if(ids.length!==13 || new Set(ids).size!==13 || expected.some(id=>!ids.includes(id)))throw new Error('Groups must contain your 13 remaining cards exactly once.');
  const byId=new Map(p.hand.map(c=>[c.id,c]));const groups=(action.groups??[]).map(g=>g.map(id=>byId.get(id)).filter(c=>c!==undefined));
  const result=declare(t,p.id,finish.id,groups);if(!result.ok)throw new Error(result.reason??'Invalid declaration.');t=result.table;
  // A wrong declaration is not an error: the declarer takes 80 points and is out of this deal (see declare()).
 }
 if(t===m.table)throw new Error('That move is not allowed.');
 return settleMatch({...m,table:t,reconnecting:null,deadline:nextDeadline(t,Date.now(),(m.turnSeconds??30)*1000)});
}
/** After a valid declaration the others get SHOW_SECONDS to show their cards; otherwise a normal turn. */
const nextDeadline=(t:Table,now:number,turnMs:number)=>now+(t.phase==='show'?SHOW_SECONDS*1000:turnMs);
/** A player leaves the match (their own choice, or too many missed turns): a full loss; the others play on. */
export function forfeitPlayer(m:Match,id:string,deadline:number):Match {
 const t=forfeit(m.table,id);const totals=isPool(m.deals)?{...m.totals,[id]:m.deals}:m.totals;
 return settleMatch({...m,table:t,totals,left:[...(m.left??[]),id],deadline});
}
/** `offline`: seat ids ("p0"...) of people whose browser has sent no heartbeat for 10 s. */
export interface TimedOptions { offline?: ReadonlySet<string>; /** Seat ids silent for 30 s or more: on their own turn they are dropped at once (the normal drop, not an auto-play). */ offlineLong?: ReadonlySet<string> }
export function advanceTimedTurn(m:Match,now:number,opts:TimedOptions={}):Match {
 if(m.table.phase==='over')return m.settled&&!matchOver(m)&&now>=(m.nextDealAt??Infinity)?nextDeal(m):m;
 if(m.table.phase==='show')return now>=m.deadline?settleMatch({...m,table:finishShow(m.table)}):m;
 const p=m.table.players[m.table.turn];if(!p)return m;
 const duration=(m.turnSeconds??30)*1000;
 if(p.bot){if(now<m.deadline-duration+botThinkMs(m.table))return m;{const t=botTurn(m.table);return settleMatch({...m,table:t,deadline:nextDeadline(t,now,duration)});}}
 // 30-second auto-drop: a person on their turn who has been disconnected for 30 s is dropped now, turn timer or not. Drop only works on the person's own turn, which is the case here.
 if(opts.offlineLong?.has(p.id)){const dropped=drop(m.table,p.id);if(dropped!==m.table)return settleMatch({...m,table:dropped,reconnecting:null,deadline:nextDeadline(dropped,now,duration)});}
 if(now<m.deadline)return m;
 // Disconnect protection: an OFFLINE person whose turn ran out gets ONE +45 s grace per match (the others see Reconnecting…); if they are still offline after it they are dropped, not auto-played.
 const offline=opts.offline?.has(p.id)??false;
 if(offline&&!(m.grace??[]).includes(p.id))return {...m,grace:[...(m.grace??[]),p.id],reconnecting:p.id,deadline:now+RUMMY_GRACE_MS};
 // Tournament tables: a person who keeps missing turns is out (until then their turns are played for them and they can come back).
 const missed={...(m.missed??{}),[p.id]:(m.missed?.[p.id]??0)+1};
 if(m.autoForfeit&&missed[p.id]!>=m.autoForfeit&&!(m.left??[]).includes(p.id))return forfeitPlayer({...m,missed},p.id,now+duration);
 // still offline after the grace: a normal drop (first drop before drawing, middle drop after: the same table rules)
 if(offline){const dropped=drop(m.table,p.id);if(dropped!==m.table)return settleMatch({...m,table:dropped,missed,reconnecting:null,deadline:nextDeadline(dropped,now,duration)});}
 let table=m.table.phase==='draw'?draw(m.table,p.id,'deck'):m.table;
 const last=table.players[table.turn]?.hand.at(-1);if(!last)return m;
 table=discard(table,p.id,last.id);return settleMatch({...m,table,missed,reconnecting:null,deadline:now+duration});
}
