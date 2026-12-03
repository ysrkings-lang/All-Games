import {createFileRoute} from '@tanstack/react-router';
import {queryOptions,useSuspenseQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {useState} from 'react';
import {reviewReports,resolveReport} from '@/features/reports.functions';
import {AccountShell} from '@/features/AccountShell';
import {pageHead} from '@/features/meta';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
const options=queryOptions({queryKey:['admin-reports'],queryFn:()=>reviewReports()});
export const Route=createFileRoute('/_authenticated/admin-reports')({head:()=>pageHead('Report management','Review private JSK Rummy player complaints and game issues with audited resolutions.'),loader:({context})=>context.queryClient.ensureQueryData(options),errorComponent:()=> <AccountShell title="Admin access required"><p>Only administrators can review reports.</p></AccountShell>,component:AdminReports});
function AdminReports(){const {data}=useSuspenseQuery(options);const resolve=useServerFn(resolveReport);const query=useQueryClient();const [message,setMessage]=useState('');return <AccountShell title="Complaints & game issues">{message&&<p role="status">{message}</p>}{data.map(r=><article key={r.id} className="border-t border-border py-5"><p className="text-sm text-muted-foreground">{r.kind} · {r.status} · {new Date(r.created_at).toLocaleString()}</p><p className="my-3 whitespace-pre-wrap break-words">{r.body}</p>{r.status==='open'?<form className="flex flex-wrap gap-3" onSubmit={async e=>{e.preventDefault();try{await resolve({data:{id:r.id,note:String(new FormData(e.currentTarget).get('note'))}});await query.invalidateQueries({queryKey:['admin-reports']});setMessage('Resolution saved and audited.');}catch(e){setMessage(e instanceof Error?e.message:'Unable to resolve.');}}}><Input className="max-w-md" name="note" aria-label={`Resolution for ${r.id}`} minLength={5} maxLength={2000} required/><Button>Resolve</Button></form>:<p className="text-success">{r.resolution}</p>}</article>)}{!data.length&&<p>No reports yet.</p>}</AccountShell>;}