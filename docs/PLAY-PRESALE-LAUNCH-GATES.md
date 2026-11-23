# $PLAY Presale — AsePad token factory + testnet launch gates

## Network and status

All current work targets **Asentum testnet, chain ID 1423**. AsePad currently deploys its Standard and Tax ARC-20 tokens on testnet. Testnet balances and pools are for testing, not real-value assets.

This branch is a review/preview branch only. It has not been deployed to Asentum testnet. No $PLAY token has been created, no sale inventory has been funded, and no ASE has been collected or moved by these source changes.

## Fixed tokenomics

| Item | Fixed term |
| --- | ---: |
| Total $PLAY supply | 100,000,000 |
| Team reserve | 20,000,000 (20%), initially unlocked |
| Initial liquidity token amount | 2,000,000 PLAY, from the 20M team allocation |
| Future activities reserve | 15,000,000 (15%); planned six-month AseLock token lock from public market launch |
| Presale allocation | 65,000,000 (65%) |
| Presale price | 0.005 ASE per PLAY |
| Purchase fee | 8%, added on top of the buyer's base amount |
| Minimum base purchase | 5 ASE |
| Maximum base purchase per transaction | 50,000 ASE |
| Lifetime wallet gross cap | 50,000 ASE, including purchase fees |
| Presale duration | Exactly seven days from the configured start |
| Base-proceeds hard cap | 325,000 ASE |
| Immediate delivery | 50% of each buyer's allocation |
| Deferred allocation | 50%, divided into five equal weekly tranches |
| Gameplay requirement | Owner records each wallet/tranche eligibility; buyer claims after both the time gate and approval |

The 8% fee is calculated separately and added to the buyer's base purchase. The lifetime wallet cap counts **base plus fees**. The hard cap counts base proceeds only. Fee rounding is rounded up, never below 8%.

A 5 ASE base purchase quotes 1,000 PLAY, adds a 0.4 ASE fee (5.4 ASE gross), sends 500 PLAY immediately, and reserves 500 PLAY for five 100-PLAY weekly tranches, subject to gameplay approval and maturity.

The target initial AseDex pool ratio is approximately 0.0075 ASE/PLAY (1.5× the presale price), with a planning amount of **2,000,000 PLAY plus approximately 15,000 ASE**. This is a target starting ratio, not a guaranteed market price, floor, profit or return. Pool trades can move the price.

## Token creation — use AsePad Standard Token

**Do not deploy a custom PLAY token contract.** Create the token through the official AsePad token factory:

- Open https://create.asepad.fun/
- Select **Standard Token**.
- Do not select **AsePad Launch**: that is a bonding-curve launch with its own automatic market/graduation flow, which is not our chosen presale design.
- Do not select **Tax Token**: the presale is designed around a plain token without a DEX tax.
- Use the planned metadata: name **ASE-PLAY Community Token**, ticker **PLAY**, decimals **18**, initial supply **100,000,000**.
- Set the final logo and socials carefully. The AsePad docs say token metadata cannot be edited after launch.
- Review both wallet prompts. AsePad documents Standard and Tax creation as a two-transaction factory flow: one prepares the token and the other activates it.
- Confirm the token receives the AsePad **Verified** badge, copy its token contract address, and verify the live token page/explorer before funding the presale.

AsePad's Standard Token is a plain token sent to your wallet; it has no price until you create and seed a pool on AseDex. That fits this plan: the presale sets the initial sale terms, while you manually create and manage the $PLAY/ASE pool later.

AsePad's Standard Token factory is the source of the token. The presale does not need a custom token source file or token-specific owner getter. It reads only the standard ARC-20 token methods and uses the standard `transfer(to, amount)` method.

## Critical: configure and deploy the presale

The presale still has a source-configured owner initializer because Asentum deployment and `init()` are separate calls.

1. Convert the wallet that will own the presale/admin operations to its lowercase 0x hex address.
2. In `contracts/play-presale.js`, replace `REPLACE_WITH_DEPLOYER_HEX_ADDRESS` with that exact address.
3. Create the AsePad Standard Token with the same wallet if convenient, so the token's initial 100M balance is already in the wallet that will distribute the allocations. A token-owner getter is not required by ARC-20 and the presale does not assume one.
4. Deploy `contracts/play-presale.js` from the configured owner wallet and immediately call:
   `init(tokenAddress, "18", saleStartsAtMs)`
   Use the AsePad token's 0x contract address and a future Unix timestamp in **milliseconds**.
5. The presale reads the token's standard `name()`, `symbol()`, `decimals()`, and `totalSupply()`. It requires a non-empty name, ticker `PLAY`, 18 decimals (or the configured decimals) and exactly 100,000,000 PLAY total supply.
6. Read `getState()` and verify the presale owner, token address, token metadata, supply, seven-day start/end and initial status before sending any tokens.

