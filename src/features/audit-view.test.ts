import { describe, expect, it } from 'vitest';
import { auditActions, auditNameIds, auditReason, auditTargetId, auditView } from './audit-view';

const ADMIN = '11111111-1111-1111-1111-111111111111';
const PLAYER = '22222222-2222-2222-2222-222222222222';
const names = { [ADMIN]: 'Kings Admin', [PLAYER]: 'Asha' };

describe('audit view', () => {
  it('reads the target from user_id, target or friend_id', () => {
    expect(auditTargetId({ user_id: PLAYER })).toBe(PLAYER);
    expect(auditTargetId({ target: PLAYER })).toBe(PLAYER);
    expect(auditTargetId({ friend_id: PLAYER })).toBe(PLAYER);
    expect(auditTargetId({ seconds: 10 })).toBeNull();
    expect(auditTargetId(null)).toBeNull();
  });
  it('reads the reason or note and ignores blanks', () => {
    expect(auditReason({ reason: ' Free coins ' })).toBe('Free coins');
    expect(auditReason({ note: 'hello' })).toBe('hello');
    expect(auditReason({ reason: '   ' })).toBeNull();
    expect(auditReason('text')).toBeNull();
  });
  it('builds a readable line with names', () => {
    const v = auditView({ id: 'a', admin_id: ADMIN, action: 'wallet_adjustment', details: { target: PLAYER, delta: 10, reason: 'Free coins' }, created_at: '2026-11-27T10:00:00Z' }, names);
    expect(v).toMatchObject({ admin: 'Kings Admin', actionLabel: 'wallet adjustment', target: 'Asha', reason: 'Free coins' });
  });
  it('falls back to a short id for unknown people and shows the table for close_table', () => {
    const v = auditView({ id: 'b', admin_id: 'ffffffff-0000-0000-0000-000000000000', action: 'social_close_table', details: { code: 'AB12CD', room_id: 'r', reason: 'stuck table' }, created_at: '2026-11-27T10:00:00Z' }, {});
    expect(v.admin).toBe('ffffffff');
    expect(v.target).toBe('Table AB12CD');
    expect(v.reason).toBe('stuck table');
  });
  it('lists distinct actions sorted, and the ids to look up', () => {
    expect(auditActions([{ action: 'b' }, { action: 'a' }, { action: 'b' }])).toEqual(['a', 'b']);
    expect(auditNameIds([{ admin_id: ADMIN, details: { user_id: PLAYER } }, { admin_id: ADMIN, details: {} }]).sort()).toEqual([ADMIN, PLAYER].sort());
  });
});
