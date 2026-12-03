# JSK Rummy: accounts, coins, admin and online play

## What players get
- Sign in with email/password, Google or Lovable; each player has a profile, coin balance, and referral code.
- The home screen shows coins plus Add Coins, Watch Ad, Online, Friends Room, Refer and Profile buttons.
- Proposed affordable coin packs: ₹29 = 300 coins, ₹59 = 750 coins, and ₹99 = 1,500 coins. Admin can change prices and offers. The ₹29 starting price leaves room for the ₹25 referral reward, before operating costs.
- Automatic checkout is your confirmed choice. Players select a UPI app through a supported provider checkout; the payment service must verify the amount and order before coins are credited. Opening or returning from a UPI app is never proof of payment.
- Your UPI ID is yeedishyamsaikumar@okicici, but that ID alone cannot support automatic verification. A provider may settle into its registered bank account rather than directly into this UPI ID; confirm that during provider setup.
- You confirmed you are an individual based in India. Both eligibility checks recommended Paddle with extra review for the referral reward and personal UPI destination; approval is not guaranteed, and UPI support is not established. Recommend Paddle for review first, but do not enable or promise the requested UPI flow until its support is confirmed and you consent to provider setup. No real charges before connection, approval, and verification testing. Until connected, purchases clearly show unavailable, not simulated success.
- Coins are for entertainment only: no cash winnings or withdrawals.
- Game modes: Points, Deals x2, and Deals x3. Deal matches carry a fixed chip pool across exactly 2 or 3 deals, show match totals, and determine the match winner after the last deal; match chips stay separate from the purchased wallet balance.
- JSK logo on the table and on every card back.
- Rewarded ads: add the entry point and admin reward settings, but keep earning unavailable until a rewarded-ad provider is connected. Only verified completion credits coins; no countdown, fake ad, or generic AdSense placement awards coins.

## Online and friends
- Online matchmaking waits briefly for real players. If none join, computer players fill the open seats, clearly marked "Bot". Hiding them would mislead paying players.
- Friends Room creates a 6-character code and a share link. A WhatsApp button shares the link, and opening it joins the room after sign-in.
- The game server controls the deal, turns, and moves, so players stay in sync and can reconnect. Opponents' hands and the closed deck never reach other players' browsers.

## Referrals
- A referral link records the new player's referrer when they sign up.
- After the friend's first provider-verified purchase, the referrer earns exactly one ₹25 reward. Self-referrals, duplicate purchases, and repeated callbacks cannot create extra rewards. Refunds/disputes flag unpaid rewards for review.
- The referrer saves their account holder name, account number, and IFSC code. Admin sees pending rewards and marks them paid after a manual bank transfer.

## Admin
- A small lock icon at the bottom of the home screen opens a separate admin username and password sign-in.
- The admin panel can change the admin password, edit coin packs, offers and prices, review verified orders, adjust player coins with a reason, manage room settings, mark referral rewards paid, and set ad reward amounts. Changes are audited; admin cannot grant themselves or ordinary users unrestricted access through an editable profile.
- Provision the initial admin securely through managed account creation and a protected role assignment, not a public "become admin" signup or published default password. Password changes require the current password and are presented only inside the admin panel.
- Username-only admin access uses a managed account alias; no email recovery exists for that alias. Document an owner-controlled recovery process without exposing it to players.

## Technical details
- Lovable Cloud tables: profiles, user_roles, wallets, coin_ledger, coin_packs, payment_requests, ad_claims, referrals, payout_details, rooms, room_players, and game_state.
- Coins change only through server functions, logged in a ledger. All tables use row-level security.
- Admin authentication uses managed Cloud Auth; roles live in a separate protected user_roles table and every privileged action checks that role on the server. No custom password storage, hardcoded credentials, or client-only permissions.
- Multiplayer stores private authoritative state separately from player-safe views. Version-checked atomic moves prevent duplicate actions and conflicting turns; secure shuffling and server-controlled computer turns reuse the tested rules modules. Realtime signals trigger owner/member-scoped refreshes without broadcasting hidden cards.
- Purchases store server-computed prices, pending orders, provider identifiers and idempotent fulfilment. Wallet credit and the first-purchase referral reward commit atomically after verified payment. Private payout details are never sent through invite links or realtime updates.
- Keep existing landscape orientation and stable drag/group behaviour while changing the source of game state.

## Build order and checks
1. Accounts, profiles, session-aware sign-out and secure admin provisioning.
2. Wallet ledger, editable packs/offers, branded cards and tested deal-match rules.
3. Authoritative online games and friends-room invites, tested with two separate player sessions and refresh/rejoin.
4. Automatic checkout and referral accounting after provider connection; private bank payout requests and manually recorded transfers.
5. Verified rewarded ads after provider connection.

Add tests for the exact 2/3-deal limit, ₹25 reward on only the first verified purchase, non-redeemable coins, duplicate-payment protection, hidden-hand access, and admin-only edits. Verify purchase → wallet balance → referral reward through the UI, plus multiplayer draw/discard and reconnection on desktop and phone-sized landscape screens.

## What needs an outside service
- Automatic UPI checkout: a UPI-capable payment provider connection and product approval for an individual seller in India. Paddle is the eligibility recommendation, with extra review for paid rummy coins, the personal UPI destination and cash referral rewards; approval is not guaranteed. A test environment precedes live verification.
- Actual ad-funded coin rewards: a supported rewarded-ad account with verifiable completion. Ads do not generate revenue before this is connected.
- Automated bank transfers are not assumed: initially you send referral payouts yourself, then record the transfer reference in admin.

Lovable Cloud has been connected; the existing game is still unchanged. The remaining features above are the implementation plan, not completed functionality.
