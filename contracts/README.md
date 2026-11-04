# Wormhole City contracts

## V12 and V13

- `wormhole_city_v12.js` is the currently deployed testnet contract. It uses a 120-second final score-submission window.
- `wormhole_city_v13.js` is the prepared successor. It keeps the 120-second lobby and 120-second match, but changes the final score-submission window to 30 seconds.

## Important deployment / migration notes

V13 is a **new contract**, not an upgrade to V12. Contract storage, match IDs, accounting balances, and outstanding payouts are not shared between the two deployments.

Do not switch the frontend contract address to V13 until all V12 matches have finished and every V12 prize or refund that users need to claim has been claimed. Keep the V12 address available for resolving any old match. Do not assume that deploying V13 moves V12 funds or match records.

After a separate V13 testnet deployment:
1. Initialize the new contract once with the authorized deployer wallet.
2. Read `getPolicy()` and verify `submitSeconds` is `30`, the entry fee is `10` ASE, practice fee is `5` ASE, minimum players is `3`, and the contract is not paused.
3. Test a complete match and the 30-second score deadline with test wallets.
4. Only after validation, update the **Preview** environment's `VITE_WORMHOLE_CITY_CONTRACT_ADDRESS` to the new V13 address and rebuild the Preview deployment.

Do not change the Production environment or deploy this contract to production as part of this preview work.

## Concurrent lobbies

V12/V13 maintain one shared *waiting* lobby at a time. Once its countdown expires, that match continues under its own match ID and a new waiting lobby can be opened while the earlier match is playing. The current frontend deliberately allows only one unresolved paid match per wallet, so a wallet already playing must finish/resolve its match before entering another.
