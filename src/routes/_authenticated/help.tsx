import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { createSupportTicket, mySupportThread, mySupportTickets, replyToMyTicket } from '@/features/admin/support.functions';
import { pageHead } from '@/features/meta';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const Route = createFileRoute('/_authenticated/help')({ head: () => pageHead('Help', 'Ask JSK Gaming support a question and read the answers.'), component: Help });
const sel = 'h-10 w-full rounded-md border border-input bg-background px-2 text-sm';
const when = (s: string) => new Date(s).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function Help() {
  const create = useServerFn(createSupportTicket); const list = useServerFn(mySupportTickets); const thread = useServerFn(mySupportThread); const reply = useServerFn(replyToMyTicket); const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  const mine = useQuery({ queryKey: ['help', 'tickets'], queryFn: () => list(), refetchInterval: 20_000 });
  const t = useQuery({ queryKey: ['help', 'thread', open], queryFn: () => thread({ data: { id: open! } }), enabled: !!open, refetchInterval: 15_000 });
  async function run(work: () => Promise<string>) { setBusy(true); setMsg(null); try { setMsg({ ok: true, t: await work() }); await qc.invalidateQueries({ queryKey: ['help'] }); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Something went wrong.' }); } finally { setBusy(false); } }
  function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    void run(async () => { const r = await create({ data: { subject: String(f.get('subject')), category: f.get('category') as any, body: String(f.get('body')) } }); form.reset(); setOpen(r.id); return 'Your ticket was sent. We will reply here.'; });
  }
  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-background px-5 py-8 text-foreground" data-testid="help-page">
      <Link to="/" className="inline-flex min-h-11 items-center text-sm text-primary">← JSK Gaming</Link>
      <h1 className="mt-3 text-2xl font-bold">Help</h1><p className="text-sm text-muted-foreground">Ask us anything. We reply on this page. See also the <Link to="/faq" className="text-primary">FAQ</Link>.</p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-3 rounded-md border px-3 py-2 text-sm ${msg.ok ? 'border-emerald-500/50 text-emerald-400' : 'border-destructive/50 text-destructive'}`}>{msg.t}</p>}
      <form onSubmit={onCreate} className="mt-5 space-y-3 rounded-xl border p-4">
        <h2 className="font-semibold">Ask a question</h2>
        <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">Subject</span><Input name="subject" aria-label="Subject" required minLength={3} maxLength={120} /></label>
        <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">About</span><select name="category" aria-label="Category" className={sel} defaultValue="general"><option value="general">General</option><option value="payment">A payment</option><option value="game">A game</option><option value="account">My account</option><option value="dispute">A dispute</option></select></label>
        <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">Your message</span><textarea name="body" aria-label="Your message" required maxLength={4000} className="min-h-28 w-full rounded-md border border-input bg-background p-2 text-sm" /></label>
        <Button disabled={busy}>Send</Button>
      </form>
      <h2 className="mt-8 font-semibold">Your tickets</h2>
      {mine.data?.needsMigration && <p className="mt-2 text-sm text-muted-foreground">The help desk is not open yet.</p>}
      <ul className="mt-2 space-y-2">{(mine.data?.tickets ?? []).map((x: any) => <li key={x.id} className="rounded-md border p-3 text-sm" data-testid="my-ticket"><button type="button" className="font-medium text-primary hover:underline" onClick={() => setOpen(x.id)}>{x.subject}</button><span className="ml-2 text-muted-foreground">{x.status.replace('_', ' ')} · {when(x.updated_at)}</span></li>)}{mine.data && !mine.data.needsMigration && !mine.data.tickets.length && <li className="text-sm text-muted-foreground">No tickets yet.</li>}</ul>
      {open && t.data && (
        <section className="mt-5 rounded-xl border p-4" data-testid="my-thread"><h3 className="font-semibold">{t.data.ticket.subject}</h3>
          <ul className="mt-3 space-y-2">{t.data.messages.map((m: any) => <li key={m.id} className={`rounded-md border p-2 text-sm ${m.from_admin ? 'border-primary/40 bg-primary/5' : ''}`}><span className="text-xs text-muted-foreground">{m.from_admin ? 'JSK Support' : 'You'} · {when(m.created_at)}</span><br />{m.body}</li>)}</ul>
          {t.data.ticket.status !== 'closed' ? (
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const body = String(new FormData(form).get('body') ?? ''); void run(async () => { await reply({ data: { id: open, body } }); form.reset(); return 'Sent.'; }); }}><Input name="body" aria-label="Your reply" required maxLength={4000} className="h-9" /><Button disabled={busy}>Reply</Button></form>
          ) : <p className="mt-3 text-sm text-muted-foreground">This ticket is closed. Please open a new one if you still need help.</p>}
        </section>)}
    </main>
  );
}
