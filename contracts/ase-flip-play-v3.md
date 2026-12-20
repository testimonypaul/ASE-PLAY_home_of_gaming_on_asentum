# ASE Flip PLAY v3 — testnet contract draft

This is a separate testnet deployment candidate. It does not modify the existing ASE-only ASE Flip contract or the existing Wormhole City deployment.

## Fixed configuration

| Setting | Value |
|---|---|
| Network | Asentum testnet (chain ID 1423) |
| Wager token | `$PLAY` |
| Token address | `ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp` |
| Token address (contract-call hex) | `0x2bda01c4e1d6d61652a1646734c9035fdd5d9783` |
| Minimum wallet holding | 5,000 PLAY before each wager |
| Minimum wager | 500 PLAY |
| Maximum wager | 10,000 PLAY |
| Available multipliers | 1.5x, 2x, 2.5x, 3x, 4.5x, 5x only |
| Maximum gross payout | 50,000 PLAY |
| Wager fee | 0 |
| Referral fee | 0 (no referral fee path) |
| Configured house edge | 0 (no edge parameter or fee deduction path) |
| Reward period | 14 days, measured from contract initialization |
| Volume reward distribution | Top 10 wallets share 1,000,000 PLAY per 14-day period; manual distribution only |

For a multiplier `M` expressed in hundredths, the contract samples uniformly from `[0, M)` and wins when the sample is below `100`. Gross payout is `stake * M / 100`. This gives an expected gross return equal to the stake before token-base-unit rounding. Stakes must be divisible by 100 base units so payout arithmetic is exact at the contract's unit precision.

## Player flow

1. Before opening a wager, the player's on-chain PLAY wallet balance must be at least 5,000 PLAY. The check happens in the contract before any wager transfer.
2. The player grants the game contract a PLAY allowance once (up to 10,000 PLAY).
3. Each wager calls `betToken(playId, playerSeed, multiplierHundredths, amount)` and pulls the exact PLAY amount with `transferFrom`.
3. The contract reserves the maximum gross payout before accepting the wager.
4. A permissionless `settle(playId, seed)` call verifies the house's pre-committed SHA-256 seed and settles the outcome. A keeper/house service should submit this call; the player does not need to sign a settlement transaction.
5. If no valid reveal is submitted before the 10-minute deadline, anyone can call `forceSettle(playId)`. The player receives the full reserved maximum payout. This deliberately penalizes house non-reveal and ensures a pending wager is not indefinitely locked.

A seed commitment must be on-chain for at least 10 blocks before a wager can consume it. Commits are consumed in FIFO order, and consumed queue payloads are deleted while used-hash markers remain to prevent reuse. The contract will not let the house pick a commitment after the player's wager data is visible on-chain. The read method `getCommitQueue()` exposes the next queue index, queued count and next maturity block for the house service and UI.

## Randomness classification

This contract implements SHA-256 commit–reveal with a maturity delay and a player-protective non-reveal penalty. It is **not a VRF**: there is no VRF public key, proof object, or on-chain VRF proof verifier in the supplied friend's source or in this draft. Do not describe it as a VRF integration. A true VRF upgrade requires the actual provider's proof format, public-key/verification code, and compatible Asentum verification support.

The supplied Chicken Road sample is not copied verbatim. In particular, its default `rtpPpm` is 980,000 (98% RTP / 2% edge), its default `refBps` is 100 (1% referral), and its `forceSettle()` path pays a claimed payout without validating the revealed crash result. This draft removes fee/referral configuration and uses a separate, explicit non-reveal penalty for ASE Flip.

## Emergency recovery

`emergencyRecover(to, aseAmount)` is one owner action. It pauses new PLAY wagers and recovers only the actual PLAY token balance above outstanding reserved player liabilities, then transfers the explicitly supplied native ASE amount. The stored bankroll figure is synchronized to the real token balance after recovery. If the contract is already undercollateralized, it still pauses but recovers zero PLAY. Reveals and forced settlements remain available while paused. There is no method to sweep reserved player payouts.

The frontend must read the contract's native ASE balance before calling `emergencyRecover`, and pass no more than that balance. The test harness records the native transfer call, but does not model a real chain native-balance check. Foreign ARC-20 tokens sent to this contract by mistake can be handled through `rescueForeignToken`; the PLAY token itself cannot use that bypass.

## 14-day volume board

The contract records each wager once it is finally settled (win, loss, or house-non-reveal forced settlement). Refunded or failed transactions do not count because they never create a settled round. It accumulates per-wallet PLAY wager volume in 14-day periods and exposes `leaderboard(period, offset, limit)` plus `getPeriodVolume(period, player)`.

The leaderboard is ordered by each wallet's total settled PLAY wagering volume for the active 14-day period. The top 10 wallets share the 1,000,000 PLAY reward pool after the period closes. Reward amounts and transfers remain manual/off-chain as requested; there is no automatic reward distribution method.

## Test run

From this directory's parent repository root:

```powershell
node contracts/test/ase-flip-play-v3.test.mjs
node --check contracts/ase-flip-play-v3.js
```

The local harness checks the SHA-256 test vector, seed maturity, token allowance/pull, win/loss settlement, physical-balance solvency, bankroll synchronization, reserve accounting, volume tracking, force settlement, emergency pause/recovery, and that pending player liabilities remain protected. This is a local mock-token harness, not a substitute for an Asentum VM test or a live testnet campaign.

## Before deployment

- Verify on-chain that the supplied PLAY token implements the expected ARC-20 `balanceOf`, `approve`, `allowance`, `transferFrom`, and `transfer` methods and returns `true` on successful token transfers.
- Verify the source hash of this file after deployment.
- Deploy and initialize only on testnet first.
- Fund the PLAY bankroll with the planned amount (approximately 2,000,000 PLAY or less), confirm the accounting invariant, set the house wallet, and submit a mature seed queue before enabling wagers.
- Verify the 5,000 PLAY wallet-holding gate and each allowed multiplier against the deployed source hash.
- Confirm the 50,000 PLAY gross payout reserve is funded before enabling the 10,000 PLAY / 5x maximum wager.
- Do not merge this contract into the production app or use mainnet funds based only on local tests.