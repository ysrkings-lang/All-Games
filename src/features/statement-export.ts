import type {resultStatements} from './results.functions';
import {modeLabel,type Mode} from '@/game/match';
type StatementData=Awaited<ReturnType<typeof resultStatements>>;
export function csvCell(value:string|number){const text=String(value);return `"${/^[=+@\-\t\r]/.test(text)?'\u0027':''}${text.replaceAll('"','""')}"`;}
export function statementCsv(data:StatementData){
 const headers=['Game ID','Completed (UTC)','Mode','Alias','Players','Result','Deal scores','Total penalty','Wins','Position','Virtual coins','Duration (seconds)'];
 return [headers.map(csvCell).join(','),...data.statements.map(s=>[s.room_id,s.completed_at,modeLabel(s.mode as Mode),s.alias,s.player_count,s.result,data.deals.filter(d=>d.room_id===s.room_id).map(d=>`${d.round}:${d.score}`).join('; '),s.total_points,s.wins,s.position,s.coin_movement,s.duration_seconds].map(csvCell).join(','))].join('\r\n');
}
export function downloadCsv(data:StatementData){const url=URL.createObjectURL(new Blob(['\uFEFF'+statementCsv(data)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='JSK-Rummy-statement.csv';a.click();URL.revokeObjectURL(url);}
export async function downloadPdf(data:StatementData){
 const {jsPDF}=await import('jspdf');const doc=new jsPDF();let y=20;doc.setFontSize(18);doc.text('JSK Rummy - Game Statement',14,y);y+=10;doc.setFontSize(10);doc.text('Virtual coins only. No cash value. Times shown in UTC.',14,y);y+=12;
 for(const s of data.statements){const lines=[`Game: ${s.room_id}`,`${s.completed_at} | ${modeLabel(s.mode as Mode)} | ${s.player_count} players`,`${s.alias} | ${s.result} | Position ${s.position}`,`Penalty: ${s.total_points} | Wins: ${s.wins} | Coins: ${s.coin_movement} | Duration: ${s.duration_seconds}s`,`Deals: ${data.deals.filter(d=>d.room_id===s.room_id).map(d=>`${d.round}: ${d.score}`).join(', ')}`];
 for(const line of lines){const wrapped: string[]=doc.splitTextToSize(line,180);for(const l of wrapped){if(y>275){doc.addPage();y=20;}doc.text(l,14,y);y+=6;}}y+=6;
 }doc.save('JSK-Rummy-statement.pdf');
}