The AsePad factory transaction initializes/activates the token through its verified template. Do not call a separate token `init()` yourself after AsePad creation.

## Token allocation and sale activation

After AsePad creates the token, verify the owner wallet holds exactly 100M PLAY at 18 decimals. Then make separate, manually reviewed transfers:

1. Transfer exactly **65,000,000 PLAY** into the presale contract.
2. Keep **20,000,000 PLAY** as the team reserve. The planned 2M initial pool amount comes from this 20M, not on top of it.
3. Keep **15,000,000 PLAY** for future activities. At public market launch, the plan is a six-month AseLock v2 Token Lock. Verify the amount, beneficiary and release date before confirming.
4. Check the wallet and presale balances after each transfer and save the transaction hashes.
5. In the admin panel, load the AsePad token and presale addresses. Confirm the standard ARC-20 metadata and exactly 65M PLAY in escrow. The owner can then activate the sale while the scheduled end remains in the future.

The token's total supply remains 100M after these transfers. Token transfers change holder balances, not total supply.

## AseDex liquidity — manual by design

When ready to seed the market:

1. Open https://asedex.asepad.fun/pools.
2. Choose the AseDex venue, enter the AsePad PLAY token address as Token A and pair it with native ASE.
3. Choose the fee tier after reviewing the options. AseDex shows fee tiers in the create-pool form.
4. Enter the actual token and ASE deposits you intend to contribute. The planning target is 2M PLAY plus approximately 15K ASE, but the form will not prefill or send those amounts.
5. Confirm the pool creation/add-liquidity transactions in the wallet.
6. Verify the resulting PLAY/ASE pool, actual reserves, LP balance and transaction receipts in AseDex.

Do not send ASE or PLAY directly to an exchange contract as a substitute for the AseDex pool creation/add-liquidity flow.

## Manual ASE custody

Buyer principal and the 8% fees stay in the presale contract. Nothing is automatically routed to a treasury or LP wallet.

The recorded owner manually calls:

`withdrawAse(destination, amountAseWei)`

The recipient and amount are selected for each transaction. Withdraw only the amounts you intend to send. Use the official AseDex interface for actual liquidity operations.

## Gameplay vesting and buyer claims

Each purchase gives the buyer 50% immediately. The other 50% is divided into five equal tranches, each equal to 10% of that purchase's total allocation.

Each purchase accrues its own five tranche amounts. That keeps an earlier purchase's tranche amount unchanged if the same wallet buys again later in the seven-day sale.

The weekly clock starts seven days after the actual sale close:
- If the hard cap is reached early, the close block timestamp is recorded and starts the vesting clock.
- Otherwise, the scheduled seven-day end starts the clock.

The owner records per-wallet/per-week gameplay eligibility with `setGameplayEligibility(walletAddress, trancheNumber, eligible)`. The public page reads the wallet's total allocation, remaining locked PLAY and the five weekly release dates/statuses. The buyer calls `claimVested()` to collect any approved, matured and unclaimed tranches.

This initial design uses owner-reviewed gameplay eligibility. It is not an automated gameplay oracle.

## Unsold token split and dead-address transfer

After the sale has ended or reached the hard cap, the owner can call:

`finalizeUnsoldTokens(deadAddress, liquidityRecipient)`

The contract:
- Reserves outstanding buyer vesting claims first.
- Calculates unsold supply as 65M presale allocation minus sold tokens; accidental extra tokens sent to the presale are not included.
- Sends 50% of genuinely unsold PLAY to the owner-entered **non-zero dead/burn address**.
- Sends the other 50% to the owner-entered liquidity recipient.
- Checks the exact token balances moved and records both destinations on-chain.

**Important distinction:** ARC-20 requires a normal transfer to the zero address to revert. Its standard interface does not require a `burn()` method. Therefore this presale uses an ordinary transfer to a user-supplied, non-zero dead address; it does **not** reduce `totalSupply()`. The balance is only permanently inaccessible if the supplied address is genuinely unrecoverable. The UI does not prefill a dead address or claim to verify that it is unspendable. Confirm the exact address before signing. If you require an actual total-supply burn, we must verify a burn method supported by the exact AsePad token template first; do not infer it from a dead-address transfer.

## Admin panel controls

The separate `testimonypaul/aseflip-control-center` repository contains the **PLAY liquidity & locks** tab on `feature/play-liquidity-admin`. It supports:
- Live ARC-20 metadata, token balances, presale status/accounting, owner verification and exact 100M/65M supply checks.
- Manual ASE send from the connected wallet, manual withdrawal from presale escrow and manual PLAY transfers.
- Owner-only sale activation, pause/resume and per-wallet weekly gameplay eligibility.
- Unsold finalization with two manually entered, non-zero destinations: a dead address and a liquidity recipient.
- Links to the official AseDex and AseLock v2 interfaces.

