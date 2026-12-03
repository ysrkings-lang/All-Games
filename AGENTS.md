<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Rummy rules live in pure modules under src/game (engine, table, arrange) with vitest tests; the UI only calls them, so rules stay testable and can move to a server later.
- The table locks landscape via Fullscreen + Screen Orientation APIs inside the Play tap, with a CSS-rotation fallback, because browsers only allow the lock after a tap.
- Use the generated Lovable Cloud integration for accounts and persistent state, preserving bearer middleware and CSRF protection, because managed credentials and session handling must stay consistent.
- Account and room operations use authenticated server functions with protected role and membership checks; private game state never has browser SELECT access, so other hands stay hidden.
- Online matches use optimistic versioned state commits and polling-based reconnect/timeout advancement, so stale or concurrent moves cannot overwrite a newer turn.
- Wallet and referral credits are database-atomic with unique provider references, while role-checked adjustments are audited, so unverified client claims cannot mint coins.
- Owner admin accounts are provisioned once using a secure initial-password secret and managed auth, never public signup or a client-side role grant; later password changes occur only inside the authorized admin panel.
- Coin pricing, table limits, and fallback timing use the pure coin-policy module and concrete tests; signup credit is a wallet-insert trigger, so profile retries cannot award the bonus twice.
- Online matchmaking uses a transaction-level lock per mode, capacity, and coin level and excludes expired waiting rooms, so concurrent players join the same eligible table rather than split rooms.
- Social matches do not charge or settle coins; promotional grants use the audited atomic adjustment function.
- Financial endpoints and database writes are disabled by the social-policy guard and validation triggers; historical payment records remain read-only.

- Match commits atomically record immutable deal history and final per-player statements through a database trigger, so concurrent polling cannot duplicate results.
- Online actions return verified player-safe state directly into the room query cache, avoiding a second blocking read after every move.
- Server match state owns turn speed and within-match result countdowns; client clocks only display server-relative time.

- Free tournaments use database-transactional brackets advanced only by verified statement winners; entering each next table requires an explicit player action.
- Player complaints and game issues are owner-private records; administrative resolutions use an atomic audited database function.
- AI opponents live in src/game/ai.ts and decide from their own hand, wild rank and open card only, so they never see hidden cards and follow the same rules as humans.
- The deal animation replays the real server deal (hand sizes, wild) and never alters game state, so visuals cannot diverge from or delay the actual game.
