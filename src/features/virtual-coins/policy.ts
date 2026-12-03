export const ENTRY_TIERS = [5,10,20,50,100,200,500,1000,1500,2000] as const;
export function prizeQuote(contributions: number[]) {
 if (contributions.some(n=>!Number.isSafeInteger(n)||n<0)) throw new Error('Invalid contribution');
 const pool=contributions.reduce((a,b)=>a+b,0);
 if (!Number.isSafeInteger(pool)) throw new Error('Pool too large');
 const allocation=Math.floor(pool/10);
 return {pool,allocation,prize:pool-allocation};
}
export function prizeShares(prize:number,winners:number){
 if(!Number.isSafeInteger(prize)||prize<0||!Number.isInteger(winners)||winners<1)throw new Error('Invalid prize');
 return Array.from({length:winners},(_,i)=>Math.floor(prize/winners)+(i<prize%winners?1:0));
}
/** A chip table starts when full, or after this many seconds with open seats given to computer players. */
export const CHIP_WAIT_SECONDS = 20;
