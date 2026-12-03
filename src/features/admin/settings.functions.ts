import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, isMissingObject, requireAdmin, writeAudit } from './guard.server';

export const DEFAULT_SETTINGS = {
  maintenance: { on: false, message: 'JSK Gaming is being updated. Please come back in a few minutes.' },
  games: { rummy: true, teenpatti: true, aviator: true, roulette: true },
  banners: [] as { id: string; text: string; link?: string; active: boolean }[],
  faq: [] as { q: string; a: string }[],
  terms: { text: '' }, privacy: { text: '' },
  roulette_chips: [1, 5, 10, 25, 50, 100],
};
export type SettingKey = keyof typeof DEFAULT_SETTINGS;
const bannerS = z.object({ id: z.string().min(1).max(40), text: z.string().trim().min(1).max(200), link: z.string().trim().max(300).optional(), active: z.boolean() });
const SCHEMAS = {
  maintenance: z.object({ on: z.boolean(), message: z.string().trim().min(3).max(400) }),
  games: z.object({ rummy: z.boolean(), teenpatti: z.boolean(), aviator: z.boolean(), roulette: z.boolean() }),
  banners: z.array(bannerS).max(10),
  faq: z.array(z.object({ q: z.string().trim().min(2).max(200), a: z.string().trim().min(2).max(2000) })).max(60),
  terms: z.object({ text: z.string().max(60000) }), privacy: z.object({ text: z.string().max(60000) }),
} as const;
type Saveable = keyof typeof SCHEMAS;
const merged = (rows: { key: string; value: unknown }[]) => { const o: any = { ...DEFAULT_SETTINGS }; for (const r of rows) if (r.key in DEFAULT_SETTINGS) o[r.key] = r.value; return o as typeof DEFAULT_SETTINGS; };

/** What every visitor may know: maintenance notice, which games are on, active banners, announcements that are running now, Roulette chip values. */
export const getPublicSettings = createServerFn({ method: 'GET' }).handler(async (): Promise<any> => {
  const a = await adminDb();
  const [s, n] = await Promise.all([a.from('site_settings').select('key,value'), a.from('announcements').select('id,title,body,starts_at,ends_at').eq('active', true).lte('starts_at', new Date().toISOString()).order('starts_at', { ascending: false }).limit(5)]);
  const cfg = s.error ? { ...DEFAULT_SETTINGS } : merged(s.data ?? []);
  const now = Date.now();
  return {
    maintenance: cfg.maintenance, games: cfg.games, banners: (cfg.banners ?? []).filter((b) => b.active), chips: cfg.roulette_chips,
    announcements: n.error ? [] : (n.data ?? []).filter((x: any) => !x.ends_at || Date.parse(x.ends_at) > now),
  };
});
export const getSitePage = createServerFn({ method: 'POST' }).inputValidator((v: unknown) => z.object({ page: z.enum(['faq', 'terms', 'privacy']) }).parse(v)).handler(async ({ data }): Promise<any> => {
  const a = await adminDb();
  const r = await a.from('site_settings').select('value').eq('key', data.page).maybeSingle();
  return { page: data.page, value: r.error ? DEFAULT_SETTINGS[data.page] : (r.data?.value ?? DEFAULT_SETTINGS[data.page]) };
});

export const adminSettingsGet = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const [s, n] = await Promise.all([a.from('site_settings').select('key,value,updated_at'), a.from('announcements').select('*').order('created_at', { ascending: false }).limit(50)]);
  return { settings: s.error ? { ...DEFAULT_SETTINGS } : merged(s.data ?? []), announcements: n.data ?? [], needsMigration: !!s.error && isMissingObject(s.error) };
});
export const adminSettingSave = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => { const i = z.object({ key: z.enum(['maintenance', 'games', 'banners', 'faq', 'terms', 'privacy']), value: z.unknown() }).parse(v); return { key: i.key as Saveable, value: SCHEMAS[i.key as Saveable].parse(i.value) as unknown }; })
  .handler(async ({ context, data }): Promise<any> => {
    await requireAdmin(context);
    const a = await adminDb();
    const cur = await a.from('site_settings').select('value').eq('key', data.key).maybeSingle();
    if (cur.error) throw new Error(isMissingObject(cur.error) ? 'Settings need migration 0035 (not applied yet).' : cur.error.message);
    const r = await a.from('site_settings').upsert({ key: data.key, value: data.value, updated_by: context.userId, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (r.error) throw new Error(r.error.message);
    const shorten = (v: any) => (v && typeof v === 'object' && typeof v.text === 'string' ? { ...v, text: `${v.text.slice(0, 120)}${v.text.length > 120 ? '…' : ''} (${v.text.length} characters)` } : v);
    await writeAudit(a, context.userId, `setting_${data.key}`, { target: data.key, before: shorten(cur.data?.value ?? DEFAULT_SETTINGS[data.key]), after: shorten(data.value) });
    return { ok: true };
  });
const annInput = z.object({ id: z.string().uuid().optional(), title: z.string().trim().min(2).max(120), body: z.string().trim().max(2000), starts_at: z.string().min(8), ends_at: z.string().nullable(), active: z.boolean() })
  .refine((a) => !a.ends_at || Date.parse(a.ends_at) > Date.parse(a.starts_at), 'The end must be after the start.');
export const adminAnnouncementSave = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => annInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const row = { title: data.title, body: data.body, starts_at: new Date(data.starts_at).toISOString(), ends_at: data.ends_at ? new Date(data.ends_at).toISOString() : null, active: data.active };
  let before: unknown = null;
  if (data.id) { before = (await a.from('announcements').select('*').eq('id', data.id).maybeSingle()).data ?? null; const r = await a.from('announcements').update(row).eq('id', data.id); if (r.error) throw new Error(r.error.message); }
  else { const r = await a.from('announcements').insert({ ...row, created_by: context.userId }); if (r.error) throw new Error(isMissingObject(r.error) ? 'Announcements need migration 0035 (not applied yet).' : r.error.message); }
  await writeAudit(a, context.userId, data.id ? 'announcement_update' : 'announcement_create', { target: data.id ?? null, before, after: row });
  return { ok: true };
});
export const adminAnnouncementDelete = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const before = (await a.from('announcements').select('*').eq('id', data.id).maybeSingle()).data ?? null;
  const r = await a.from('announcements').delete().eq('id', data.id); if (r.error) throw new Error(r.error.message);
  await writeAudit(a, context.userId, 'announcement_delete', { target: data.id, before, after: null });
  return { ok: true };
});
