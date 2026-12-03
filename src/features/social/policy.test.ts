import { describe, expect, it } from 'vitest';
import { LIMITS, ONLINE_MS, activityFromPath, canKick, filterText, hideBlocked, inviteExpired, inviteExpiresAt, isOnline, pairKey, statusText, validWord, weekStartUtc } from './policy';

describe('presence', () => {
  it('online means seen in the last 2 minutes', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    expect(isOnline('2026-12-01T09:59:00Z', now)).toBe(true);
    expect(isOnline(new Date(now - ONLINE_MS).toISOString(), now)).toBe(false);
    expect(isOnline(null, now)).toBe(false);
    expect(isOnline('2026-12-01T09:00:00Z', now, true)).toBe(true); // in the realtime presence channel
  });
  it('shows the game', () => {
    expect(statusText(true, 'Rummy')).toBe('In game: Rummy'); expect(statusText(true, null)).toBe('Online'); expect(statusText(false, 'Rummy')).toBe('Offline');
  });
  it('maps pages to games', () => {
    expect(activityFromPath('/room/abc')).toBe('Rummy'); expect(activityFromPath('/teenpatti/table/1')).toBe('Teen Patti');
    expect(activityFromPath('/teenpatti')).toBeNull(); expect(activityFromPath('/aviator')).toBe('Aviator'); expect(activityFromPath('/roulette/history')).toBe('Roulette'); expect(activityFromPath('/')).toBeNull();
  });
});
describe('limits', () => {
  it('match the brief', () => { expect(LIMITS.friends).toBe(200); expect(LIMITS.pendingSent).toBe(20); expect(LIMITS.inviteMinutes).toBe(10); expect(LIMITS.chatMax).toBe(200); expect(LIMITS.chatBurst).toBe(5); expect(LIMITS.chatWindowMs).toBe(10_000); expect(LIMITS.privateKeep).toBe(100); expect(LIMITS.clubMax).toBe(50); });
  it('an invitation lasts 10 minutes', () => {
    const t = Date.parse('2026-12-01T10:00:00Z'); const exp = inviteExpiresAt(t).toISOString();
    expect(exp).toBe('2026-12-01T10:10:00.000Z'); expect(inviteExpired(exp, t + 9 * 60_000)).toBe(false); expect(inviteExpired(exp, t + 10 * 60_000)).toBe(true);
  });
  it('a pair key is the same both ways', () => expect(pairKey('b', 'a')).toBe(pairKey('a', 'b')));
});
describe('club roles', () => {
  it('a member cannot kick; an admin kicks members only; the owner kicks anyone but self', () => {
    expect(canKick('member', 'member', false)).toBe(false); expect(canKick('member', 'admin', false)).toBe(false);
    expect(canKick('admin', 'member', false)).toBe(true); expect(canKick('admin', 'admin', false)).toBe(false); expect(canKick('admin', 'owner', false)).toBe(false);
    expect(canKick('owner', 'admin', false)).toBe(true); expect(canKick('owner', 'member', false)).toBe(true); expect(canKick('owner', 'owner', true)).toBe(false); expect(canKick(null, 'member', false)).toBe(false);
  });
  it('the week starts on Monday UTC', () => {
    expect(weekStartUtc(new Date('2026-12-01T10:00:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(weekStartUtc(new Date('2026-12-06T23:59:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(weekStartUtc(new Date('2026-12-07T00:00:00Z')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
  });
});
describe('chat filter', () => {
  it('masks listed whole words in any case, leaves other text alone', () => {
    expect(filterText('you SHIT head', ['shit'])).toEqual({ text: 'you **** head', hit: true });
    expect(filterText('classic assassin', ['ass'])).toEqual({ text: 'classic assassin', hit: false });
    expect(filterText('hello friend', ['shit']).hit).toBe(false);
  });
  it('uses an editable list', () => { expect(filterText('badword here', ['badword']).text).toBe('******* here'); expect(filterText('anything', []).hit).toBe(false); });
  it('rejects too short or too long words', () => { expect(validWord('a')).toBe(false); expect(validWord('ok')).toBe(true); expect(validWord('x'.repeat(31))).toBe(false); });
  it('hides lines from blocked players', () => {
    const lines = [{ user_id: 'a', t: 1 }, { user_id: 'b', t: 2 }];
    expect(hideBlocked(lines, new Set(['b']))).toEqual([{ user_id: 'a', t: 1 }]);
  });
});
