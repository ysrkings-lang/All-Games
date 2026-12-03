import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** The player's permanent customer ID with a Copy button. Shows nothing special if the ID is not there yet. */
export function CustomerId({ id, className }: { id: string | null; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard can be blocked; the ID is on screen anyway */
    }
  }
  return (
    <div className={className ?? 'flex flex-wrap items-center gap-2'}>
      <span className="text-sm text-muted-foreground">Customer ID</span>
      <code data-testid="customer-id" className="rounded bg-card px-2 py-1 text-base font-bold tracking-wide">{id ?? '—'}</code>
      {id && (
        <Button type="button" data-testid="copy-customer-id" variant="outline" size="sm" onClick={copy} aria-label="Copy customer ID">
          {copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy'}
        </Button>
      )}
    </div>
  );
}
