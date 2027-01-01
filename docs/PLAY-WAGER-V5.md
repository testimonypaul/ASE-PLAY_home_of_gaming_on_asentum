# $PLAY AseFlip V5 — contract/frontend interface

## Deployment discipline
V5 is preview-only. Do not change the production ASE-PLAY site or the V4 deployment. Deploy this contract only after its source and tests have been reviewed. Configure the preview with `VITE_PLAY_FLIP_V5_CONTRACT_ADDRESS`. Do not ship the frontend until the owner confirms the V5 contract deployment and explicitly asks to ship.

## Final requirements
- No resolver, house wallet, or seed-provider wallet.
- Permissionless `settlePlay(playId)` after the configured three-block maturity.
- `getAccounting()` is read-only and must appear in the IDE Read panel. Its body is intentionally self-contained and contains no `storage.set` or `emit`; it reads the actual ARC-20 balance and reserved liabilities.
- Owner bankroll funding is the dApp's `fundBankroll(amount)` action, implemented as one direct ARC-20 wallet transaction: `PLAY_TOKEN.transfer(V5_CONTRACT_ADDRESS, amount)`. No `approve`, allowance, `transferFrom`, or second V5 transaction is involved. This is necessary because ARC-20 `transfer` spends the connected wallet's own balance; a V5 contract call cannot debit an EOA directly without allowance.
- Player wagers still use the player's one-time ARC-20 allowance because the V5 contract pulls the player's stake atomically during `playPlay`. This is distinct from owner bankroll funding.

## Contract methods
- Writes: `init()`, `playPlay(playId, playerSeed, amount, multiplierHundredths)`, `settlePlay(playId)`, `setPaused(paused)`, `syncBankroll()`, `emergencyRecover(to, amount)`.
- Reads: `getPlay(playId)`, `getAccounting()`, `getConfig()`, `getOwner()`, `getPaused()`, `getOpenPlay(player)`.
- No game-contract `fundBankroll` method is exposed: the frontend action of that name sends the direct ARC-20 `transfer` transaction from the owner's wallet.

## Security note
The existing V4 block timestamp/number SHA-256 outcome source remains testnet-only and is predictable/manipulable. V5 is not suitable for real-value wagering or mainnet without a secure randomness redesign and independent audit.
