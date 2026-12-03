import {csvCell} from '@/features/statement-export';
import type {coinStatements} from './report.functions';
export type CoinStatementData=Awaited<ReturnType<typeof coinStatements>>;
export function virtualCsv(data:CoinStatementData){
 return [['Time (UTC)','Wallet','Kind','Before','Movement','After','Game','Status','Result','Penalty','Allocation','Human prize','Computer prize','Settlement reference','Movement reference'].map(csvCell).join(','),...data.movements.map(m=>{const s=data.sessions.find(s=>s.room_id===m.room_id);const score=data.scores.find(s=>s.room_id===m.room_id);return [m.created_at,m.pocket,m.kind,m.balance_before,m.amount,m.balance_after,m.room_id??'',s?.status??'completed',score?.result??'',score?.total_points??'',s?.allocation??'',s?.human_prize??'',s?.computer_prize??'',s?.settlement_reference??'',m.reference].map(csvCell).join(',');})].join('\r\n');
}
export function downloadVirtualCsv(data:CoinStatementData){const url=URL.createObjectURL(new Blob(['\uFEFF'+virtualCsv(data)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='JSK-Virtual-Coin-Statement.csv';a.click();URL.revokeObjectURL(url);}
