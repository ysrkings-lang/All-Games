// Pure helpers for the admin Audit tab: turns raw admin_audit rows into readable lines.
export interface AuditRow { id: string; admin_id: string; action: string; details: unknown; created_at: string }
export interface AuditView { id: string; admin: string; action: string; actionLabel: string; target: string | null; reason: string | null; at: string }

function record(details: unknown): Record<string, unknown> {
  return details && typeof details === 'object' && !Array.isArray(details) ? (details as Record<string, unknown>) : {};
}
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The player an entry is about: details.user_id (operations), details.target (coin adjustments) or details.friend_id. */
export function auditTargetId(details: unknown): string | null {
  const d = record(details);
  return text(d['user_id']) ?? text(d['target']) ?? text(d['friend_id']);
}
/** The reason / note an admin typed, when there is one. */
export function auditReason(details: unknown): string | null {
  const d = record(details);
  return text(d['reason']) ?? text(d['note']);
}
const shortId = (id: string) => id.slice(0, 8);

export function auditView(row: AuditRow, names: Record<string, string>): AuditView {
  const d = record(row.details);
  const targetId = auditTargetId(row.details);
  const code = text(d['code']);
  const target = targetId ? (names[targetId] ?? shortId(targetId)) : code ? `Table ${code}` : null;
  return {
    id: row.id,
    admin: names[row.admin_id] ?? shortId(row.admin_id),
    action: row.action,
    actionLabel: row.action.replaceAll('_', ' '),
    target,
    reason: auditReason(row.details),
    at: row.created_at,
  };
}
/** Distinct actions present in the rows, for the filter dropdown. */
export function auditActions(rows: Pick<AuditRow, 'action'>[]): string[] {
  return [...new Set(rows.map((r) => r.action))].sort();
}
/** Every profile id worth looking up a name for: the acting admin and the target player. */
export function auditNameIds(rows: Pick<AuditRow, 'admin_id' | 'details'>[]): string[] {
  const ids = new Set<string>();
  for (const r of rows) {
    ids.add(r.admin_id);
    const t = auditTargetId(r.details);
    if (t) ids.add(t);
  }
  return [...ids];
}
