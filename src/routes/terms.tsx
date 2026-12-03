import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getSitePage } from '@/features/admin/settings.functions';
import { pageHead } from '@/features/meta';

export const Route = createFileRoute('/terms')({ head: () => pageHead('Terms and conditions', 'Terms and conditions of JSK Gaming.'), component: Page });
function Page() {
  const fn = useServerFn(getSitePage); const q = useQuery({ queryKey: ['page', 'terms'], queryFn: () => fn({ data: { page: 'terms' } }) });
  const text = String((q.data?.value as { text?: string } | undefined)?.text ?? '');
  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-background px-5 py-10 text-foreground" data-testid="terms-page">
      <Link to="/" className="inline-flex min-h-11 items-center text-sm text-primary">← JSK Gaming</Link><h1 className="mt-3 text-3xl font-bold">Terms and conditions</h1>
      <div className="mt-6 whitespace-pre-line text-sm leading-6 text-muted-foreground">{text || 'This page has not been written yet.'}</div>
    </main>
  );
}
