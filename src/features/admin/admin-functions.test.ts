import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Structural guard: every ADMIN server function must check has_role admin on the server before doing anything,
// and every admin WRITE must write an admin_audit row (who, what, before -> after).
const dir = __dirname;
const files = [dir, join(dir, '..', 'analytics'), join(dir, '..', 'monitor'), join(dir, '..', 'fraud')].flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.functions.ts')).map((f) => join(d, f)));
// player-facing / public functions that live beside the admin ones on purpose
const PUBLIC = new Set(['trackSessionStart', 'trackSessionPing', 'getPublicSettings', 'getSitePage', 'createSupportTicket', 'mySupportTickets', 'mySupportThread', 'replyToMyTicket']);
// admin functions that only read (no audit row needed)
const READ_ONLY = /^(adminOverview|adminAuditLog|adminPlayersList|adminPlayerProfile|adminRummyInfo|adminTpTiers|adminAvGet|adminRlGet|adminWalletSearch|adminWalletDetail|adminHouseWallet|adminRummySettlements|adminAiConfigGet|adminRummyDashboard|adminRummyComputers|adminTournamentDetail|adminSupportInbox|adminSupportThread|adminSettingsGet|adminChatWordsGet|adminClubsList|adminAnalytics|adminAnalyticsCoins|adminAnalyticsPayments|adminHealth|adminErrorsList|adminFraudList)$/;

function functionsOf(file: string) {
  const src = readFileSync(file, 'utf8');
  const out: { name: string; body: string }[] = [];
  const re = /export const (\w+)\s*=\s*createServerFn/g;
  const starts: { name: string; i: number }[] = [];
  for (let m; (m = re.exec(src)); ) starts.push({ name: m[1]!, i: m.index });
  starts.forEach((s, k) => out.push({ name: s.name, body: src.slice(s.i, starts[k + 1]?.i ?? src.length) }));
  return out;
}
const all = files.flatMap((f) => functionsOf(f));

describe('admin server functions', () => {
  it('finds the functions', () => { expect(all.length).toBeGreaterThan(25); });
  it('a non-admin is denied by EVERY admin function (each one calls requireAdmin)', () => {
    const bad = all.filter((f) => !PUBLIC.has(f.name) && !/requireAdmin\(/.test(f.body)).map((f) => f.name);
    expect(bad).toEqual([]);
  });
  it('every admin function needs a signed-in user (auth middleware)', () => {
    const bad = all.filter((f) => !PUBLIC.has(f.name) && !/requireSupabaseAuth/.test(f.body)).map((f) => f.name);
    expect(bad).toEqual([]);
  });
  it('every admin write writes an audit row', () => {
    const writers = all.filter((f) => /^admin/.test(f.name) && !READ_ONLY.test(f.name));
    expect(writers.length).toBeGreaterThan(8);
    const bad = writers.filter((f) => !/writeAudit\(/.test(f.body)).map((f) => f.name);
    expect(bad).toEqual([]);
  });
  it('the older admin functions also check the admin role', () => {
    const src = readFileSync(join(dir, '..', 'games-admin.functions.ts'), 'utf8');
    for (const f of functionsOf(join(dir, '..', 'games-admin.functions.ts'))) expect(f.body, f.name).toMatch(/requireAdmin\(/);
    expect(src).toContain("_role: 'admin'");
  });
});
