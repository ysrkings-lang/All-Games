import {it,expect} from 'vitest';
import {virtualCsv} from './export';
it('exports actual before and after balances with the movement reference',()=>{
 const csv=virtualCsv({count:1,sessions:[],scores:[],movements:[{id:'m',user_id:'private',pocket:'game',amount:-20,balance_before:100,balance_after:80,kind:'Entry reservation',reference:'reserve:test',room_id:null,created_at:'2026-11-29T00:00:00Z'}]});
 expect(csv).toContain('"100","\'-20","80"');expect(csv).toContain('reserve:test');expect(csv).not.toContain('private');
});
