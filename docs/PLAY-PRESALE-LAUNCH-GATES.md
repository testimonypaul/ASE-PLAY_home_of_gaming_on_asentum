# $PLAY Presale — deployment, operations and testnet launch gates

## Network and status

All current work is for **Asentum testnet, chain ID 1423**. Testnet ASE and testnet $PLAY are test assets, not real-value assets. This branch is a review/preview branch only. It has not been deployed to Asentum testnet and no token creation, token transfer, presale purchase, ASE collection, liquidity addition or lock has been performed by these source changes.

The public /play-presale page must keep purchases disabled until both deployed contracts, their initializer owner, token supply, escrow inventory, and end-to-end transactions are checked.

## Fixed tokenomics

| Item | Fixed term |
| --- | ---: |
| Total $PLAY supply | 100,000,000 |
| Team reserve | 20,000,000 (20%), initially unlocked |
| Initial liquidity token amount | 2,000,000 PLAY, from the 20M team allocation |
| Future activities reserve | 15,000,000 (15%); planned six-month lock from public market launch |
| Presale allocation | 65,000,000 (65%) |
| Presale price | 0.005 ASE per PLAY |
| Purchase fee | 8%, added on top of the buyer's selected base amount |
| Minimum base purchase | 5 ASE |
| Maximum base purchase per transaction | 50,000 ASE |
| Lifetime wallet gross cap | 50,000 ASE, including purchase fees |
| Presale duration | Exactly seven days from configured start time |
| Base-proceeds hard cap | 325,000 ASE |
| Immediate delivery | 50% of each buyer's PLAY allocation |
| Deferred allocation | 50%, divided into five equal weekly tranches |
| Gameplay requirement | Owner records each wallet/tranche eligibility; buyer claims only after that tranche's time gate |

The 8% fee is calculated separately and added to the base purchase. A buyer's cumulative wallet cap counts **base amount plus fees**. The sale hard cap counts base proceeds only. The contract uses round-up fee calculation, so the fee is never rounded below 8%.

A 5 ASE base purchase quotes 1,000 PLAY, charges a 0.4 ASE fee (5.4 ASE gross), sends 500 PLAY immediately, and reserves 500 PLAY for five 100-PLAY weekly tranches, subject to eligibility and maturity.

The target initial AseDex pool ratio is about 0.0075 ASE/PLAY (1.5× the 0.005 presale price), with a planning amount of **2,000,000 PLAY plus approximately 15,000 ASE**. This is a liquidity target, not a guaranteed market price, floor, profit or return. Pool trades can move the price.

## Contract architecture

### 1. Fixed-supply PLAY token

Deploy contracts/play-token.js as the $PLAY ARC-20 token. It implements the ARC-20 interface and adds an explicit burn(amount) method plus supportsPlayPresaleBurn() for the presale integration.

The token has:
- Fixed metadata: ASE-PLAY Community Token, symbol PLAY, 18 decimals.
- Fixed supply: exactly 100,000,000 PLAY.
- No public mint method and no owner minting function.
- Standard transfer, approve, transferFrom, balanceOf, allowance, name, symbol, decimals, and totalSupply methods.
- burn(amount) burns only the caller's own balance, reduces total supply by exactly that amount and emits the standard Transfer event to zero. The presale contract can therefore burn only the unsold PLAY it actually holds.

ARC-20 requires normal transfer(0x0, amount) to revert and does not define a standard burn() function. Do not substitute a zero-address transfer for a burn. The accompanying token contract is intentionally used so the unsold-token finalizer has a known burn extension to call.

### 2. Presale contract

Deploy contracts/play-presale.js. It:
- Verifies exact PLAY total supply, 18 decimals, symbol PLAY, and the burn-extension support method.
- Requires exactly 65,000,000 PLAY to be funded before the owner activates the sale.
- Charges exactly 8% on top of the buyer's base amount, capped by a lifetime gross wallet limit.
- Sends 50% immediately and records the other 50% as five weekly gameplay-gated buyer liabilities.
- Keeps native ASE proceeds and fees in the presale contract for manual owner withdrawals.
- Closes at the earlier of the 325,000 ASE base hard cap or the scheduled seven-day end. If the hard cap is hit early, that block timestamp starts all five vesting clocks.
- Finalizes only the unsold portion of the 65M presale allocation. It burns half through the PLAY token's burn() extension and sends the other half to the owner-selected liquidity recipient. Outstanding buyer claims remain reserved. Any extra PLAY mistakenly sent to the sale contract is not swept into the unsold split.

## Critical: configure the initializer before deployment

Asentum deployment and initialization are separate steps. An uninitialized contract can be initialized later, so **do not deploy with an open initializer**.

