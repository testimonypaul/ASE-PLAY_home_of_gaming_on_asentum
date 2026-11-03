# Wormhole City real-time arena relay

This Cloudflare Worker + Durable Object relays competitor movement and city-object swallow events to every connected player in the same competitive match.

## Deploy

From this directory in Codespaces:

```bash
cd realtime
npm install
npx wrangler login
npx wrangler deploy
```

Wrangler will print a Worker URL similar to `https://wormhole-city-realtime.<account>.workers.dev`. The frontend WebSocket URL is that same URL with `wss://` and the `/ws` path, for example:

```env
VITE_WORMHOLE_REALTIME_URL=wss://wormhole-city-realtime.<account>.workers.dev/ws
```

For production, set `ALLOWED_ORIGINS` in `wrangler.toml` to the exact Pages/site origins separated by commas, then deploy again.

## Important boundaries

- The Asentum contract remains authoritative for paid entry, the 2-minute lobby, the 2-minute match, score submission and prizes.
- The relay only synchronizes visual player state (position, size, score display) and swallow animations. It does not sign transactions or decide winners.
- The current score contract accepts player-claimed scores. Keep this testnet-only until server/contract-verifiable gameplay proofs are implemented.
- The Worker currently accepts wallet and match IDs supplied by the browser; it is a prototype transport, not cryptographic wallet authentication. Do not treat relay messages as proof of match membership or as payout evidence. Before production use, add wallet-signed room authentication and abuse controls.
- All participants in a match use the same deterministic city seed, so a swallowed city object disappears for everyone.
