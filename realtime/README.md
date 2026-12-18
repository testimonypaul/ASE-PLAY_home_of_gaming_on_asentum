# Wormhole City real-time arena relay

Cloudflare Worker + Durable Objects relay player names, movement, wormhole size, displayed score, presence, and synchronized city-object swallowing for one V12 match room. The Worker synchronizes visual state only. Updating `realtime/wrangler.toml` in Git does not update the deployed Worker; deploy it separately after reviewing the change.

## Deploy or update the Worker

From PowerShell on Windows:

```powershell
cd realtime
npm install
npm run deploy
```

Wrangler prints the deployed Worker URL. Use the actual hostname returned by Wrangler; do not copy an example hostname into production configuration.

The Worker origin allowlist is configured in `realtime/wrangler.toml`. Keep it aligned with the exact browser origins used by the current production site and approved previews. WebSocket handshakes from origins outside that list are rejected.

## Cloudflare Pages variables

Set the following variable for both **Preview** and **Production**, replacing the example host with the actual deployed Worker host:

```env
VITE_WORMHOLE_REALTIME_URL=wss://YOUR-WORKER.workers.dev/ws
```

This is a public WebSocket endpoint, not a secret. Redeploy the Pages build after changing it.

The V12 contract address and policy are configured in the frontend and must be verified against on-chain reads before a new test campaign.

## Persistent match display names

The Worker stores the latest display name and colour under a separate per-wallet profile key inside each match room. Disconnecting removes the live player state but does not remove that saved profile.

A public read-only lookup is available at:

```text
GET /profile?matchId=<match-id>&wallet=<ase1-wallet>
```

It returns the saved `wallet`, `name`, `color`, and `updatedAt` for that wallet in that match. The endpoint uses the same exact Pages-origin allowlist as the WebSocket. Profiles are only available for matches/players that have connected since the profile-persistence version was deployed; previously deleted ephemeral profiles cannot be reconstructed.

A privacy-safe room diagnostic is also available at:

```text
GET /status?matchId=<match-id>
```

It reports only counts — connected clients, saved live profiles, and players with position updates — without exposing wallet addresses or names. It can be opened directly in a browser to distinguish a Worker connection problem from a game-state/rendering problem.

The client keeps the same WebSocket while moving between the menu, lobby, and game for one match. The Worker also ignores stale close events from replaced connections, so an older socket cannot incorrectly announce that a still-connected player has left.

## Authority and limits

- Asentum V12 remains authoritative for paid entry, lobby/match deadlines, submitted scores, prize claims, and refunds.
- The relay synchronizes visual gameplay state. It does not settle matches, authorize payments, or provide payout evidence.
- Player names, movement, and wallet/match identifiers are client-supplied by this testnet implementation. Treat the relay as a gameplay-sync service, not as proof of wallet ownership or score validity.
- Match participants and outcomes must still be verified by the V12 contract. Do not rely on relay messages for financial decisions.
- State updates are sent at up to 20 per second and rendered with client-side interpolation/prediction. Swallow events are arbitrated per room so the same city object is not awarded twice.
