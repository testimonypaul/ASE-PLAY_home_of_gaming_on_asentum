# ASE Flip PLAY v3 — testnet contract draft

This is a separate testnet deployment candidate. It does not modify the existing ASE-only ASE Flip contract or the existing Wormhole City deployment.

## Fixed configuration

| Setting | Value |
|---|---|
| Network | Asentum testnet (chain ID 1423) |
| Wager token | `$PLAY` |
| Token address | `ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp` |
| Token address (contract-call hex) | `0x2bda01c4e1d6d61652a1646734c9035fdd5d9783` |
| Minimum wager | 1 PLAY |
| Maximum wager | 100 PLAY (current test cap) |
| Multiplier range | 1.01x–50.00x |
| Wager fee | 0 |
| Referral fee | 0 (no referral fee path) |
| Configured house edge | 0 (no edge parameter or fee deduction path) |
| Reward period | 14 days, measured from contract initialization |
| Volume reward distribution | Manual; no prize-pool transfer is performed by this contract |

For a multiplier `M` expressed in hundredths, the contract samples uniformly from `[0, M)` and wins when the sample is below `100`. Gross payout is `stake * M / 100`. This gives an expected gross return equal to the stake before token-base-unit rounding. Stakes must be divisible by 100 base units so payout arithmetic is exact at the contract's unit precision.

## Player flow

1. The player grants the game contract a PLAY allowance once.
2. Each wager calls `betToken(playId, playerSeed, multiplierHundredths, amount)` and pulls the exact PLAY amount with `transferFrom`.
3. The contract reserves the maximum gross payout before accepting the wager.
4. A permissionless `settle(playId, seed)` call verifies the house's pre-committed SHA-256 seed and settles the outcome. A keeper/house service should submit this call; the player does not need to sign a settlement transaction.
5. If no valid reveal is submitted before the 10-minute deadline, anyone can call `forceSettle(playId)`. The player receives the full reserved maximum payout. This deliberately penalizes house non-reveal and ensures a pending wager is not indefinitely locked.

A seed commitment must be on-chain for at least 10 blocks before a wager can consume it. Commits are consumed in FIFO order. The contract will not let the house pick a commitment after the player's wager data is visible on-chain. The read method `getCommitQueue()` exposes the next queue index, queued count and next maturity block for the house service and UI.

## Randomness classification

This contract implements SHA-256 commit–reveal with a maturity delay and a player-protective non-reveal penalty. It is **not a VRF**: there is no VRF public key, proof object, or on-chain VRF proof verifier in the supplied friend's source or in this draft. Do not describe it as a VRF integration. A true VRF upgrade requires the actual provider's proof format, public-key/verification code, and compatible Asentum verification support.

The supplied Chicken Road sample is not copied verbatim. In particular, its default `rtpPpm` is 980,000 (98% RTP / 2% edge), its default `refBps` is 100 (1% referral), and its `forceSettle()` path pays a claimed payout without validating the revealed crash result. This draft removes fee/referral configuration and uses a separate, explicit non-reveal penalty for ASE Flip.

## Emergency recovery

`emergencyRecover(to, aseAmount)` is one owner action. It pauses new PLAY wagers, recovers only the lesser of (a) actual PLAY balance above outstanding reserved player liabilities and (b) tracked bank balance above those liabilities, then transfers the explicitly supplied native ASE amount. If the contract is already undercollateralized, it still pauses but recovers zero PLAY. Reveals and forced settlements remain available while paused. There is no method to sweep reserved player payouts.

The frontend must read the contract's native ASE balance before calling `emergencyRecover`, and pass no more than that balance. The test harness records the native transfer call, but does not model a real chain native-balance check. Foreign ARC-20 tokens sent to this contract by mistake can be handled through `rescueForeignToken`; the PLAY token itself cannot use that bypass.

## 14-day volume board

The contract records each wager once it is finally settled (win, loss, or house-non-reveal forced settlement). Refunded or failed transactions do not count because they never create a settled round. It accumulates per-wallet PLAY wager volume in 14-day periods and exposes `leaderboard(period, offset, limit)` plus `getPeriodVolume(period, player)`.

This is only the volume ledger. The 1,000,000 PLAY reward pool and winner payments remain manual/off-chain as requested; there is no automatic reward distribution method.

## Test run

From this directory's parent repository root:

```powershell
node contracts/test/ase-flip-play-v3.test.mjs
node --check contracts/ase-flip-play-v3.js
```

The local harness checks the SHA-256 test vector, seed maturity, token allowance/pull, win/loss settlement, reserve accounting, volume tracking, force settlement, emergency pause/recovery, and that pending player liabilities remain protected. This is a local mock-token harness, not a substitute for an Asentum VM test or a live testnet campaign.

## Before deployment

- Verify on-chain that the supplied PLAY token implements the expected ARC-20 `balanceOf`, `approve`, `allowance`, `transferFrom`, and `transfer` methods and returns `true` on successful token transfers.
- Verify the source hash of this file after deployment.
- Deploy and initialize only on testnet first.
- Fund the PLAY bankroll, set the house wallet, and submit a mature seed queue before enabling wagers.
- Keep the 100 PLAY test cap until the complete testnet campaign and independent contract review pass.
- Do not merge this contract into the production app or use mainnet funds based only on local tests.