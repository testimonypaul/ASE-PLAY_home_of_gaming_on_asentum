# AseFlip $PLAY contract — testnet draft

This is a separate PLAY-denominated wager contract. It does not replace or modify the existing native-ASE AseFlip contract or its frontend.

## Fixed rules

- Network: Asentum testnet only, chain ID 1423. The contract rejects initialization and writes on another chain.
- Token: official $PLAY ARC-20 token, 18 decimals, fixed to ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp.
- Minimum wallet balance: 5,000 PLAY, checked before the wager is transferred.
- Allowed stakes: 500, 1,000, 2,000, 5,000 or 10,000 PLAY.
- Allowed multipliers: 1.5x, 2x, 2.5x, 3x, 4.5x or 5x.
- Maximum gross payout: 50,000 PLAY. Gross payout includes the original stake.
- PLAY house edge: 0 bps. PLAY wager fee: 0 bps.
- Settlement maturity: 3 blocks after the wager.
- Player refund: the full stake can be reclaimed after 60 blocks if the play is still pending.

All wager amounts passed to the contract are integer token base units (18 decimals), as decimal strings. Never pass PLAY amounts as JavaScript floating-point numbers.

## Required transaction flow

### 1. Deploy and initialize

Deploy contracts/ase-flip-play.js on Asentum testnet. Call init(resolverAddress) immediately after deployment. The resolver is the address authorized to publish seed commitments; omit it or use the owner address to make the owner the resolver.

Initialization checks that the fixed token contract reports 18 decimals. The contract code is immutable after deployment, so inspect the source and address before funding it.

### 2. Fund the PLAY bankroll

The bankroll owner first calls the PLAY token's approve method, setting this wager-contract address as spender for the desired base-unit amount. The owner then calls fundBankroll(amountBaseUnits).

Only tracked funds above all pending gross payout reservations can be withdrawn. The getAccounting() view returns the storage-backed tracked balance, reserved liability and free surplus only. Asentum view calls cannot make cross-contract ARC-20 calls, so read the live token balance separately by calling the official PLAY token's balanceOf(gameContractAddress). The view marks the live balance and unsolicited donations as unavailable rather than presenting a stale value. Transaction methods independently verify the live token balance with _assertSolvent() before accepting or moving funds.

### 3. Prepare one play commitment

Before a player's wager, the resolver generates a fresh 32-byte secret using a cryptographically secure random generator. Keep the secret private until settlement.

For a 64-character lowercase hexadecimal secret, compute:

- seedHash = SHA256("ASEFLIP-PLAY-SEED-V1|" + houseSeed)

The resolver calls commitSeed(playerAddress, playId, seedHash). The player address is bound to the commitment. Each play ID and seed hash can only be used once. Cancelled seed hashes remain burned and cannot be reused.

### 4. Player approves and wagers

The player must have at least 5,000 PLAY before the wager and must approve this contract to spend the selected stake. The player then calls:

playPlay(playId, playerSeed, stakeAmountBaseUnits, multiplierHundredths)

playerSeed must be a fresh 32-byte hexadecimal value. The stake must be one of the five fixed amounts and the multiplier must be one of the six fixed multipliers. The contract checks bankroll collateral before collecting the stake with ARC-20 transferFrom.

The contract reserves the full gross payout for every pending play. A wager cannot start if the tracked bankroll plus the new stake cannot cover all existing reservations and the new maximum payout.

### 5. Reveal and settle

After the maturity block, anyone can submit settlePlay(playId, houseSeed). The contract verifies the commitment and derives:

resultHash = SHA256("ASEFLIP-PLAY-RESULT-V1|" + houseSeed + "|" + playId + "|" + playerSeed)

The 256-bit result is compared with floor(2^256 * 100 / multiplierHundredths). This gives the selected multiplier's fair win probability. A win pays stake × multiplier; a loss pays zero. No fee is deducted from either result. The contract records the result hash on-chain.

### 6. Recover an unresolved play

If the resolver does not reveal, only the player can call refundPlay(playId) after the stored 60-block refund window. The full stake is returned, and the payout reservation is released. A refunded play pays no fee.

## Critical security limitation

This is operator-assisted SHA-256 commit/reveal, not a trustless random beacon or VRF. The player chooses their seed after the resolver commitment, so the resolver cannot change its committed secret after the wager is placed. However, once the player seed is public, the resolver can calculate the outcome and could withhold a winning reveal. The 60-block refund path protects the stake from being locked forever, but it does not guarantee the player receives a winning payout. The resolver's liveness and honesty remain trusted assumptions.

Asentum's contract environment currently documents no native randomness primitive. Do not describe this draft as fully provably fair, do not deploy it for mainnet or real-value wagering, and do not enable public PLAY wagering until the design receives independent security review and a stronger randomness/liveness design.

## Contract interface

Owner: init, fundBankroll, syncDonations, withdrawSurplus, setPaused, setResolver.

Resolver: commitSeed, cancelSeedCommit.

Player: playPlay, refundPlay.

Permissionless settlement: settlePlay.

Views: getPolicy, getAccounting, getPlay, getCommit, getOwner, getResolver, getPaused, getTokenAddress, getBlock. getAccounting is storage-only and does not return a live ARC-20 balance; read token.balanceOf(gameContractAddress) separately.

## Local checks

Run the repeatable Node.js mock tests from the repository root:

    node --check contracts/ase-flip-play.js
    node --check contracts/test/ase-flip-play.test.mjs
    node --test contracts/test/ase-flip-play.test.mjs

These tests use a mocked ARC-20 token and injected contract globals. They are useful regression checks, but are not a substitute for execution in the Asentum VM.

## Verification status

The source has passed JavaScript syntax parsing and a local mocked ARC-20 call-flow test covering initialization, bankroll funding, player approval, commitment, wager, settlement, refund and accounting. That mock is not the Asentum VM and is not an audit. The contract has not been deployed, initialized, funded or tested against the live $PLAY token on-chain.
