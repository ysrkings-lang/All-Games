import {createFileRoute} from '@tanstack/react-router';
import {queryOptions,useSuspenseQuery} from '@tanstack/react-query';
import {createServerFn} from '@tanstack/react-start';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {AccountShell} from '@/features/AccountShell';
import {pageHead} from '@/features/meta';
const transactions=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{const r=await context.supabase.from('coin_ledger').select('*').eq('user_id',context.userId).order('created_at',{ascending:false}).limit(1000);if(r.error)throw new Error('Could not load virtual coin transactions.');return r.data??[];});
const options=queryOptions({queryKey:['transactions'],queryFn:()=>transactions()});
export const Route=createFileRoute('/_authenticated/transactions')({head:()=>pageHead('Virtual coin transactions','Your private JSK coin activity.'),loader:({context})=>context.queryClient.ensureQueryData(options),component:Transactions});
function Transactions(){const {data}=useSuspenseQuery(options);return <AccountShell title="Virtual coin transactions"><p className="mb-6 text-sm text-muted-foreground">Virtual coins have no cash value and cannot be withdrawn.</p>{!data.length?<p>No coin activity yet.</p>:data.map(r=><div key={r.id} className="flex justify-between gap-4 border-t border-border py-4"><div><p>{r.reason}</p><p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</p></div><strong className={r.amount>=0?'text-success':'text-destructive'}>{r.amount>0?'+':''}{r.amount.toLocaleString()}</strong></div>)}{data.length===1000&&<p className="text-muted-foreground">Latest 1,000 transactions.</p>}</AccountShell>;}