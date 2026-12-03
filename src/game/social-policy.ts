/** Legacy flag. Not used by the app: the old cash referral rewards and the manual payout/pack admin actions are refused in code by requireSocialOnly() whatever this says. The real switches are DEPOSITS_ENABLED and WITHDRAWALS_ENABLED below. */
export const FINANCIAL_FEATURES_ENABLED = true;
/**
 * Deposits (recharge plans paid by UPI and approved by an admin) are switched on in the code.
 * The database must allow them too: migration 0015 (not applied until the owner reviews it).
 */
export const DEPOSITS_ENABLED = true; // the owner's switch. false: the Coins page says "Coming soon" and the server refuses to start a payment. true: players can buy coins (CBS gateway)
/**
 * Withdrawal requests (the player asks, an admin pays by hand). The database needs migration 0017 (not applied until the owner reviews it).
 */
export const WITHDRAWALS_ENABLED = true; // the owner's switch. false: no cash-out and no Withdraw link anywhere. true: the Withdraw link shows and requests are paid by an admin by hand
export function requireWithdrawalsEnabled() {
  if (!WITHDRAWALS_ENABLED) throw new Error('Withdrawals are switched off.');
}
export function requireSocialOnly() {
  throw new Error('Withdrawals, bank details and cash rewards are disabled.');
}
export function requireDepositsEnabled() {
  if (!DEPOSITS_ENABLED) throw new Error('Deposits are switched off.');
}
export function turnWarning(seconds: number, turnSeconds: number) {
  return seconds <= 5 ? 'critical' : seconds <= (turnSeconds === 60 ? 15 : 10) ? 'warning' : 'normal';
}
/**
 * Rummy coin stakes (win/lose at the end of a match, migrations 0027 + 0034). true (owner, 2 Dec 2026): when a match ends every losing PERSON pays the table level
 * to the winning person (computers neither pay nor win), and the result screen shows +N / -N coins. false: matches are played, no coins move, nothing is shown.
 */
export const RUMMY_COIN_STAKES = true;
/**
 * The daily reward (20 coins a day, migration 0032). OFF (owner, 2 Dec 2026): nobody can claim it, no screen offers it, and the server refuses the claim.
 * The welcome 100 coins and the free top-up to 100 are separate and unchanged. Turn it on by setting this to true.
 */
export const DAILY_REWARD_ENABLED = false;
export function requireDailyRewardEnabled(enabled: boolean = DAILY_REWARD_ENABLED) {
  if (!enabled) throw new Error('The daily reward is switched off.');
}
/**
 * The free top-up to 100 coins (once a day when the balance is under 100, migration 0032). OFF (owner, 2 Dec 2026): the only free coins a player ever gets
 * are the 100 welcome coins. Nobody can claim it, no screen offers it, and the server refuses the claim. Turn it on by setting this to true.
 */
export const TOPUP_ENABLED = false;
export function requireTopUpEnabled(enabled: boolean = TOPUP_ENABLED) {
  if (!enabled) throw new Error('The free top-up is switched off.');
}
/** Whether a finished match moves coins (the flag is passed in so both values can be tested). */
export function coinStakesApply(enabled: boolean = RUMMY_COIN_STAKES): boolean {
  return enabled;
}
