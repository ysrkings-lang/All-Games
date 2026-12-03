import { describe, expect, it } from 'vitest';
import { showsBottomNav, surfaceOf } from './BottomNav';

describe('bottom navigation rules', () => {
  it('shows on ordinary pages', () => { for (const p of ['/', '/wallet', '/profile', '/rummy', '/faq', '/social', '/aviator/account', '/roulette/fairness']) expect(showsBottomNav(p), p).toBe(true); });
  it('never shows on card tables, the Aviator/Roulette screens, sign-in or admin', () => { for (const p of ['/room/abc', '/table', '/play/points', '/teenpatti', '/teenpatti/history', '/teenpatti/table/x', '/aviator', '/roulette', '/auth', '/admin', '/admin/players', '/admin-login', '/reset-password', '/chip-lobby']) expect(showsBottomNav(p), p).toBe(false); });
  it('marks the surfaces that keep their own compact controls', () => {
    expect(surfaceOf('/room/1')).toBe('table'); expect(surfaceOf('/teenpatti/table/1')).toBe('table');
    expect(surfaceOf('/aviator')).toBe('game'); expect(surfaceOf('/roulette')).toBe('game');
    expect(surfaceOf('/aviator/fairness')).toBeNull(); expect(surfaceOf('/wallet')).toBeNull();
  });
});