1. Convert the intended owner wallet to its lowercase 0x hex address.
2. In both contracts/play-token.js and contracts/play-presale.js, replace REPLACE_WITH_DEPLOYER_HEX_ADDRESS with that exact owner hex address.
3. Confirm both source files contain the exact same 0x address. Do not use an ase1 address in the source constant.
4. Deploy the PLAY token from that owner wallet, then call the standard ARC-20 initializer from the same wallet: init("ASE-PLAY Community Token", "PLAY", "18", "100000000000000000000000000"). The contract rejects any different metadata, decimals or supply.
5. Read back owner(), name(), symbol(), decimals(), totalSupply(), and balanceOf(owner). Confirm owner() equals the configured owner, and the supply and owner balance are exactly 100M PLAY at 18 decimals.
6. Deploy the presale contract from that same owner wallet and immediately call init(tokenAddress, "18", saleStartsAtMs) from that same wallet. Use the PLAY token's 0x contract address and a future sale-start Unix timestamp in **milliseconds**. The presale independently reads PLAY owner() and reverts unless it matches the configured presale owner.
7. Read getState() and confirm owner, token, tokenBurnSupported, supply, seven-day start/end and the initial sale status before funding inventory.

The initializer constant is a deliberate source-level deployment setting, not a runtime admin field. If the wrong wallet is configured, initialization will fail; correct the source and redeploy rather than trying to bypass the guard.

## Token distribution and sale setup

After the fixed-supply token is initialized, its full 100M supply is in the designated initializer wallet. Make the allocations as separate, manually verified transfers:
1. Transfer exactly 65M PLAY to the presale contract.
2. Keep the 20M team reserve separate. The planned 2M liquidity allocation is taken from this team reserve, not added on top of supply.
3. Keep 15M PLAY for future activities. At public market launch, the plan is to create a six-month AseLock v2 token lock. Verify the exact lock type, beneficiary and release semantics before confirming it.
4. Keep transfer receipts and check balances after every allocation.
5. In the admin panel, confirm the presale contract holds exactly 65M PLAY and activate the sale before the scheduled seven-day window ends. Activation can occur after the start time if the scheduled end has not passed, but purchases remain unavailable until the contract is activated.

## Manual ASE custody

The presale contract deliberately does not forward any principal or fee automatically. All native ASE paid by buyers remains in the contract until the recorded owner calls:

withdrawAse(destination, amountAseWei)

The destination and amount are transaction inputs each time. The owner can use this to move the desired amount to a treasury wallet or a wallet used to fund liquidity. The transfer must not exceed the current native ASE balance. Never assume that a direct transfer to a pool contract is equivalent to adding liquidity; use the official AseDex interface and verify reserves and LP receipts.

The admin page also supports manual native ASE transfers from the connected wallet and manual PLAY token transfers. Each action needs a fresh wallet approval and confirmed transaction receipt. No amount or recipient is silently prefilled.

## Gameplay vesting and buyer claims

Each buyer receives 50% immediately. The other 50% is divided into five equal tranches, each equal to 10% of the buyer's original total allocation.

The first weekly clock starts seven days after the actual sale close:
- if the presale sells out early, the close is recorded in the hard-cap purchase block;
- otherwise, the close is the scheduled end of the seven-day sale.

Each purchase accrues its own five tranche amounts to the buyer's wallet. The contract aggregates those fixed amounts per wallet and week, rather than recalculating old tranches from the buyer's later cumulative purchases. This prevents repeated buys during the seven-day sale from changing the size of a previously accrued weekly release. The owner records eligibility for each buyer and week with setGameplayEligibility(walletAddress, trancheNumber, eligible). The public page reads:
- total PLAY allocated to the wallet;
- its remaining locked PLAY;
- each week's amount and unlock date;
- whether a week is approved, matured, claimed or claimable.

The buyer calls claimVested() to receive any matured and approved unclaimed tranches. A tranche cannot be claimed twice. This initial design uses trusted owner review for gameplay eligibility; it does not claim to be an automated game oracle.

## Admin panel controls

The PLAY operations tab is in the separate testimonypaul/aseflip-control-center repository on branch feature/play-liquidity-admin, with its own draft PR. It is intended for testnet only and includes:
- configured token/presale addresses, owner verification and live balances/accounting;
- manual wallet ASE send, manual presale ASE withdrawal and manual PLAY transfer;
- owner-only sale activation, pause/resume and unsold finalization;
- per-wallet, per-week gameplay eligibility;
- external official AseDex and AseLock links for pool and lock operations.

The panel must not claim that an AseDex pool or AseLock position exists until its own official UI shows the confirmed position and the corresponding transaction receipt. LP add/remove and token/LP lock calls are not fabricated in the admin interface.

