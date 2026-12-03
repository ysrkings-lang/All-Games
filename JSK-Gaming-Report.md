# JSK Gaming – Work Report (30 Nov 2026)

Live site: https://yeedigames.com

## 1. What is live now
- **JSK Gaming hub** at `/` – one home page with four games: Rummy, Teen Patti, Aviator, Roulette. All four tiles open (no "Coming Soon").
- **Rummy** moved to `/rummy` (all earlier Rummy work kept).
- **Teen Patti** `/teenpatti` – free virtual chips (25,000 welcome chips, once). Computer players are tagged **AI**.
- **Aviator** `/aviator` – free play credits (10,000, once), 18+ confirmation, limits and self-exclusion.
- **Roulette** `/roulette` – free practice chips (100, once), betting table and wheel.
- Teen Patti, Aviator and Roulette use free chips/credits only: no deposits or withdrawals in them.

## 2. One common sign-in / sign-up for every game
- A single JSK Gaming page: Display name, Email, Password (8+), required "18 or older" checkbox, Continue with Google, Forgot password.
- Same page from every game; only the line under the logo names the game.
- The separate Teen Patti and Aviator sign-up pages were removed.
- Hub **Register** now opens "Create your account"; **Login** opens "Welcome back" (this was a bug, fixed).
- Teen Patti asks once, inside the game, for a table username and avatar.

## 3. Rummy table fixes
- "YOUR TURN · select a card to discard · 23s" banner now stays on one line.
- **Discard** button moved to the right of the open deck (online and practice tables).

## 4. Rules kept
- Rummy money rules unchanged (2 coins = ₹1; deposits/withdrawals handled manually by admin; welcome 100 coins not withdrawable until a first purchase).
- Chip tables (Rummy part A) remain hidden on the live site.
- Database changes were only made through numbered migrations applied by the owner (0021–0026).

## 5. Testing
- Type check clean; unit tests: 299 passed, 2 skipped.
- Browser tests (real database, temporary users deleted afterwards) passed for: hub, shared sign-in for all four games, Register/Login buttons, admin login link, Teen Patti, Aviator, Roulette, withdrawals, table layout, friends room.
- Live check (signed out): `/`, `/rummy`, `/teenpatti`, `/aviator`, `/roulette` all load; each game sends a visitor to the shared sign-in page naming that game; no "Coming Soon" left; server health checks passed.

## 6. Not yet checked / open items
- Owner confirmed all four games open on the live site. Signed-in play of Teen Patti, Aviator and Roulette was tested by automated tests locally; I have not run it myself on the live site (needs the owner's login).
- Google sign-in on the live site not re-tested after this deploy (verified up to Google's page locally).
- Admin panels for Teen Patti, Aviator and Roulette (and Roulette CMS/support) are not built yet.
- Migration 0023 (database guard for the welcome-coin rule) is optional; applied status unconfirmed (the app code already enforces the rule).
- Teen Patti chip handling is not atomic (acceptable for free chips only).
