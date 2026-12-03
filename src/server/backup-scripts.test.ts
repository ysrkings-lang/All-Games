import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Dry runs of the VPS backup scripts (nothing is written, nothing is deleted; no database is touched).
const root = join(__dirname, '..', '..', 'deploy', 'backup');
const bash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' }); const haveBash = bash.status === 0 && bash.stdout.trim() === 'ok';
const toPosix = (p: string) => p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const run = (script: string, env: Record<string, string>) => spawnSync('bash', [toPosix(join(root, script))], { encoding: 'utf8', env: { ...process.env, ...env } });

describe('backup scripts (dry run)', () => {
  const src = readFileSync(join(root, 'db-backup.sh'), 'utf8');
  it('static: dated names, 14-day rotation, compressed, checked, no secret printed', () => {
    expect(src).toContain('jsk-db-$STAMP.sql.gz'); expect(src).toContain('KEEP_DAYS="${KEEP_DAYS:-14}"'); expect(src).toContain('gzip -t'); expect(src).toContain('TZ=Asia/Kolkata');
    expect(src).not.toMatch(/echo[^\n]*\$PASS|echo[^\n]*\$\{PASS/); expect(src).toContain('PGPASSWORD=***');
  });
  it.skipIf(!haveBash)('dry run builds the right file names and lists only files older than 14 days', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jskbk-')); const old = join(dir, 'jsk-db-2026-01-01_0330.sql.gz'); const fresh = join(dir, 'jsk-db-2026-12-09_0330.sql.gz'); const other = join(dir, 'notes.txt');
    for (const f of [old, fresh, other]) writeFileSync(f, 'x');
    const past = new Date(Date.now() - 20 * 86_400_000); utimesSync(old, past, past); utimesSync(other, past, past);
    try {
      const r = run('db-backup.sh', { DRY_RUN: '1', BACKUP_DIR: toPosix(dir), STAMP: '2026-12-10_0330', DATABASE_HOST: 'db.example.test', DB_PASSWORD: 'TOP-SECRET-VALUE', ENV_FILE: '/nonexistent' });
      expect(r.status).toBe(0); const out = r.stdout;
      expect(out).toContain(`${toPosix(dir)}/jsk-db-2026-12-10_0330.sql.gz`); expect(out).toContain(`${toPosix(dir)}/jsk-auth-2026-12-10_0330.sql.gz`);
      expect(out).toContain('keep          : 14 days'); expect(out).toContain('jsk-db-2026-01-01_0330.sql.gz'); expect(out).not.toContain('jsk-db-2026-12-09'); expect(out).not.toContain('notes.txt');
      expect(out).not.toContain('TOP-SECRET-VALUE'); expect(out).toContain('PGPASSWORD=***'); expect(out).toContain('--schema=public');
      expect(existsSync(old)).toBe(true); expect(existsSync(join(dir, 'jsk-db-2026-12-10_0330.sql.gz'))).toBe(false); // a dry run changes nothing
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.skipIf(!haveBash)('a real run without settings fails cleanly (no pg_dump, no file left behind)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jskbk-'));
    try { const r = run('db-backup.sh', { BACKUP_DIR: toPosix(dir), STAMP: 'x', ENV_FILE: '/nonexistent', DATABASE_HOST: '', DB_PASSWORD: '' }); expect(r.status).not.toBe(0); expect(r.stderr).toMatch(/DATABASE_HOST is not set/); expect(existsSync(join(dir, 'jsk-db-x.sql.gz'))).toBe(false); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.skipIf(!haveBash)('config backup makes an env template with NAMES only', () => {
    const app = mkdtempSync(join(tmpdir(), 'jskapp-')); const out = mkdtempSync(join(tmpdir(), 'jskout-'));
    writeFileSync(join(app, '.env'), '# comment\nSUPABASE_URL=https://abc.supabase.co\nDB_PASSWORD="s3cret value"\nTELEGRAM_BOT_TOKEN=123:ABC\n'); writeFileSync(join(app, 'ecosystem.config.cjs'), 'module.exports={};');
    try {
      const dry = run('config-backup.sh', { DRY_RUN: '1', APP_DIR: toPosix(app), OUT_DIR: toPosix(out) }); expect(dry.status).toBe(0); expect(dry.stdout).toContain('env.template'); expect(existsSync(join(out, 'env.template'))).toBe(false);
      mkdirSync(join(out, 'x'), { recursive: true });
      const r = run('config-backup.sh', { APP_DIR: toPosix(app), OUT_DIR: toPosix(out), NGINX_SITE: '/nonexistent', NGINX_EXTRA: '' }); expect(r.status).toBe(0);
      const t = readFileSync(join(out, 'env.template'), 'utf8'); expect(t).toContain('SUPABASE_URL=\n'); expect(t).toContain('DB_PASSWORD=\n'); expect(t).toContain('TELEGRAM_BOT_TOKEN=\n');
      expect(t).not.toMatch(/s3cret|supabase\.co|123:ABC/); expect(existsSync(join(out, 'ecosystem.config.cjs'))).toBe(true);
    } finally { rmSync(app, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true }); }
  });
});
