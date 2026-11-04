# Wormhole City real-time arena relay

Cloudflare Worker + Durable Objects relay player names, movement, wormhole size, displayed score, presence, and synchronized city-object swallowing for one V12 match room. The preview implementation was exercised with the feature-branch Pages preview.

## Deploy / update the Worker

From Codespaces:

```bash
cd /workspaces/aseflip/realtime
npm install
npx wrangler deploy
```

Wrangler prints the Worker URL, for example `https://wormhole-city-realtime.<account>.workers.dev`. Use the actual URL printed by Wrangler.

The Worker origin allowlist includes the feature preview and the production Pages origin `https://aseflipgame.pages.dev`. Keep it aligned with the exact browser origin used by the Pages deployment.

## Cloudflare Pages variables

Set the following variable for both **Preview** and **Production**, replacing the example host with the actual deployed Worker host:

```env
VITE_WORMHOLE_REALTIME_URL=wss://wormhole-city-realtime.<account>.workers.dev/ws
```

This is a public WebSocket endpoint, not a secret. Redeploy the Pages build after changing it.

The V12 contract is configured separately with `VITE_WORMHOLE_CITY_CONTRACT_ADDRESS=ase1evme33asdn5mmz6v53zug0wvv6vnc7e7sep805`.

## Authority and limits

- Asentum V12 remains authoritative for paid entry, lobby/match deadlines, submitted scores, prize claims, and refunds.
- The relay synchronizes visual gameplay state. It does not settle matches, authorise payments, or provide payout evidence.
- Player names, movement, and wallet/match identifiers are client-supplied by this testnet implementation. Treat the relay as a gameplay-sync service, not as proof of wallet ownership or score validity.
- Match participants and outcomes must still be verified by the V12 contract. Do not rely on relay messages for financial decisions.
- State updates are sent at up to 20 per second and rendered with client-side interpolation/prediction. Swallow events are arbitrated per room so the same city object is not awarded twice.
