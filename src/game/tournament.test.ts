import {it,expect} from 'vitest';
import {nextBracketPosition,tournamentRounds} from './tournament';
it('four-player tournament has two semifinals and one final',()=>expect(tournamentRounds(4)).toEqual([2,1]));
it('eight-player tournament has four quarterfinals, two semifinals and one final',()=>expect(tournamentRounds(8)).toEqual([4,2,1]));
it('semifinal winners occupy different seats of the same final',()=>{expect(nextBracketPosition(1,0)).toEqual({round:2,slot:0,seat:0});expect(nextBracketPosition(1,1)).toEqual({round:2,slot:0,seat:1});});
import {readFileSync} from 'node:fs';
import {describe} from 'vitest';
import {MAX_PRIZE_COINS,botNames,planRounds,settingsProblems,startPlan,tableSizes} from './tournament';

describe('bracket planning (tables of 2, 4 or 6; the winner of each table moves on)',()=>{
 it('8 players on 2 seats is the classic bracket: 4 tables, 2 tables, the final',()=>expect(planRounds(8,2)).toEqual([[2,2,2,2],[2,2],[2]]));
 it('16 on 4 seats: 4 tables of 4, then the 4 winners at one table',()=>expect(planRounds(16,4)).toEqual([[4,4,4,4],[4]]));
 it('32 on 6 seats: six tables (sizes 6,6,5,5,5,5), then six winners at one table',()=>expect(planRounds(32,6)).toEqual([[6,6,5,5,5,5],[6]]));
 it('8 on 6 seats: two tables of 4, then the final of 2',()=>expect(planRounds(8,6)).toEqual([[4,4],[2]]));
 it('table sizes always add up to the players and never exceed the seats',()=>{
  for(const n of [8,16,32])for(const seats of [2,4,6]){for(const round of planRounds(n,seats)){expect(round.every(s=>s>=2&&s<=seats)).toBe(true);}expect(planRounds(n,seats)[0]!.reduce((a,b)=>a+b,0)).toBe(n);expect(planRounds(n,seats).at(-1)).toHaveLength(1);}
  expect(tableSizes(7,6)).toEqual([4,3]);
 });
});

describe('not enough players at the start time',()=>{
 it('nobody registered: cancel',()=>expect(startPlan(0,8,true)).toEqual({action:'cancel',reason:'No players registered'}));
 it('too few and computers allowed: fill the empty places',()=>expect(startPlan(2,8,true)).toEqual({action:'start',computers:6}));
 it('too few and computers not allowed: cancel',()=>expect(startPlan(5,8,false)).toEqual({action:'cancel',reason:'Not enough players'}));
 it('full: start with no computers',()=>expect(startPlan(8,8,false)).toEqual({action:'start',computers:0}));
 it('computer names are unique, even for 30 places',()=>{const names=botNames(30);expect(names).toHaveLength(30);expect(new Set(names).size).toBe(30);});
});

describe('admin settings: prize up to 100,000 coins and NO entry fee',()=>{
 const future=new Date(Date.now()+3600_000).toISOString();
 const ok={title:'Sunday cup',mode:1,capacity:8,seats_per_table:2,turn_seconds:30,starts_at:future,registration_closes_at:null,prize_coins:5000,fill_with_computers:true};
 it('accepts good settings',()=>expect(settingsProblems(ok)).toEqual([]));
 it('limits the prize to 0..100000 whole coins',()=>{
  expect(MAX_PRIZE_COINS).toBe(100000);
  expect(settingsProblems({...ok,prize_coins:100000})).toEqual([]);
  for(const bad of [100001,-1,1.5,'5000',null])expect(settingsProblems({...ok,prize_coins:bad}).join(' ')).toMatch(/prize/i);
 });
 it('refuses an entry fee (or any other unknown setting)',()=>{
  expect(settingsProblems({...ok,entry_fee:100}).join(' ')).toMatch(/Unknown setting "entry_fee"/);
  expect(settingsProblems({...ok,fee:1}).join(' ')).toMatch(/Unknown setting/);
 });
 it('checks size, seats, speed, mode, name and times',()=>{
  expect(settingsProblems({...ok,capacity:12}).join()).toMatch(/Size/);
  expect(settingsProblems({...ok,seats_per_table:3}).join()).toMatch(/Seats/);
  expect(settingsProblems({...ok,turn_seconds:10}).join()).toMatch(/speed/);
  expect(settingsProblems({...ok,mode:7}).join()).toMatch(/mode/);
  expect(settingsProblems({...ok,title:'ab'}).join()).toMatch(/name/);
  expect(settingsProblems({...ok,starts_at:new Date(Date.now()-1000).toISOString()}).join()).toMatch(/future/);
  expect(settingsProblems({...ok,registration_closes_at:new Date(Date.parse(future)+1000).toISOString()}).join()).toMatch(/close/i);
 });
});

