import {it,expect} from 'vitest';
import {csvCell,statementCsv} from './statement-export';
it('exports verified scores, alias and virtual coin movements',()=>{
 const csv=statementCsv({statements:[{room_id:'game-1',user_id:'private-id',alias:'Tiger_7294',mode:101,player_count:4,result:'Won',total_points:35,wins:2,position:1,duration_seconds:300,coin_movement:0,completed_at:'2026-11-26T10:00:00Z'}],deals:[{room_id:'game-1',user_id:'private-id',alias:'Tiger_7294',mode:101,round:1,score:35,total_points:35,wins:0,winner:false,recorded_at:'2026-11-26T10:00:00Z'}],truncated:false});
 expect(csv).toContain('"Tiger_7294"');expect(csv).toContain('"1:35"');expect(csv).not.toContain('private-id');
});
it('prevents CSV formula injection and escapes quotes',()=>{expect(csvCell('=SUM(A1)')).toBe('"\u0027=SUM(A1)"');expect(csvCell('Tiger"12')).toBe('"Tiger""12"');});