import {enforceRateLimit} from '@/server/rate-limit';
import { createServerFn } from '@tanstack/react-start';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { requireWithdrawalsEnabled } from '@/game/social-policy';
import { coinsForWithdrawal, isValidWithdrawRupees, lockedWelcomeCoins, withdrawableCoins, maskAccount, normaliseIfsc, validAccountNumber, validHolderName, validIfsc, withdrawLimitsText } from './withdrawal';

// The withdrawal tables and functions come from migration 0017, which is newer than the generated database types.
const loose = (client: unknown) => client as SupabaseClient;

async function requireAdmin(context: { supabase: any; userId: string }) {
  const role = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (role.error || !role.data) throw new Error('Admin access required.');
}

/** How many of the player's coins are the free welcome coins that cannot be withdrawn yet (0 after a first coin purchase). */
async function lockedFor(client: unknown, userId: string): Promise<number> {
  const rows = await loose(client).from('coin_ledger').select('amount,reference').eq('user_id', userId).or('reference.like.signup:%,reference.like.purchase:%').limit(200);
  if (rows.error) throw new Error('Could not check your balance.');
  const list = (rows.data ?? []) as { amount: number; reference: string }[];
  const signup = list.filter((r) => r.reference.startsWith('signup:')).reduce((a, r) => a + r.amount, 0);
  return lockedWelcomeCoins(signup, list.some((r) => r.reference.startsWith('purchase:')));
}

/** The welcome coins that are still locked for this player (shown on the Withdraw page). */
export const withdrawInfo = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => ({ locked: await lockedFor(context.supabase, context.userId) }));

/** The player's own requests (account numbers are masked). */
export const myWithdrawals = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await loose(context.supabase).from('withdrawal_requests').select('id,coins,amount_paise,holder_name,account_number,ifsc,status,created_at').eq('user_id', context.userId).order('created_at', { ascending: false }).limit(10);
  if (r.error) throw new Error('Withdrawals are not available yet.');
  return (r.data ?? []).map((w: any) => ({ id: w.id as string, coins: w.coins as number, amount_paise: w.amount_paise as number, holder_name: w.holder_name as string, account: maskAccount(w.account_number as string), ifsc: w.ifsc as string, status: w.status as string, created_at: w.created_at as string }));
});

export const requestWithdrawal = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({
    rupees: z.number().int().refine(isValidWithdrawRupees, withdrawLimitsText()),
    holder: z.string().refine(validHolderName, 'Enter the account holder name as it is in the bank.'),
    account: z.string().trim().refine(validAccountNumber, 'Account number must be 9 to 18 digits.'),
    account2: z.string().trim(),
    ifsc: z.string().transform(normaliseIfsc).refine(validIfsc, 'Enter a valid IFSC code, for example SBIN0001234.'),
  }).refine((d) => d.account === d.account2, { message: 'The two account numbers do not match.', path: ['account2'] }).parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('withdraw',context.userId,3,60_000);
    requireWithdrawalsEnabled();
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    {
      const wallet = await supabaseAdmin.from('wallets').select('coins').eq('user_id', context.userId).single();
      if (wallet.error || !wallet.data) throw new Error('Could not check your balance.');
      const locked = await lockedFor(supabaseAdmin, context.userId);
      if (coinsForWithdrawal(data.rupees) > withdrawableCoins(wallet.data.coins, locked)) {
        throw new Error(locked > 0 && coinsForWithdrawal(data.rupees) <= wallet.data.coins ? `The free welcome coins (${locked}) cannot be withdrawn until you buy coins once.` : 'You do not have enough coins for this withdrawal.');
      }
    }
    // The coins are worked out here from the rupees; the database function takes them and records the request in one step.
    const r = await loose(supabaseAdmin).rpc('request_withdrawal', { p_user: context.userId, p_coins: coinsForWithdrawal(data.rupees), p_holder: data.holder.trim(), p_account: data.account, p_ifsc: data.ifsc });
    if (r.error) {
      const m = r.error.message;
      throw new Error(/Not enough coins/.test(m) ? 'You do not have enough coins for this withdrawal.' : /already have a withdrawal/.test(m) ? 'You already have a withdrawal waiting. Please wait until it is paid.' : 'Could not send the withdrawal request.');
    }
    return true;
  });

/** Admin: the newest 100 requests with player names and the full bank details needed to pay. */
export const adminWithdrawals = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireAdmin(context);
  const [w, profiles] = await Promise.all([
    loose(context.supabase).from('withdrawal_requests').select('*').order('created_at', { ascending: false }).limit(100),
    context.supabase.from('profiles').select('id,display_name').limit(1000),
  ]);
  if (w.error) throw new Error('Withdrawals are not available yet.');
  if (profiles.error) throw new Error(profiles.error.message);
  const names = new Map((profiles.data ?? []).map((p) => [p.id, p.display_name]));
  return (w.data ?? []).map((o: any) => ({ id: o.id as string, player: (names.get(o.user_id) ?? 'Player') as string, coins: o.coins as number, amount_paise: o.amount_paise as number, holder_name: o.holder_name as string, account_number: o.account_number as string, ifsc: o.ifsc as string, status: o.status as string, payout_reference: (o.payout_reference ?? null) as string | null, created_at: o.created_at as string }));
});

export const adminWithdrawalAction = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.discriminatedUnion('action', [
    z.object({ action: z.literal('paid'), id: z.string().uuid(), reference: z.string().trim().min(6, 'Enter the bank transfer reference (UTR).').max(40) }),
    z.object({ action: z.literal('rejected'), id: z.string().uuid() }),
  ]).parse(v))
  .handler(async ({ context, data }) => {
    requireWithdrawalsEnabled();
    await requireAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const r = await loose(supabaseAdmin).rpc('review_withdrawal', { p_admin: context.userId, p_id: data.id, p_action: data.action, p_reference: data.action === 'paid' ? data.reference : null });
    if (r.error) throw new Error(/waiting requests/.test(r.error.message) ? 'Only waiting requests can be reviewed.' : 'Could not save.');
    return true;
  });
