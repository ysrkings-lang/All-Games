/** Who may answer a Side Show request: only a person seated at that table and still playing the round (also when the challenged seat is a computer). */
export type SideShowCaller = { status: string; user_id: string | null } | null | undefined;
export function canAnswerSideShow(caller: SideShowCaller, target: { is_bot: boolean; user_id: string | null }): boolean {
  if (!caller || caller.status !== 'playing') return false;
  return target.is_bot || (target.user_id !== null && target.user_id === caller.user_id);
}
