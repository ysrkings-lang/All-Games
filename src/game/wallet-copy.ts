// The one sentence every game shows about its coins. It follows the two switches in social-policy.ts, so the screens never promise
// something that is switched off.
import { DEPOSITS_ENABLED, WITHDRAWALS_ENABLED } from './social-policy';

export function coinsRule(deposits: boolean = DEPOSITS_ENABLED, withdrawals: boolean = WITHDRAWALS_ENABLED): string {
  if (deposits && withdrawals) return 'Coins are one wallet for all JSK games. Deposit coins on the Deposit page; winnings are coins in that wallet and can be withdrawn under the withdrawal rules (the free welcome coins can be played, but are withdrawable only after your first purchase).';
  if (deposits) return 'Coins are one wallet for all JSK games. Deposit coins on the Deposit page. Coins are for play and cannot be withdrawn.';
  return 'Coins are one wallet for all JSK games and are for play only: they cannot be withdrawn. Deposits are coming soon.';
}
