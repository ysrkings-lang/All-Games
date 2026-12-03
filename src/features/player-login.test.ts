import { describe, expect, it } from 'vitest';
import { describeLogin, loginName, providersLabel, providersOf, tallyResults, whenLabel } from './player-login';

describe('player login helpers', () => {
  it('reads providers from identities first, then app_metadata, without duplicates', () => {
    expect(providersOf({ identities: [{ provider: 'google' }, { provider: 'email' }, { provider: 'google' }] })).toEqual(['google', 'email']);
    expect(providersOf({ identities: [], app_metadata: { providers: ['email'] } })).toEqual(['email']);
    expect(providersOf({})).toEqual([]);
  });
  it('labels providers for people', () => {
    expect(providersLabel(['email'])).toBe('Email + password');
    expect(providersLabel(['google', 'email'])).toBe('Google + Email + password');
    expect(providersLabel(['custom:lovable'])).toBe('Lovable');
    expect(providersLabel(['github'])).toBe('github');
    expect(providersLabel([])).toBe('No sign-in method');
  });
  it('shows the admin username instead of the internal address', () => {
    expect(loginName('kingsindia@admin.jsk.local')).toBe('kingsindia (admin username)');
    expect(loginName('asha@example.com')).toBe('asha@example.com');
    expect(loginName(null)).toBe('No email');
  });
  it('handles missing or invalid dates', () => {
    expect(whenLabel(null)).toBe('never');
    expect(whenLabel('nonsense')).toBe('unknown');
    expect(whenLabel('2026-11-27T10:00:00Z')).not.toBe('never');
  });
  it('builds one readable line', () => {
    const line = describeLogin({ email: 'asha@example.com', providers: ['google'], lastSignInAt: null, createdAt: null });
    expect(line).toBe('asha@example.com · Google · last login never');
  });
  it('counts games and wins per player, starting everyone at zero', () => {
    const stats = tallyResults(['a', 'b', 'c'], [
      { user_id: 'a', result: 'Won' }, { user_id: 'a', result: 'Lost' }, { user_id: 'a', result: 'Won' },
      { user_id: 'b', result: 'Left' }, { user_id: 'zzz', result: 'Won' },
    ]);
    expect(stats).toEqual({ a: { played: 3, won: 2 }, b: { played: 1, won: 0 }, c: { played: 0, won: 0 } });
  });
});
