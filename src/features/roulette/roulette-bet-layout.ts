import type { RouletteBetType } from "./roulette-engine";
export type InsideMode = "straight" | "split" | "street" | "corner" | "six_line";
export function insideBetOptions(type: InsideMode): number[][] {
 if(type==="straight")return Array.from({length:37},(_,i)=>[i]);
 if(type==="split")return [[0,1],[0,2],[0,3],...Array.from({length:36},(_,i)=>i+1).flatMap(n=>[...((n-1)%3<2?[[n,n+1]]:[]),...(n<=33?[[n,n+3]]:[])])];
 if(type==="street")return [[0,1,2],[0,2,3],...Array.from({length:12},(_,i)=>[i*3+1,i*3+2,i*3+3])];
 if(type==="corner")return [[0,1,2,3],...Array.from({length:11},(_,i)=>i*3+1).flatMap(a=>[[a,a+1,a+3,a+4],[a+1,a+2,a+4,a+5]])];
 return Array.from({length:11},(_,i)=>Array.from({length:6},(_,j)=>i*3+j+1));
}
export function insideBetLabel(type: RouletteBetType,numbers:number[]) { return type==="straight"?`Straight #${numbers[0]}`:`${type.replace("_"," ")} ${numbers.join("/")}`; }
