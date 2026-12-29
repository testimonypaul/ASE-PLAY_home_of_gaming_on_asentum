# AseFlip $PLAY V3 — player flow

This is a new immutable contract source for the preview-only PLAY AseFlip integration. It replaces the player-facing seed-commit flow used by V2.

## Deploy and initialize

1. Deploy `contracts/ase-flip-play-v3.js` to Asentum testnet (chain ID 1423).
2. Call `init()` once, with no arguments.
3. Fund the new contract's PLAY bankroll using the owner wallet:
   - approve the V3 contract on the official PLAY token for the amount to fund;
   - call `fundBankroll(amountBaseUnits)`.
4. Set Cloudflare Pages **Preview** variable `VITE_ASEFLIP_PLAY_CONTRACT_ADDRESS` to the new V3 contract address, then redeploy the preview.

The previous V2 contract is immutable and cannot be upgraded in place. Do not point this V3 frontend at the old V2 address.

## Player transaction flow

- First use: the player grants a capped reusable allowance of 100,000 PLAY to the V3 contract. This is a one-time approval until the allowance is consumed or revoked.
- Each new round: the player signs one `playPlay(playId, playerSeed, stakeAmountBaseUnits, multiplierHundredths)` transaction. The contract checks the existing allowance and transfers the stake with ARC-20 `transferFrom` inside that same transaction.
- No player-facing `commitSeed` call exists in V3. There is no resolver wallet check and no house-seed transaction.
- After three blocks, the round is settled with `settlePlay(playId)`, matching native-ASE AseFlip's separate settlement step. The player signs this settlement call in the current browser flow.
- A player can reclaim the full stake using `refundPlay(playId)` after the 60-block refund window if the round remains pending.

ARC-20's standard interface has `approve` and `transferFrom`, but no standard permit/approve-and-call method. A new game contract cannot combine the first-time approval with the initial wager without token-level signature support. The reusable allowance avoids asking for approval on every ordinary wager.

## Rules retained

- 5,000 PLAY minimum wallet balance.
- Fixed wagers: 500, 1,000, 2,000, 5,000 or 10,000 PLAY.
- Multipliers: 1.5x, 2x, 2.5x, 3x, 4.5x or 5x.
- Zero house edge and zero fee.
- 50,000 PLAY maximum gross payout.
- Three-block settlement maturity and 60-block refund window.

## Important

V3 uses the same block-context-derived testnet settlement style as the existing native-ASE AseFlip. It is not secure VRF and must remain testnet-only. The multiplier animation is display-only; the on-chain settled roll and payout remain authoritative.

Mocked regression tests:
```sh
node --check contracts/ase-flip-play-v3.js
node --check contracts/test/ase-flip-play-v3.test.mjs
node --test contracts/test/ase-flip-play-v3.test.mjs
```
