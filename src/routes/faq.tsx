import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getSitePage } from '@/features/admin/settings.functions';
import { pageHead } from '@/features/meta';

export const Route = createFileRoute('/faq')({ head: () => pageHead('FAQ', 'Answers to common questions about JSK Gaming.'), component: Faq });
function Faq() {
  const fn = useServerFn(getSitePage); const q = useQuery({ queryKey: ['page', 'faq'], queryFn: () => fn({ data: { page: 'faq' } }) });
  const items = (q.data?.value ?? []) as { q: string; a: string }[];
  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-background px-5 py-10 text-foreground" data-testid="faq-page">
      <Link to="/" className="inline-flex min-h-11 items-center text-sm text-primary">← JSK Gaming</Link><h1 className="mt-3 text-3xl font-bold">Frequently asked questions</h1>
      <div className="mt-6 space-y-5">{items.map((x, i) => <section key={i}><h2 className="font-semibold">{x.q}</h2><p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{x.a}</p></section>)}{q.data && !items.length && <p className="text-sm text-muted-foreground">No questions have been added yet. You can ask us on the <Link to="/help" className="text-primary">Help page</Link>.</p>}</div>
    </main>
  );
}
