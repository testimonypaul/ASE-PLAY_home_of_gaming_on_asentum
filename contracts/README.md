# Wormhole City contract notes

- The Asentum team has confirmed the deployed Wormhole City V12 testnet contract at `ase1evme33asdn5mmz6v53zug0wvv6vnc7e7sep805`.
- The frontend uses this existing contract; reactivation does not deploy, initialize, migrate, or replace it.
- The frontend policy guard expects 10 ASE arena entry, 5 ASE practice entry, a minimum of 2 players, and a 120-second score-submission window. The frontend checks the deployed contract's on-chain minimum and uses it for lobby guidance; the contract's on-chain policy remains authoritative.
- Existing matches, scores, entry balances, prizes, and refunds remain governed by V12.

## Concurrent lobbies

V12 maintains one shared *waiting* lobby at a time. Once its countdown expires, that match continues under its own match ID and a new waiting lobby can open while the earlier match is playing. The frontend deliberately allows only one unresolved paid match per wallet, so a wallet already playing must finish or resolve its active match before entering another.

## Realtime relay

The Cloudflare Worker synchronizes visual match state only. It does not authorise ASE payments, settle matches, or determine prizes/refunds. The Asentum V12 contract remains authoritative for all paid gameplay and claims.