The admin panel cannot prove that an arbitrary non-zero address is a true dead address. It warns about this and requires the operator to supply both destinations.

AseDex pool operations and AseLock token/LP locks are deliberately handled in their official UIs until the exact pool/locker write calls and approval flow have been tested end to end.

## Required testnet acceptance checks

Run these on Asentum testnet and save the transaction receipts.

### AsePad token checks
1. Create a **Standard Token**, not a bonding-curve launch and not a Tax Token.
2. Verify the AsePad Verified badge and contract source/template.
3. Read `name()`, `symbol()`, `decimals()`, `totalSupply()`, and `balanceOf(owner)`.
4. Confirm symbol PLAY, 18 decimals, exactly 100M PLAY supply and the entire initial balance in the creator wallet.
5. Test wallet-to-wallet transfer, zero amount transfer to a non-zero address, approve/allowance/transferFrom.
6. Confirm transfer to the zero address reverts.
7. Test transfer to the chosen non-zero dead address only with a small test amount first. Confirm its balance increases and totalSupply remains unchanged.

### Presale checks
1. Only the configured presale initializer can call `init()`; a different wallet and a second initialization must fail.
2. Try a wrong token, wrong decimals, wrong symbol, wrong supply and malformed token address; initialization must fail.
3. Confirm activation fails until exactly 65M PLAY is in escrow; then activate it successfully.
4. Test sale start/end, pause/resume, purchases before start, after end and after the hard cap.
5. For a 5 ASE base purchase, attach exactly 5.4 ASE; expect 1,000 PLAY allocated, 500 immediate and 500 locked.
6. Test fee rounding, underpayment, overpayment, minimum amount, per-transaction maximum and lifetime gross wallet cap including fees.
7. Confirm hard cap counts base proceeds only and never exceeds 325,000 ASE.
8. Confirm repeated purchases accrue separate tranche amounts.
9. Test each tranche maturity, owner eligibility true/false, double-claim rejection and multiple matured claims.
10. Verify vesting uses the actual early hard-cap close when sold out, otherwise the scheduled end.
11. Withdraw manually selected ASE amounts to manually selected recipients; test unauthorized wallet and insufficient balance reverts.
12. Finalize after expiry and after hard-cap completion. Verify the exact 50/50 split, the dead address and liquidity recipient balances, reserved buyer claims, untouched stray tokens and one-shot finalization.
13. Confirm token `totalSupply()` remains unchanged by dead-address transfer. Do not describe this flow as a supply burn.
14. Check all emitted events, escrow balances and transaction receipts.

### UI and admin checks
1. Test purchase quote and fee-on-top values including 5 ASE and high precision inputs.
2. Confirm the lifetime cap includes all gross payments (base plus fee).
3. Confirm the public purchase button remains disabled until the presale is configured, funded, activated and on-chain status is active.
4. Verify the correct connected wallet's purchase history, locked amount and vesting schedule are displayed.
5. Claim a matured approved tranche and verify refreshed wallet balance/status.
6. Test RPC read failures, rejected signatures, reverts and delayed receipts.
7. In admin, test owner/non-owner controls, manual ASE/PLAY transfers, cancel confirmation preservation, exact dead/liquidity recipients and finalizer receipts.
8. Verify the admin does not claim a dead-address transfer reduced total supply.

## Official references

- AsePad Create Token: https://docs.asepad.fun/create-token
- AsePad platform contracts: https://docs.asepad.fun/contracts
- AseDex Pools: https://asedex.asepad.fun/pools
- AseLock token lock & vesting: https://docs.asepad.fun/token-lock
- ARC-20 standard: https://www.asentum.com/standards/arc-20
- Asentum Explorer: https://explorer.asentum.com/

## Remaining gates — do not launch until all applicable checks pass

- [ ] Create the 100M PLAY AsePad Standard Token and confirm its Verified badge.
- [ ] Verify token metadata, decimals, total supply and creator balance.
- [ ] Replace the presale `INITIALIZER_ADDRESS` with the intended owner's lowercase 0x address.
- [ ] Validate/deploy the presale to testnet and run the full contract test matrix.
- [ ] Transfer exactly 65M PLAY to presale escrow and verify the receipt.
- [ ] Build and test the public app and admin app against the exact testnet addresses.
- [ ] Complete purchase, fee, gross-cap, claims, manual withdrawals and dead-address finalization tests.
- [ ] Confirm the exact non-zero dead address is intentionally unrecoverable before finalization.
- [ ] Create and verify the AseDex PLAY/ASE pool via the official UI.
- [ ] Create the 15M PLAY six-month AseLock v2 token lock from public market launch and verify its lock record.
- [ ] Keep all work off `main` until every applicable test passes.
