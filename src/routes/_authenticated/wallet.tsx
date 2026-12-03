import {createFileRoute,Link} from '@tanstack/react-router';
import {useSuspenseQuery} from '@tanstack/react-query';
import {accountOptions} from '@/features/account-query';
import {AccountShell} from '@/features/AccountShell';
import {pageHead} from '@/features/meta';
import {Button} from '@/components/ui/button';
import {Coins,History} from 'lucide-react';
import {VirtualWalletPanel} from '@/components/wallet/VirtualWalletPanel';
import {virtualWalletOptions} from '@/features/virtual-coins/wallet-query';
import {CHIP_TABLES_OPEN} from '@/features/virtual-coins/flag';
export const Route=createFileRoute('/_authenticated/wallet')({head:()=>pageHead('Virtual coins','Your JSK Rummy coin balance and activity.'),loader:async({context})=>{await Promise.all([context.queryClient.ensureQueryData(accountOptions),...(CHIP_TABLES_OPEN?[context.queryClient.ensureQueryData(virtualWalletOptions)]:[])]);},component:Wallet});
function Wallet(){const {data}=useSuspenseQuery(accountOptions);return <AccountShell title="Virtual coins" coins={data.coins}><div className="border-b border-border pb-8"><p className="text-sm text-muted-foreground">VIRTUAL COIN BALANCE</p><p className="mt-3 flex items-center gap-3 text-4xl font-extrabold"><Coins className="text-gold"/>{data.coins.toLocaleString()}</p><p className="mt-4 text-sm text-muted-foreground">Coins are used to sit at JSK Rummy tables. Add more with a recharge plan.</p><Button asChild className="mt-5"><Link to="/deposit">Deposit</Link></Button></div>{CHIP_TABLES_OPEN&&<VirtualWalletPanel/>}<Button asChild className="mt-8" variant="secondary"><Link to="/transactions"><History/>Virtual coin transactions</Link></Button><h2 className="mb-4 mt-8 font-bold">Recent activity</h2>{data.ledger.map(r=><div key={r.id} className="flex justify-between gap-4 border-t border-border py-4"><div><p>{r.reason}</p><p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</p></div><strong className={r.amount>=0?'text-success':'text-destructive'}>{r.amount>0?'+':''}{r.amount.toLocaleString()}</strong></div>)}</AccountShell>;}
