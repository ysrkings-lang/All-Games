import {queryOptions} from '@tanstack/react-query';
import {virtualWallet} from './wallet.functions';
import {coinStatements,virtualAdminReports} from './report.functions';
export const virtualWalletOptions=queryOptions({queryKey:['virtual-wallet'],queryFn:()=>virtualWallet()});
export const coinStatementOptions=(page:number,from?:string,to?:string,userId?:string)=>queryOptions({queryKey:['coin-statements',page,from,to,userId],queryFn:()=>coinStatements({data:{page,...(from?{from}:{}),...(to?{to}:{}),...(userId?{userId}:{})}})});
export const virtualAdminOptions=(page:number)=>queryOptions({queryKey:['virtual-admin',page],queryFn:()=>virtualAdminReports({data:{page}})});
