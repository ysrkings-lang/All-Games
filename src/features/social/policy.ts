// Pure rules for the social features (no database, no network), so they are unit-tested. The same numbers are enforced in 0036_social.sql.
export const LIMITS = {
  friends: 200, pendingSent: 20, inviteMinutes: 10, chatMax: 200, chatBurst: 5, chatWindowMs: 10_000, privateKeep: 100,
  clubMax: 50, clubNameMin: 3, clubNameMax: 30, recentDays: 30,
} as const;
/** Someone is online when seen in the last 2 minutes; the page pings every 60 s. */
export const ONLINE_MS = 120_000;
export const PING_MS = 60_000;
export type Activity = 'Rummy' | 'Teen Patti' | 'Aviator' | 'Roulette';
export const ACTIVITIES: Activity[] = ['Rummy', 'Teen Patti', 'Aviator', 'Roulette'];

/** What the player is doing, from the page they are on. */
export function activityFromPath(path: string): Activity | null {
  if (/^\/teenpatti\/table(\/|$)/.test(path)) return 'Teen Patti';
  if (/^\/aviator(\/|$)/.test(path)) return 'Aviator';
  if (/^\/roulette(\/|$)/.test(path)) return 'Roulette';
  if (/^\/(room|table|play|chip-lobby)(\/|$)/.test(path)) return 'Rummy';
  return null;
}
export function isOnline(lastSeenIso: string | null | undefined, now = Date.now(), inPresence = false): boolean {
  if (inPresence) return true;
  if (!lastSeenIso) return false;
  const t = Date.parse(lastSeenIso);
  return Number.isFinite(t) && now - t < ONLINE_MS;
}
export function statusText(online: boolean, activity: Activity | null | undefined): string {
  return !online ? 'Offline' : activity ? `In game: ${activity}` : 'Online';
}
/** One key for a pair of players, the same whichever way round. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

export const inviteExpiresAt = (from = Date.now()) => new Date(from + LIMITS.inviteMinutes * 60_000);
export const inviteExpired = (expiresAtIso: string, now = Date.now()) => Date.parse(expiresAtIso) <= now;

// ---- clubs ----
export type ClubRole = 'owner' | 'admin' | 'member';
/** The owner can remove anyone but themself; an admin only plain members; a member nobody. */
export function canKick(mine: ClubRole | null, theirs: ClubRole | null, same: boolean): boolean {
  if (!mine || !theirs || same || mine === 'member') return false;
  if (theirs === 'owner') return false;
  return mine === 'owner' || theirs === 'member';
}
export const canAnswerRequests = (r: ClubRole | null) => r === 'owner' || r === 'admin';
export const canTransfer = (r: ClubRole | null) => r === 'owner';
export const CLUB_LOGOS = ['crown', 'spade', 'heart', 'diamond', 'club', 'star', 'flame', 'shield', 'bolt', 'moon'] as const;
export const AVATARS = Array.from({ length: 12 }, (_, i) => `a${i + 1}`);
/** Monday 00:00 UTC of the week that contains `now`. */
export function weekStartUtc(now = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d;
}

// ---- chat ----
/** The built-in list; the admin edits the real list in Admin > Social (table chat_filter_words). */
export const DEFAULT_BAD_WORDS = ['fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'slut', 'whore', 'dickhead', 'motherfucker'];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Masks listed words (whole words, any case) with asterisks. `hit` says whether anything was masked. */
export function filterText(text: string, words: readonly string[] = DEFAULT_BAD_WORDS): { text: string; hit: boolean } {
  const list = words.map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2);
  if (!list.length) return { text, hit: false };
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  let hit = false;
  const out = text.replace(re, (m) => { hit = true; return '*'.repeat(m.length); });
  return { text: out, hit };
}
export const cleanWord = (w: string) => w.trim().toLowerCase().replace(/\s+/g, ' ');
export const validWord = (w: string) => { const c = cleanWord(w); return c.length >= 2 && c.length <= 30; };
/** Lines from people the viewer blocked (or who blocked the viewer) are hidden. */
export function hideBlocked<T extends { user_id?: string; sender?: string }>(lines: T[], blocked: ReadonlySet<string>): T[] {
  return lines.filter((l) => !blocked.has((l.user_id ?? l.sender) as string));
}
