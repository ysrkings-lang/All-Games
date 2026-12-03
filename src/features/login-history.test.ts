import { describe, expect, it } from 'vitest';
import { dayBounds, methodLabel, uniqueUserIds } from './login-history';

describe('login history helpers', () => {
  it('labels the sign-in method', () => {
    expect(methodLabel('email')).toBe('Email + password');
    expect(methodLabel('google')).toBe('Google');
    expect(methodLabel('unknown')).toBe('Unknown');
  });
  it('turns dates into whole-day bounds, ignoring empty or invalid values', () => {
    const b = dayBounds('2026-11-01', '2026-11-30');
    expect(new Date(b.from as string).getTime()).toBe(new Date('2026-11-01T00:00:00').getTime());
    expect(new Date(b.to as string).getTime()).toBe(new Date('2026-11-30T23:59:59.999').getTime());
    expect(dayBounds('', '')).toEqual({});
    expect(dayBounds('not-a-date', '')).toEqual({});
    expect(dayBounds('', '2026-11-30').from).toBeUndefined();
  });
  it('lists each player once', () => {
    expect(uniqueUserIds([{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'a' }])).toEqual(['a', 'b']);
  });
});
