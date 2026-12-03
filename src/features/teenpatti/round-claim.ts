/** Server-side helpers that keep Teen Patti rounds and chips safe from two actions landing at once. They need migration 0028 (no fallback). */
type Admin = any;

/**
 * Claims a round for ONE action: version N becomes N+1 only if it is still N. Whoever loses the race gets false ("Table changed, retry").
 */
export async function claimRound(admin: Admin, roundId: string, version: number): Promise<boolean> {
  const r = await admin.from('tp_rounds').update({ version: version + 1 }).eq('id', roundId).eq('version', version).select('id');
  if (r.error) throw new Error(r.error.message);
  return (r.data?.length ?? 0) === 1;
}

export type ChipResult = { ok: boolean; balance?: number; duplicate?: boolean; reason?: string };
/** Takes chips off a person: the player's row is locked in the database, never below 0, the same reference never twice. */
export async function debitChips(admin: Admin, userId: string, amount: number, description: string, roundId: string, reference: string): Promise<ChipResult> {
  const r = await admin.rpc('tp_debit_chips', { p_user: userId, p_amount: amount, p_desc: description, p_round: roundId, p_ref: reference });
  if (r.error) throw new Error(r.error.message);
  return r.data as ChipResult;
}
/** Pays the pot to the winner exactly once per round. */
export async function payPot(admin: Admin, userId: string, roundId: string, amount: number, description: string): Promise<{ ok: boolean; paid?: boolean; balance?: number }> {
  const r = await admin.rpc('tp_pay_pot', { p_user: userId, p_round: roundId, p_amount: amount, p_desc: description });
  if (r.error) throw new Error(r.error.message);
  return r.data as { ok: boolean; paid?: boolean; balance?: number };
}
