// Server only. Makes sure the signed-in person has a Teen Patti player row. Chips are NOT kept here any more: the ONE wallet (wallets.coins, migration 0032)
// holds the balance for all four games; tp_players.chips is a legacy column and stays 0. Read balances with walletCoins().
/** Balances from the one wallet, by user id. */
export async function walletCoins(admin: any, ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const r = await admin.from('wallets').select('user_id,coins').in('user_id', ids);
  for (const w of (r.data ?? []) as { user_id: string; coins: number }[]) out.set(w.user_id, Number(w.coins));
  return out;
}
export async function ensureTpPlayer(admin: any, userId: string): Promise<void> {
  const existing = await admin.from('tp_players').select('id').eq('id', userId).maybeSingle();
  if (existing.data) return;
  const prof = await admin.from('profiles').select('display_name').eq('id', userId).maybeSingle();
  // What the player chose on Teen Patti's create-account page (username, display name, avatar) is kept in the sign-up data.
  const meta = ((await admin.auth.admin.getUserById(userId)).data?.user?.user_metadata ?? {}) as { username?: string; display_name?: string; avatar_id?: string };
  const name = (meta.display_name || (prof.data?.display_name as string | undefined) || 'Player').slice(0, 32);
  const base = (meta.username || name).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 14) || 'player';
  const username = `${base}_${userId.replace(/-/g, '').slice(0, 6)}`;
  const avatar = /^[a-z0-9-]{2,32}$/.test(meta.avatar_id ?? '') ? (meta.avatar_id as string) : 'royal-king';
  const ins = await admin.from('tp_players').upsert({ id: userId, username, display_name: name, avatar_id: avatar, chips: 0 }, { onConflict: 'id', ignoreDuplicates: true });
  if (ins.error) throw new Error('Could not set up your Teen Patti account.');
  // No Teen Patti welcome: the single welcome credit lives in the one wallet.
}
