# Wormhole City real-time arena relay

Cloudflare Worker + Durable Objects relay player names, movement, wormhole size, displayed score, presence, and synchronized city-object swallowing for one V12 match room.

## Preview deployment

From Codespaces:

```bash
cd realtime
npm install
npx wrangler login
npx wrangler deploy
```

Wrangler prints the Worker URL, for example `https://wormhole-city-realtime.<account>.workers.dev`. In Cloudflare Pages, add the following environment variable to the **feature branch preview** environment:

```env
VITE_WORMHOLE_REALTIME_URL=wss://wormhole-city-realtime.<account>.workers.dev/ws
```

Replace the example host with the actual Worker host. Redeploy the preview after changing the Pages environment variable. The current allowlist in `wrangler.toml` permits only the feature-branch Pages preview origin; change it deliberately when testing another preview origin.

## Important boundaries

- The currently deployed Asentum V12 contract remains authoritative for paid entry, lobby/match deadlines, submitted scores, and prize/refund claims until a separately deployed V13 is validated and deliberately selected. V13 source is prepared in `contracts/wormhole_city_v13.js`; it is not deployed by this Worker.
- Player movement is sent at up to 20 updates per second (50 ms) and rendered with client-side interpolation/prediction to reduce visible jitter.
- The relay synchronizes visual gameplay state. It does not settle matches, authorise payments, or provide payout evidence.
- Names and movement are browser-supplied preview data. The current Worker accepts wallet and match IDs supplied in WebSocket query parameters and does not verify signed wallet ownership or on-chain match membership.
- Keep this testnet/preview-only. Before production use, add wallet-signed room authentication, participant checks against V12, rate limits, reconnect/anti-abuse controls, and server/contract-verifiable gameplay proofs.
- Each match uses a deterministic city seed. Swallow events are arbitrated per room so the same city object is not awarded twice.
