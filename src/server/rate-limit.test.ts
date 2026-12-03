import { describe, expect, it } from 'vitest';
import { TOO_MANY, createLimiter, enforceRateLimit, rateAllowed } from './rate-limit';

describe('sliding-window limiter', () => {
  it('allows up to N requests and blocks request N+1', () => {
    let t = 0; const l = createLimiter(() => t);
    for (let i = 0; i < 5; i++) expect(l.allow('chat:u1', 5, 10_000)).toBe(true);
    expect(l.allow('chat:u1', 5, 10_000)).toBe(false);
    expect(l.allow('chat:u1', 5, 10_000)).toBe(false); // blocked requests do not extend the block
  });
  it('resets after the window', () => {
    let t = 0; const l = createLimiter(() => t);
    for (let i = 0; i < 5; i++) l.allow('k', 5, 10_000);
    expect(l.allow('k', 5, 10_000)).toBe(false);
    t = 10_001; expect(l.allow('k', 5, 10_000)).toBe(true);
  });
  it('slides: old requests drop out one by one, not all at once', () => {
    let t = 0; const l = createLimiter(() => t);
    l.allow('k', 2, 1000); t = 600; l.allow('k', 2, 1000);
    t = 900; expect(l.allow('k', 2, 1000)).toBe(false);
    t = 1100; expect(l.allow('k', 2, 1000)).toBe(true);  // the request at t=0 left the window, the one at 600 is still in
    expect(l.allow('k', 2, 1000)).toBe(false);
  });
  it('separate users and separate limits are independent', () => {
    const l = createLimiter(() => 0);
    for (let i = 0; i < 3; i++) l.allow('chat:a', 3, 1000);
    expect(l.allow('chat:a', 3, 1000)).toBe(false);
    expect(l.allow('chat:b', 3, 1000)).toBe(true);
    expect(l.allow('join:a', 3, 1000)).toBe(true);
  });
  it('quiet visitors are forgotten, so memory cannot grow forever', () => {
    let t = 0; const l = createLimiter(() => t);
    for (let i = 0; i < 100; i++) l.allow(`k${i}`, 1, 1000);
    expect(l.size()).toBe(100);
    t = 11 * 60_000; l.allow('fresh', 1, 1000);
    expect(l.size()).toBe(1);
  });
});

describe('enforceRateLimit / rateAllowed', () => {
  it('throws the clear message over the limit and names no one else', () => {
    const who = `user-${Math.random()}`;
    for (let i = 0; i < 10; i++) enforceRateLimit('action', who, 10, 1000);
    expect(() => enforceRateLimit('action', who, 10, 1000)).toThrow('Too many requests, wait a moment.');
    expect(TOO_MANY).toBe('Too many requests, wait a moment.');
    expect(() => enforceRateLimit('action', `other-${Math.random()}`, 10, 1000)).not.toThrow();
  });
  it('the webhook check does not throw: 60 per minute per address, the 61st is refused', () => {
    const ip = `10.0.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
    for (let i = 0; i < 60; i++) expect(rateAllowed('webhook', ip, 60, 60_000)).toBe(true);
    expect(rateAllowed('webhook', ip, 60, 60_000)).toBe(false);
    expect(rateAllowed('webhook', '203.0.113.9', 60, 60_000)).toBe(true);
  });
});
