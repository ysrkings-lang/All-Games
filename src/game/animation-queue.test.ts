import { describe, expect, it } from 'vitest';
import { AnimationQueue, type FlightHandle } from './animation-queue';

// A fake flight the test finishes by hand.
function fake(log: string[], name: string, reduced: boolean) {
  let resolve!: () => void;
  const done = new Promise<void>((r) => { resolve = r; });
  const handle: FlightHandle = { finish: () => { log.push(`finish ${name}`); resolve(); }, done };
  log.push(`start ${name}${reduced ? ' (reduced)' : ''}`);
  return { handle, end: () => { log.push(`end ${name}`); resolve(); } };
}
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('AnimationQueue', () => {
  it('plays moves in order, one at a time', async () => {
    const log: string[] = []; const flights = new Map<string, ReturnType<typeof fake>>();
    const q = new AnimationQueue<string>((m, r) => { const f = fake(log, m, r); flights.set(m, f); return f.handle; }, () => false);
    q.push(['pick', 'discard']);
    expect(log).toEqual(['start pick']); // the second waits
    flights.get('pick')!.end(); await tick();
    expect(log).toEqual(['start pick', 'end pick', 'start discard']);
    flights.get('discard')!.end(); await tick();
    expect(q.busy).toBe(false);
  });
  it('new moves mid-flight: the running flight finishes instantly, the waiting one is skipped, then the new moves play', async () => {
    const log: string[] = []; const skipped: string[] = []; const flights = new Map<string, ReturnType<typeof fake>>();
    const q = new AnimationQueue<string>((m, r) => { const f = fake(log, m, r); flights.set(m, f); return f.handle; }, () => false, (m) => skipped.push(m));
    q.push(['a1', 'a2']);
    q.push(['b1']);
    expect(log).toEqual(['start a1', 'finish a1', 'start b1']);
    expect(skipped).toEqual(['a2']);
    await tick();
    expect(log).not.toContain('start a2'); // a2 never plays and a1's late completion does not start anything extra
    flights.get('b1')!.end(); await tick();
    expect(q.busy).toBe(false);
  });
  it('tells the player function when the player prefers reduced motion (plain fade, no flight)', () => {
    const log: string[] = [];
    const q = new AnimationQueue<string>((m, r) => fake(log, m, r).handle, () => true);
    q.push(['m']);
    expect(log).toEqual(['start m (reduced)']);
  });
  it('settle() finishes everything at once and leaves the queue idle', () => {
    const log: string[] = [];
    const q = new AnimationQueue<string>((m, r) => fake(log, m, r).handle, () => false);
    q.push(['x', 'y']);
    q.settle();
    expect(log).toEqual(['start x', 'finish x']);
    expect(q.busy).toBe(false);
  });
});
