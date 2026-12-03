// Pure alert rules for the worker (no network, no database). The worker feeds in what it saw; this says which messages to send.
export const ALERT = { taskFailStreak: 5, errorsInWindow: 50, errorWindowMs: 10 * 60_000, siteFailChecks: 2, cooldownMs: 30 * 60_000 } as const;
export interface AlertInput { taskStreaks: Record<string, number>; siteFailStreak: number; errorsLast10Min: number }
export interface AlertState { sent: Record<string, number>; siteDown: boolean }
export const newAlertState = (): AlertState => ({ sent: {}, siteDown: false });
/** Which alert messages are due now. The same alert is not repeated within 30 minutes; a recovered site sends one "back up" message. */
export function evaluateAlerts(input: AlertInput, state: AlertState, now: number): { messages: string[]; state: AlertState } {
  const messages: string[] = []; const sent = { ...state.sent }; let siteDown = state.siteDown;
  const due = (key: string) => now - (sent[key] ?? -Infinity) >= ALERT.cooldownMs;
  const fire = (key: string, text: string) => { if (due(key)) { sent[key] = now; messages.push(text); } };
  if (input.siteFailStreak >= ALERT.siteFailChecks) { fire('site', '🔴 JSK: the site health check is failing.'); siteDown = true; }
  else if (input.siteFailStreak === 0 && siteDown) { messages.push('🟢 JSK: the site health check is OK again.'); siteDown = false; delete sent['site']; }
  for (const [task, n] of Object.entries(input.taskStreaks)) if (n >= ALERT.taskFailStreak) fire(`task:${task}`, `🟠 JSK worker: task "${task}" failed ${n} times in a row.`);
  if (input.errorsLast10Min > ALERT.errorsInWindow) fire('errors', `🟠 JSK: ${input.errorsLast10Min} server errors in the last 10 minutes.`);
  return { messages, state: { sent, siteDown } };
}
/** Tracks consecutive failures per task from the scheduler's results. */
export function createRunTracker() {
  const t = new Map<string, { runs: number; fails: number; streak: number; lastRunAt: number; lastOkAt: number | null; lastError: string | null }>();
  return {
    record(name: string, ok: boolean, msg: string | null, at: number) {
      const r = t.get(name) ?? { runs: 0, fails: 0, streak: 0, lastRunAt: 0, lastOkAt: null, lastError: null };
      r.runs++; r.lastRunAt = at; if (ok) { r.streak = 0; r.lastOkAt = at; r.lastError = null; } else { r.fails++; r.streak++; r.lastError = msg; }
      t.set(name, r);
    },
    streaks: (): Record<string, number> => Object.fromEntries([...t.entries()].map(([k, v]) => [k, v.streak])),
    rows: () => [...t.entries()].map(([task, v]) => ({ task, ...v })),
  };
}