describe('migration 0020 (needs the migration applied to be live; this checks the file)',()=>{
 const sql=readFileSync('drizzle/migrations/0020_tournaments_v2.sql','utf8');
 it('keeps the prize between 0 and 100000 and has no fee column or setting',()=>{
  expect(sql).toMatch(/CHECK \(prize_coins BETWEEN 0 AND 100000\)/);
  expect(sql).toMatch(/IF prize IS NULL OR prize < 0 OR prize > 100000/);
  expect(sql.replace(/--[^\n]*/g,'')).not.toMatch(/entry_?fee/i); // (comments may say "no entry fee"; the code must not have one)
  expect(sql).toMatch(/NOT IN \('id','title','mode','capacity','seats_per_table','turn_seconds','starts_at','registration_closes_at','prize_coins','fill_with_computers'\)/);
 });
 it('pays the prize once: one unique ledger row "tournament prize", then the wallet, then an audit row',()=>{
  expect(sql).toMatch(/'tournament prize', 'tournament-prize:' \|\| tid\) ON CONFLICT \(reference\) DO NOTHING/);
  expect(sql).toMatch(/IF FOUND THEN\s+UPDATE public\.wallets SET coins = coins \+ t\.prize_coins/);
  expect(sql).toMatch(/'tournament_prize'/);
  expect(sql).toMatch(/AND wuser IS NOT NULL/); // a computer winner gets nothing
 });
 it('audits every admin change',()=>{for(const a of ['tournament_create','tournament_edit','tournament_cancel','tournament_auto_cancel'])expect(sql).toContain(`'${a}'`);});
 it('only admins create, edit or cancel; editing is refused once the start time has passed',()=>{
  expect(sql.match(/NOT public\.has_role\(actor, 'admin'\)/g)!.length).toBe(2);
  expect(sql).toMatch(/A tournament cannot be edited once it has started/);
 });
 it('registration and leaving are only possible until registration closes',()=>{
  expect(sql.match(/now\(\) >= coalesce\(t\.registration_closes_at, t\.starts_at\)/g)!.length).toBe(2);
 });
 it('uses the same table-size rule as the app, and seats people on the server',()=>{
  expect(sql).toMatch(/tables := ceil\(n::numeric \/ t\.seats_per_table\)::integer; base := n \/ tables; extra := n % tables;/);
  expect(sql).toMatch(/INSERT INTO public\.room_players/);
 });
 it('old tournaments and idle-room expiry are not disturbed',()=>{
  expect(sql).toMatch(/IF tm\.entries IS NOT NULL THEN RETURN NEW; END IF;/);
  expect(sql).toMatch(/NOT EXISTS \(SELECT 1 FROM public\.tournament_matches tm WHERE tm\.room_id = r\.id\)/);
 });
 it('all the new functions are closed to the browser',()=>{
  for(const f of ['tournament_admin_save','tournament_admin_cancel','tournament_register','tournament_unregister','tournament_start','tournament_record_winner'])expect(sql).toContain(`'${f}(`);
  expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.%s FROM PUBLIC, anon, authenticated/);
  expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.%s TO service_role/);
 });
});

describe('no entry fee exists anywhere in the app',()=>{
 it('no tournament code mentions an entry fee field',()=>{
  const files=['src/features/tournaments.functions.ts','src/features/tournaments.server.ts','src/game/tournament.ts','src/routes/_authenticated/tournaments.tsx','src/components/admin/AdminTournaments.tsx'];
  for(const f of files)expect(readFileSync(f,'utf8'),f).not.toMatch(/entry_?fee|entryFee/i);
 });
});
