import {Link} from '@tanstack/react-router';
import {useSuspenseQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Coins,ArrowDownToLine,ArrowUpFromLine,Gift,History,Play} from 'lucide-react';
import {virtualWalletOptions} from '@/features/virtual-coins/wallet-query';
import {moveVirtualCoins} from '@/features/virtual-coins/wallet.functions';
export function VirtualWalletPanel(){
 const {data}=useSuspenseQuery(virtualWalletOptions);const move=useServerFn(moveVirtualCoins);const query=useQueryClient();
 const [amount,setAmount]=useState(100);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [pending,setPending]=useState<{id:string;action:'fund'|'return'|'bonus_to_game';amount:number}|null>(null);
 async function run(action:'fund'|'return'|'bonus_to_game'){
 const operation=pending&&pending.action===action&&pending.amount===amount?pending:{id:crypto.randomUUID(),action,amount};setPending(operation);setBusy(true);setMessage('');
 try{await move({data:{id:operation.id,operation:{action,amount}}});setPending(null);await Promise.all([query.invalidateQueries({queryKey:['virtual-wallet']}),query.invalidateQueries({queryKey:['account']}),query.invalidateQueries({queryKey:['coin-statements']})]);setMessage('Wallet movement recorded.');}catch(e){setMessage(e instanceof Error?e.message:'Unable to move coins. Retry the same action.');}finally{setBusy(false);}
 }
 const valid=Number.isInteger(amount)&&amount>0&&amount<=1000000;
 if(!data.available)return null;
 return <section className="mt-8 border-t border-border pt-7" aria-labelledby="virtual-wallet-heading"><h2 id="virtual-wallet-heading" className="font-display text-xl font-bold text-gold">Chip session wallets</h2><div className="my-6 grid grid-cols-2 gap-5 sm:grid-cols-4">{[['Main Wallet',data.main],['Game Wallet',data.game],['Bonus Wallet',data.bonus],['Reserved',data.reserved]].map(([label,value])=><div key={label}><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-bold">{Number(value).toLocaleString()}</p></div>)}</div><p className="mb-5 text-sm text-muted-foreground">Game Wallet and Bonus Wallet coins are used only for chip tables. Main Wallet is your normal balance. No transfers between players.</p><div className="flex flex-wrap items-end gap-3"><div><Label htmlFor="wallet-amount">Coins</Label><Input id="wallet-amount" type="number" min={1} max={1000000} value={Number.isNaN(amount)?'':amount} onChange={e=>setAmount(e.target.valueAsNumber)} className="mt-2 w-36"/></div><Button disabled={busy||!valid||amount>data.main} onClick={()=>run('fund')}><ArrowDownToLine/>Fund Game Wallet</Button><Button variant="secondary" disabled={busy||!valid||amount>data.game} onClick={()=>run('return')}><ArrowUpFromLine/>Return unused coins</Button><Button variant="outline" disabled={busy||!valid||amount>data.bonus} onClick={()=>run('bonus_to_game')}><Gift/>Use bonus coins</Button></div><p className="mt-3 text-xs text-muted-foreground">Reserved entry coins cannot be returned. Bonus coins are awarded by an administrator.</p><div className="mt-6 flex flex-wrap gap-3"><Button asChild><Link to="/chip-lobby"><Play/>Virtual chip tables</Link></Button><Button variant="outline" asChild><Link to="/coin-statements"><History/>Coin statements</Link></Button></div>{data.active.map(s=><Button asChild key={s.room_id} variant="secondary" className="mt-4 mr-3"><Link to="/room/$roomId" params={{roomId:s.room_id}}><Coins/>Rejoin · {s.amount} chips reserved</Link></Button>)}{message&&<p role="status" className="mt-4 text-sm">{message}</p>}</section>;
}
