// Pure: response-time statistics per server function (kept in the memory of the web process).
export interface FnStat { name: string; calls: number; errors: number; p50: number; p95: number; max: number; lastAt: number }
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)); // nearest rank
  return sorted[i]!;
}
export function createStats(maxSamples = 500, maxFunctions = 300, clock: () => number = Date.now) {
  const fns = new Map<string, { samples: number[]; calls: number; errors: number; lastAt: number }>();
  return {
    record(name: string, ms: number, ok: boolean) {
      let f = fns.get(name);
      if (!f) { if (fns.size >= maxFunctions) return; f = { samples: [], calls: 0, errors: 0, lastAt: 0 }; fns.set(name, f); }
      f.calls++; if (!ok) f.errors++; f.lastAt = clock();
      f.samples.push(Math.max(0, Math.round(ms))); if (f.samples.length > maxSamples) f.samples.shift();
    },
    snapshot(): FnStat[] {
      return [...fns.entries()].map(([name, f]) => { const s = [...f.samples].sort((a, b) => a - b); return { name, calls: f.calls, errors: f.errors, p50: percentile(s, 50), p95: percentile(s, 95), max: s[s.length - 1] ?? 0, lastAt: f.lastAt }; })
        .sort((a, b) => b.p95 - a.p95);
    },
    size: () => fns.size,
  };
}
