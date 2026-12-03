import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '–');
export const num = (n: unknown) => Number(n ?? 0).toLocaleString('en-IN');
export const th = 'px-2 py-1.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap';
export const td = 'px-2 py-1.5 text-sm align-top';
export function Card({ title, children, className, testId }: { title?: string; children: ReactNode; className?: string; testId?: string }) {
  return <section data-testid={testId} className={cn('rounded-xl border bg-card p-4', className)}>{title && <h2 className="mb-3 font-semibold">{title}</h2>}{children}</section>;
}
export function Stat({ label, value, hint, testId }: { label: string; value: ReactNode; hint?: string; testId?: string }) {
  return <div data-testid={testId} className="rounded-xl border bg-card p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>{hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}</div>;
}
export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'ok'; children: ReactNode }) {
  return <p role={kind === 'error' ? 'alert' : 'status'} className={cn('rounded-md border px-3 py-2 text-sm', kind === 'error' && 'border-destructive/50 text-destructive', kind === 'ok' && 'border-emerald-500/50 text-emerald-400')}>{children}</p>;
}
export function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="mt-3 flex items-center gap-3 text-sm"><Button size="sm" variant="outline" disabled={page <= 0} onClick={() => onPage(page - 1)}>Previous</Button><span>Page {page + 1} of {pages} · {num(total)} total</span><Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</Button></div>;
}
/** A small accessible bar chart (two series) drawn with plain SVG. */
export function BarChart({ days, series }: { days: string[]; series: { name: string; color: string; values: number[] }[] }) {
  const max = Math.max(1, ...series.flatMap((s) => s.values)); const w = 560, h = 160, pad = 24; const slot = (w - pad) / days.length;
  return (
    <figure>
      <svg viewBox={`0 0 ${w} ${h + 22}`} role="img" aria-label={`Last 7 days: ${series.map((s) => `${s.name} ${s.values.join(', ')}`).join('; ')}`} className="w-full">
        {[0, 0.5, 1].map((f) => <line key={f} x1={pad} x2={w} y1={h - f * (h - 10)} y2={h - f * (h - 10)} stroke="currentColor" strokeOpacity="0.12" />)}
        {days.map((d, i) => series.map((s, k) => { const v = s.values[i] ?? 0; const bw = (slot - 8) / series.length; const bh = (v / max) * (h - 10); return <rect key={`${d}${k}`} x={pad + i * slot + 4 + k * bw} y={h - bh} width={Math.max(2, bw - 2)} height={bh} fill={s.color} rx="2"><title>{`${s.name} ${d}: ${v}`}</title></rect>; }))}
        {days.map((d, i) => <text key={d} x={pad + i * slot + slot / 2} y={h + 14} fontSize="10" textAnchor="middle" fill="currentColor" fillOpacity="0.7">{d.slice(5)}</text>)}
        <text x={2} y={12} fontSize="10" fill="currentColor" fillOpacity="0.7">{max}</text>
      </svg>
      <figcaption className="mt-1 flex gap-4 text-xs text-muted-foreground">{series.map((s) => <span key={s.name} className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>)}</figcaption>
    </figure>
  );
}
