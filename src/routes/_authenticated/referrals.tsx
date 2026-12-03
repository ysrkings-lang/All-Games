import {createFileRoute} from '@tanstack/react-router';
import {useSuspenseQuery} from '@tanstack/react-query';
import {useState} from 'react';
import {accountOptions} from '@/features/account-query';
import {AccountShell} from '@/features/AccountShell';
import {pageHead} from '@/features/meta';
import {Button} from '@/components/ui/button';
import {Copy,Share2} from 'lucide-react';
export const Route=createFileRoute('/_authenticated/referrals')({head:()=>pageHead('Invite friends','Invite friends to free-to-play JSK Rummy social tables.'),loader:({context})=>context.queryClient.ensureQueryData(accountOptions),component:Referrals});
function Referrals(){const {data}=useSuspenseQuery(accountOptions);const [message,setMessage]=useState('');const link=()=>`${window.location.origin}/?ref=${data.profile.referral_code}`;return <AccountShell title="Invite friends" coins={data.coins}><p className="text-muted-foreground">Play together on free social tables. Cash referral rewards and bank payouts are disabled.</p><div className="my-6 flex flex-wrap items-center gap-3"><strong className="font-mono text-xl">{data.profile.referral_code}</strong><Button variant="outline" size="icon" aria-label="Copy invite link" title="Copy invite link" onClick={async()=>{try{await navigator.clipboard.writeText(link());setMessage('Invite link copied.');}catch{setMessage(link());}}}><Copy/></Button><Button variant="secondary" onClick={()=>window.open(`https://wa.me/?text=${encodeURIComponent(`Join me on JSK Rummy: ${link()}`)}`,'_blank','noopener,noreferrer')}><Share2/>WhatsApp</Button></div><p>{data.referrals.length} friends invited</p>{message&&<p role="status" className="mt-5 text-sm">{message}</p>}</AccountShell>;}
