import { beforeEach, describe, expect, it } from 'vitest';
import { clampVolume, getVolume, setVolume } from './sound';

describe('table volume', () => {
  beforeEach(() => localStorage.clear());
  it('is 100 until the player changes it, then remembered', () => {
    expect(getVolume()).toBe(100);
    setVolume(35); expect(getVolume()).toBe(35); expect(localStorage.getItem('jsk-volume')).toBe('35');
  });
  it('stays between 0 and 100 whatever is stored or given', () => {
    expect(clampVolume(-5)).toBe(0); expect(clampVolume(250)).toBe(100); expect(clampVolume(Number.NaN)).toBe(100); expect(clampVolume(42.4)).toBe(42);
    localStorage.setItem('jsk-volume', 'loud'); expect(getVolume()).toBe(100);
    localStorage.setItem('jsk-volume', '-20'); expect(getVolume()).toBe(0);
  });
});
