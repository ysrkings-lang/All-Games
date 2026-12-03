import {createFileRoute} from '@tanstack/react-router';
import {queryOptions,useSuspenseQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {useState} from 'react';
import {playerReports,submitReport} from '@/features/reports.functions';
import {AccountShell} from '@/features/AccountShell';
import {pageHead} from '@/features/meta';
import {Button} from '@/components/ui/button';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs';
const options=queryOptions({queryKey:['reports'],queryFn:()=>playerReports()});
export const Route=createFileRoute('/_authenticated/reports')({head:()=>pageHead('Player reports','Send a private JSK Rummy complaint or game issue and view its resolution.'),loader:({context})=>context.queryClient.ensureQueryData(options),component:Reports});
function Reports(){const {data}=useSuspenseQuery(options);const send=useServerFn(submitReport);const query=useQueryClient();const [kind,setKind]=useState<'complaint'|'game_error'>('complaint');const [message,setMessage]=useState('');return <AccountShell title="Player reports"><form className="mb-8 max-w-xl space-y-4" onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;try{await send({data:{kind,body:String(new FormData(form).get('body'))}});await query.invalidateQueries({queryKey:['reports']});form.reset();setMessage('Report sent privately to the administrator.');}catch(e){setMessage(e instanceof Error?e.message:'Unable to send.');}}}><Tabs value={kind} onValueChange={v=>setKind(v==='game_error'?'game_error':'complaint')}><TabsList><TabsTrigger value="complaint">Complaint</TabsTrigger><TabsTrigger value="game_error">Game issue</TabsTrigger></TabsList></Tabs><Label htmlFor="report-body">Your report</Label><Textarea id="report-body" name="body" minLength={5} maxLength={2000} required/><Button>Send report</Button></form>{message&&<p role="status" className="mb-5 text-sm">{message}</p>}{data.map(r=><article key={r.id} className="border-t border-border py-4"><p className="text-sm text-muted-foreground">{r.kind.replace('_',' ')} · {r.status} · {new Date(r.created_at).toLocaleString()}</p><p className="mt-2 whitespace-pre-wrap break-words">{r.body}</p>{r.resolution&&<p className="mt-3 text-success">{r.resolution}</p>}</article>)}</AccountShell>;}