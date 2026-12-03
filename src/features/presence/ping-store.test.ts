import { describe, expect, it, vi } from 'vitest';
import { getPing, pingTone, recordPing, subscribePing } from './ping-store';

describe('connection ping shown on the table', () => {
  it('stores the last round trip (whole ms, at least 1), tells listeners once per change, and null means offline', () => {
    const seen = vi.fn(); const off = subscribePing(seen);
    recordPing(86.4); expect(getPing()).toBe(86); expect(seen).toHaveBeenCalledTimes(1);
    recordPing(86); expect(seen).toHaveBeenCalledTimes(1);   // same value: no re-draw
    recordPing(0.2); expect(getPing()).toBe(1);
    recordPing(null); expect(getPing()).toBeNull();
    off(); recordPing(50); expect(getPing()).toBe(50); expect(seen).toHaveBeenCalledTimes(3);   // after unsubscribing the listener is not called any more
  });
  it('is green up to 150 ms, amber up to 400 ms, red above, grey when unknown', () => {
    expect(pingTone(86)).toBe('good'); expect(pingTone(150)).toBe('good'); expect(pingTone(151)).toBe('slow'); expect(pingTone(400)).toBe('slow'); expect(pingTone(401)).toBe('bad'); expect(pingTone(null)).toBe('none');
  });
});
