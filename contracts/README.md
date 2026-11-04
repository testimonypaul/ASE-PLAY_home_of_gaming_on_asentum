# Wormhole City contract notes

- The current frontend is configured for the deployed Wormhole City V12 testnet contract.
- Keep the existing V12 contract address and records unchanged while the Asentum team prepares its contract update.
- Do not deploy, initialize, or switch to another contract from this repository as part of the maintenance work.
- Before reopening Wormhole City, obtain the new contract address and deployment instructions directly from the Asentum team, then verify the contract policy, entry/practice flow, active matches, score submission, and prize/refund claims on testnet.

## Concurrent lobbies

V12 maintains one shared *waiting* lobby at a time. Once its countdown expires, that match continues under its own match ID and a new waiting lobby can open while the earlier match is playing. The frontend deliberately allows only one unresolved paid match per wallet, so a wallet already playing must finish or resolve its active match before entering another.

## Realtime preview

The realtime Worker is a preview relay for visual multiplayer state. It does not settle matches, authorise payments, or provide payout evidence. It is not deployed to production as part of this work. Do not use it for production play until wallet-signed room authentication, on-chain participant checks, rate limits, reconnect controls, and abuse protections are implemented and tested.
