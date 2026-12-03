import { queryOptions } from '@tanstack/react-query';
import { accountData,adminData,adminPlayerLogins } from './account.functions';
import { adminLoginHistory } from './login-history.functions';
import { paymentSettings, adminPayments } from './payments.functions';
import {myWithdrawals, adminWithdrawals, withdrawInfo } from './withdrawal.functions';
/** UPI details to pay to, plus the player's last 10 deposit requests. */
export const paymentOptions=queryOptions({queryKey:['payment-settings'],queryFn:()=>paymentSettings(),staleTime:10000,
  // While an online payment is waiting for the service to confirm it, look again every 5 seconds.
  refetchInterval:(q)=>q.state.data?.orders.some(o=>o.method==='gateway'&&o.status==='pending')?5000:false});
/** Admin: payment requests (newest 100) with player names. */
export const adminPaymentsOptions=queryOptions({queryKey:['admin','payments'],queryFn:()=>adminPayments(),staleTime:5000});
export const accountOptions=queryOptions({queryKey:['account'],queryFn:()=>accountData(),staleTime:15000});
export const adminOptions=queryOptions({queryKey:['admin'],queryFn:()=>adminData(),staleTime:10000});
/** Email, sign-in method and last login for the players currently shown (looked up separately: it calls the auth admin API). */
export const adminLoginsOptions=(ids:string[])=>queryOptions({queryKey:['admin','logins',ids.join(',')],queryFn:()=>adminPlayerLogins({data:{ids}}),enabled:ids.length>0,staleTime:30000});
/** One page (50) of the admin Logins tab. */
export const loginHistoryOptions=(search:string,page:number,from:string|undefined,to:string|undefined)=>queryOptions({queryKey:['admin','login-history',search,page,from??'',to??''],queryFn:()=>adminLoginHistory({data:{search,page,...(from?{from}:{}),...(to?{to}:{})}}),staleTime:10000});
/** One page (50) of the admin Players tab, filtered on the server. Shares the ['admin'] key prefix so admin actions refresh it. */
export const adminPlayersOptions=(search:string,page:number)=>queryOptions({queryKey:['admin','players',search,page],queryFn:()=>adminData({data:{search,page}}),staleTime:10000});

/** The player's own withdrawal requests, and the admin's list. */
export const withdrawInfoOptions=queryOptions({queryKey:['withdraw-info'],queryFn:()=>withdrawInfo(),staleTime:10000});
export const myWithdrawalsOptions=queryOptions({queryKey:['withdrawals'],queryFn:()=>myWithdrawals(),staleTime:10000});
export const adminWithdrawalsOptions=queryOptions({queryKey:['admin','withdrawals'],queryFn:()=>adminWithdrawals(),staleTime:5000});
