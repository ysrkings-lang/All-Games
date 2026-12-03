import type { ReactNode } from "react";
export function RecordTable({ headings, rows, empty = "No records yet." }: { headings: string[]; rows: ReactNode[][]; empty?: string }) {
  return <div className="max-w-full overflow-x-auto border-y border-border"><table className="w-full text-left text-sm">
    <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{headings.map(h => <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-border">{rows.length ? rows.map((r, i) => <tr key={i}>{r.map((cell, j) => <td key={j} className="max-w-80 px-4 py-3 align-top break-words">{cell}</td>)}</tr>) : <tr><td colSpan={headings.length} className="py-10 text-center text-muted-foreground">{empty}</td></tr>}</tbody>
  </table></div>;
}
export function Metric({ label, value }: { label: string; value: ReactNode }) {
  return <div className="border-l-2 border-primary/40 pl-4 py-2"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-display text-2xl font-semibold text-primary">{value}</p></div>;
}
export const dateText = (value: string) => new Date(value).toLocaleString();
