// Background-worker core (pure, no database): runs each task when it is due; one task failing never stops the others or the loop.
export interface Task {
  name: string;
  /** Run again at least this many ms after the last start. */
  everyMs: number;
  /** After an error, wait this long before trying again (default: everyMs). Stops a missing permission from filling the log. */
  onErrorDelayMs?: number;
  /** Checked before every run: false = nothing to do right now, skip quietly (no log, no run). */
  shouldRun?: () => Promise<boolean>;
  run: () => Promise<void>;
}
/** True when `iso` (a timestamp) is not older than the window (default 5 minutes). */
export function isRecent(iso: string | null | undefined, nowMs: number, windowMs = 5 * 60_000): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && nowMs - t <= windowMs;
}
/** One short log line: no stack, nothing that looks like a key or a token, at most 160 characters. */
export function safeMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(/\s+/g, ' ').replace(/[A-Za-z0-9_\-.]{40,}/g, '…').slice(0, 160);
}
/** Called after every run of a task (ok or failed; an idle skip is not a run). */
export type RunHook = (name: string, ok: boolean, message: string | null, at: number) => void;
export function createScheduler(tasks: Task[], log: (line: string) => void, clock: () => number = Date.now, onRun?: RunHook) {
  const nextAt = new Map<string, number>();
  const busy = new Set<string>();
  const lastLogged = new Map<string, { msg: string; at: number }>();
  return {
    /** Starts every task that is due and waits for them. Never throws. */
    async tick(): Promise<void> {
      const now = clock();
      await Promise.all(
        tasks
          .filter((t) => !busy.has(t.name) && now >= (nextAt.get(t.name) ?? 0))
          .map(async (t) => {
            busy.add(t.name);
            nextAt.set(t.name, now + t.everyMs);
            try {
              if (t.shouldRun && !(await t.shouldRun())) return; // idle: skipped without a log line
              await t.run();
              try { onRun?.(t.name, true, null, now); } catch { /* a hook must not stop the loop */ }
            } catch (e) {
              const msg = safeMessage(e);
              try { onRun?.(t.name, false, msg, now); } catch { /* ignore */ }
              nextAt.set(t.name, now + (t.onErrorDelayMs ?? t.everyMs));
              const prev = lastLogged.get(t.name);
              if (!prev || prev.msg !== msg || now - prev.at >= 60_000) { // the same error is logged at most once a minute
                lastLogged.set(t.name, { msg, at: now });
                try { log(`[worker] ${t.name} failed: ${msg}`); } catch { /* logging must not crash the loop */ }
              }
            } finally {
              busy.delete(t.name);
            }
          }),
      );
    },
  };
}
