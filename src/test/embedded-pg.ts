// Starts a throw-away PostgreSQL for the money tests. Several test files start one at the same moment; on Windows that can hang one of them, so:
//  - starts take turns (a lock folder in the temp directory, ignored when older than 90 s),
//  - one attempt may take at most 45 s, then it is cleaned up and tried again (new folder, next port), 3 tries in all.
// If it still fails the error is thrown, so the tests FAIL (they never skip).
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import EmbeddedPostgres from 'embedded-postgres';

const LOCK = join(tmpdir(), 'jsk-pg-start.lock');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function takeTurn(): Promise<() => void> {
  const until = Date.now() + 150_000;
  for (;;) {
    try { mkdirSync(LOCK); return () => { try { rmSync(LOCK, { recursive: true, force: true }); } catch { /* ignore */ } }; }
    catch {
      try { if (Date.now() - statSync(LOCK).mtimeMs > 90_000) rmSync(LOCK, { recursive: true, force: true }); } catch { /* ignore */ }
      if (Date.now() > until) throw new Error('waited too long for the other temporary PostgreSQL to start');
      await sleep(300);
    }
  }
}

export async function startPg(dbDir: string, port: number): Promise<{ pg: any; c: any }> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const dir = attempt === 0 ? dbDir : `${dbDir}-retry${attempt}`; const p = port + attempt * 100;
    const release = await takeTurn();
    const pg: any = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'x', port: p, persistent: false, onLog: () => {}, onError: () => {} });
    try {
      const go = (async () => { await pg.initialise(); await pg.start(); const c = pg.getPgClient(); await c.connect(); return c; })();
      const c = await Promise.race([go, sleep(45_000).then(() => { throw new Error('temporary PostgreSQL did not start within 45 s'); })]);
      release();
      return { pg, c };
    } catch (e) {
      last = e;
      try { await Promise.race([pg.stop(), sleep(10_000)]); } catch { /* ignore */ }
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      release();
      await sleep(1000);
    }
  }
  throw last instanceof Error ? last : new Error(`temporary PostgreSQL could not start: ${String(last)}`);
}
