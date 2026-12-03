# JSK Rummy expansion

- [x] Update online matchmaking to a 20-second wait and matching round-number coin tables up to 50,000; verified two real accounts, synchronized turns, and rejoin.
- [x] Add custom coin pricing: 10,000 for ₹40; 40% discount strictly above 25,000; verified prices and phone layout.
- [x] Add a one-time welcome credit for new accounts: now 100 coins (it was 50,000); verified new-player wallet, ledger, reload, and unchanged balance after matches.
- [x] Recharge rule: the player pays whole rupees from 200 to 50,000 and gets 2 coins per rupee. Seven quick buttons (200, 500, 1000, 3000, 10000, 20000, 50000) plus a box to type any amount; the server works out the coins. The old Starter / Value / Royal plans are no longer used.
- [ ] Deposit with recharge plans: /deposit page, UPI payment + 12-digit reference, admin approves on /admin-payments. Code done; migration 0015 (restores the coin-crediting function, lifts the insert block) written but NOT applied: waiting for review. Withdrawals are the next step (not started): request form, admin pays by hand.
- [ ] Automatic payments (CBS payment service): player pays on the service page, signed `collection.paid` webhook (/api/cbs-webhook) credits coins. Code + unit tests done; migration 0016 NOT applied (needs 0015 first); needs CBS_API_KEY / CBS_API_SECRET / CBS_WEBHOOK_SECRET in the env files and a real payment to confirm the webhook format (see gateway_events table).
- [ ] Withdrawals: /withdraw (amount, name, account twice, IFSC; 2 coins = ₹1, ₹200–₹50,000; coins held at once) and /admin-withdrawals (admin pays by bank transfer, enters UTR, marks paid, or rejects and coins return). Code + tests done; migration 0017 written, NOT applied. Not deployed.
- [x] Table levels fixed to 100, 500, 1000, 3000, 10000, 20000, 50000 (one list, TABLE_LEVELS). Migration 0014 (rooms rule, join_social_table, one-time "welcome credit") applied by the owner on 27 Nov 2026 and verified: invalid levels rejected, new account gets 100 once, balance stays 100 after playing a 100 table. The new lobby is not deployed to yeedigames.com yet.
- [x] Confirmed match coins are table levels only; no wallet deductions or prize pool.

- [x] Connect Lovable Cloud for accounts and persistent game data.
- [x] Confirm saved player profiles, entertainment-only coins, and automatic checkout.
- [x] Confirm the seller is an individual based in India and run payment eligibility checks.
- [x] Implement the agreed expansion scope with payments and ads held for verified providers.
- [x] Add player login, profiles, password recovery, and secure admin access.
- [x] Provision permanent admin username kingsindia with the securely supplied initial password.
- [x] Add persistent wallets, coin ledger, editable offers, and admin controls.
- [x] Add JSK branding to cards and the playing table.
- [x] Add tested 2-deal and 3-deal matches.
- [x] Add authoritative online matchmaking, disclosed computer fallback, and reconnection.
- [x] Add friends-room codes, auto-join links, and WhatsApp sharing.
- [x] Add first-purchase ₹25 referral rewards and private bank payout requests.
- [x] UPI/QR payments with admin approval (replaces automatic checkout).
- [ ] Connect verified rewarded ads: blocked on a supported rewarded-ad provider account.
- [x] Verify player profile save, ordinary-user admin rejection, permanent admin login/sign-out, editable offers, wallet ledger, two-player draw/discard/rejoin, and a complete two-deal bot match.
- [x] Retire real-payment and cash-referral verification: financial features are now disabled.
# RummyX brief (uploaded)
- [x] Write RummyX architecture, schema, API, engine design, roadmap and testing strategy document.
- [x] Keep the JSK Rummy name; RummyX brief adds modes only.
- [x] Pool 101/201, Best of Three with extra deciding deals, and free social tournaments implemented.
- [x] Add Pool 101 and Pool 201 modes (practice + online).
- [x] Limit tables to 2, 4 and 6 players.
- [x] Realistic computer-player names with subtle disclosure; remove "adding bots" wording.
- [x] Felt table with transparent JSK logo; fix game issues; Ace2Three-style polish.
- [x] Settings access regression tests (admin can read, players cannot).
- [x] Block play with "Insufficient coins" when wallet < table level.
- [x] Losers pay table level to the winner; leaving mid-match forfeits the table level.
- [x] Admin payment settings: UPI ID + QR code; player picks QR or UPI and submits a payment reference for admin approval.
- [x] Computer seats: random names + avatars, human-like pacing, occasional drops, no per-seat marker.
- [x] In-game chat for online tables.

# Advanced gameplay and player management
- [x] Disable monetary purchases, bank collection and cash referral payouts; preserve historical records.
- [x] Live server-authoritative scoreboard, pool remaining points, stable private aliases.
- [x] Automatic within-match next deals with configurable countdown; never auto-enter new sessions.
- [x] Server-controlled Fast 30s / Normal 60s timers and warnings.
- [x] Verified private results, deal history, statistics, date-filtered CSV/PDF statements.
- [x] Player dashboard, transaction history and session controls.
- [x] Admin operational dashboard, active tables, audit, configuration and account suspension.
- [x] Best of Three and tournament progression.
- [x] Measure performance and verify synchronized gameplay and statement access.

## Verification limits
- [ ] Authorized admin panel actions still need an admin-session check: requester account has no admin role; non-admin denial and settings-policy tests passed.
- [ ] Eight-player tournament and 4/6-seat online load testing: functional bracket tests passed, four-player tournament completed end to end; large-scale load environment not available.

## Smart game flow
- [x] 10-second result transition, AI engine with profiles, deal animation with skip, AI labels, tests