## Required testnet acceptance checks

Run these tests on Asentum testnet using the exact deployed source and keep the transaction hashes and receipts.

### Token tests
1. Only the configured initializer can call init("ASE-PLAY Community Token", "PLAY", "18", "100000000000000000000000000"); a different wallet must fail. Confirm owner() returns that exact wallet.
2. A second init() must fail.
3. Confirm the exact supply is 100000000000000000000000000 raw units, decimals are 18, symbol is PLAY, and all supply starts at the intended owner.
4. Test normal transfer, self-transfer, zero transfer to a non-zero wallet, approve, transferFrom and allowance decrement.
5. Confirm transfer to the zero address reverts.
6. Test burn(amount): only caller's own balance is reduced; totalSupply reduces exactly; Transfer-to-zero burn event is emitted; insufficient balance reverts.

### Presale tests
1. A non-configured wallet cannot initialize. The configured owner can initialize once; a second initialization fails.
2. Try wrong token, wrong decimals, wrong symbol, wrong total supply, and a token without the burn extension; initialization must fail.
3. Activation fails unless the contract holds exactly 65M PLAY. It succeeds once the exact allocation is funded.
4. Test scheduled sale start/end, activation after start but before end, purchases before start, after end, while paused and after the hard cap.
5. For 5 ASE base purchase, attach exactly 5.4 ASE; expect 1,000 PLAY allocated, 500 delivered immediately and 500 locked.
6. Test fee rounding, underpayment, overpayment, minimum base amount, transaction maximum and gross wallet cap including fees.
7. Confirm hard cap counts base proceeds only and a purchase cannot take proceeds above 325,000 ASE.
8. Confirm immediate delivery is exact and token balance/total supply are unchanged by ordinary transfers.
9. Test each tranche's weekly maturity, owner eligibility true/false, double-claim rejection and claiming multiple matured tranches together.
10. Verify the vesting start date uses the actual hard-cap close if the hard cap is reached early; otherwise it uses the scheduled end.
11. Withdraw selected ASE amounts to selected wallets; check unauthorized owner reverts and insufficient balance reverts.
12. Finalize unsold after expiry and after hard-cap completion. Check outstanding buyer claims remain escrowed, exactly half of unsold supply is burned using burn(), half goes to the selected recipient, totalSupply falls by the burn amount, and extra tokens sent to the presale contract are not swept.
13. Test finalization is one-shot and owner-only.
14. Check all emitted events, contract balances, native ASE amounts and receipts.

### UI and admin tests
1. Test fee-on-top calculation with multiple values, including 5 ASE and high precision values; compare the exact gross total with the transaction attached value.
2. Confirm wallet cap uses lifetime gross spend, including fees, across multiple purchases.
3. Confirm no purchase button is active until the contract is configured, initialized, activated and on-chain status is active.
4. Confirm the public page reads the correct wallet address, total purchase, remaining locked allocation and five-week schedule.
5. Claim one matured approved tranche; confirm the page refreshes balance and marks that week claimed.
6. Test stale RPC, read errors, rejected wallet approvals, reverted transactions, and slow receipts.
7. In admin, test owner/non-owner controls, cancel transaction confirmation without clearing entered forms, receipt success flags, manual destinations/amounts, and refresh after success.
8. Verify the admin UI reports failed token reads or missing burn support instead of enabling finalization.

## Official references

- ARC-20 standard: https://www.asentum.com/standards/arc-20
- Asentum IDE and contract deployment/init behaviour: https://www.asentum.com/docs/guides/ide
- Asentum wallet connect contract calls and receipt flow: https://www.asentum.com/docs/guides/wallet-connect
- AseDex pools: https://asedex.asepad.fun/pools
- AseLock v2: https://aselock.asepad.fun/

## Remaining gates — do not launch until every applicable item passes

- [ ] Replace the initializer address in both contract source files with the intended owner's 0x address.
- [ ] Validate and deploy the PLAY token on Asentum testnet; run all token tests.
- [ ] Validate and deploy the presale on Asentum testnet; run all presale tests.
- [ ] Confirm both contract owners and token burn support on chain.
- [ ] Fund exactly 65M PLAY and verify the presale escrow balance.
- [ ] Build and test the public app and separate admin app against those testnet addresses.
- [ ] Complete end-to-end purchase, fee, wallet-cap, claim, withdrawal and unsold-finalization tests.
- [ ] Verify the actual AseDex pool and AseLock position in their official interfaces.
- [ ] Confirm final team/future-reserve custody and lock destinations.
- [ ] Keep all changes off main until the complete test matrix passes.
