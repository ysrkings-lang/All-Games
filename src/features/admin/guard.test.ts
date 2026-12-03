import { describe, expect, it } from 'vitest';
import { auditPayload, cleanTerm, isMissingObject, requireAdmin, startOfUtcDay, writeAudit } from './guard.server';

describe('requireAdmin', () => {
  const ctx = (data: unknown, error: unknown = null) => ({ userId: 'u1', supabase: { rpc: async () => ({ data, error }) } });
  it('lets an admin through', async () => { await expect(requireAdmin(ctx(true))).resolves.toBeUndefined(); });
  it('denies a normal player', async () => { await expect(requireAdmin(ctx(false))).rejects.toThrow('Admin access required.'); });
  it('denies when the role check itself fails', async () => { await expect(requireAdmin(ctx(null, { message: 'boom' }))).rejects.toThrow('Admin access required.'); });
});
describe('audit', () => {
  it('payload keeps who/what/before/after/reason and drops nothing', () => {
    expect(auditPayload({ target: 'p1', before: { a: 1 }, after: { a: 2 }, reason: 'because', extra: 5 })).toEqual({ extra: 5, target: 'p1', before: { a: 1 }, after: { a: 2 }, reason: 'because' });
    expect(auditPayload({})).toEqual({ target: null, before: null, after: null });
  });
  it('writeAudit inserts one row with the admin id and the action', async () => {
    const rows: any[] = []; const db = { from: (t: string) => ({ insert: async (r: any) => { rows.push([t, r]); return { error: null }; } }) };
    await writeAudit(db, 'admin1', 'wallet_adjust', { target: 'p1', before: 100, after: 125, reason: 'test credit' });
    expect(rows).toHaveLength(1); expect(rows[0][0]).toBe('admin_audit');
    expect(rows[0][1]).toEqual({ admin_id: 'admin1', action: 'wallet_adjust', details: { target: 'p1', before: 100, after: 125, reason: 'test credit' } });
  });
  it('writeAudit throws when the entry cannot be saved', async () => {
    const db = { from: () => ({ insert: async () => ({ error: { message: 'disk full' } }) }) };
    await expect(writeAudit(db, 'a', 'x', {})).rejects.toThrow('audit entry could not be written: disk full');
  });
});
describe('helpers', () => {
  it('startOfUtcDay', () => expect(startOfUtcDay(new Date('2026-12-02T15:30:00Z'))).toBe('2026-12-02T00:00:00.000Z'));
  it('cleanTerm removes filter characters', () => expect(cleanTerm('a,b(c)*d%e"f')).toBe('a b c  d e f'));
  it('isMissingObject', () => { expect(isMissingObject({ code: '42P01' })).toBe(true); expect(isMissingObject({ code: 'PGRST205' })).toBe(true); expect(isMissingObject({ code: '23505' })).toBe(false); expect(isMissingObject(null)).toBe(false); });
});
