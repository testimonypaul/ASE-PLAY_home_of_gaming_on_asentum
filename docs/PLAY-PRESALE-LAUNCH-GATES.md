# $PLAY Presale — economics, operations and testnet launch gates

## Network and status

All current development and validation is on **Asentum testnet** (chain ID 1423). Testnet ASE and testnet $PLAY are not real-value assets. This branch has not been deployed or validated on the Asentum VM. No token creation, allocation transfer, presale collection, liquidity addition or lock creation has been performed by these source changes.

The homepage flyer and `/play-presale` page are announcement and preview UI. Purchases must remain disabled until the deployed source, token, owner, inventory and test transactions are verified on testnet.

## Hardcoded tokenomics

These are the fixed terms compiled into the proposed sale contract:

| Item | Rule |
| --- | ---: |
| Total PLAY supply | 100,000,000 |
| Team reserve | 20,000,000 (20%), initially unlocked |
| Initial liquidity token allocation | 2,000,000 PLAY from the team reserve |
| Future activities reserve | 15,000,000 (15%), locked for six months from public market launch |
| Presale allocation | 65,000,000 (65%) |
| Presale price | 0.005 ASE per PLAY |
| Purchase fee | 8% added on top of the buyer's chosen base purchase |
| Minimum base purchase | 5 ASE |
| Maximum single base purchase | 50,000 ASE |
| Maximum lifetime gross wallet outlay | 50,000 ASE, including all 8% fees |
| Presale duration | Exactly seven days from the configured start |
| Sale hard cap | 325,000 ASE of base purchase proceeds |
| Immediate token delivery | 50% of the buyer's allocation |
| Deferred token allocation | 50%, split into five equal weekly tranches |
| Gameplay gate | Owner records eligibility for each wallet/tranche; holder claims only after the weekly time gate |

The base purchase amount determines the PLAY quote. The 8% fee is calculated separately and added to the attached ASE. Each buyer's cumulative **base + fees** must remain at or below 50,000 ASE. The UI and contract both enforce this rule.

At the maximum 50,000 ASE lifetime gross cap, the corresponding base spend is less than 50,000 ASE because the 8% fee is included in the cap. The sale contract also caps base proceeds at 325,000 ASE, corresponding to 65M PLAY at the fixed price.

The intended initial pool ratio is approximately 0.0075 ASE per PLAY (1.5× the 0.005 presale price). The initial liquidity planning target is **2,000,000 PLAY plus approximately 15,000 ASE**. This is a target pool deposit ratio, not a guaranteed market price, floor, profit, or return. Market trades can change the pool price immediately.

## Manual custody and operations policy

The presale contract deliberately retains native ASE collected from purchases, including the purchase fees. It does not automatically forward fees or principal to a fixed treasury or liquidity wallet.

The owner can call `withdrawAse(destination, amountAseWei)` to manually move any available amount of native ASE to a destination wallet or liquidity funding wallet. Amount and destination are transaction inputs, not fixed source-code allocations. A transfer only succeeds if the contract has enough native ASE. The owner must account for outstanding operational needs and obligations before withdrawing.

This design also allows the operator to top up a liquidity venue manually from an owner wallet using native testnet ASE. The admin interface must never hardcode transfer amounts or destination wallets. Every movement requires a fresh wallet approval, visible transaction preview and successful receipt.

The panel's intended controls are:
- live presale and token balances, sale totals, buyer vesting liabilities and owner status;
- manual native ASE transfer from the connected owner wallet;
- manual ASE withdrawal from the presale escrow, with editable destination and amount;
- manual PLAY token transfer from the connected token-holding wallet, with editable amount and recipient;
- owner activation, pause/resume and unsold-token finalization;
- owner recording of each wallet's five gameplay-eligibility flags;
- direct links to AseDex for liquidity pool management and AseLock v2 for token/LP locks.

AseDex and AseLock actions must use their verified current contracts and official UI until the exact deployed write method signatures and approval flow have been tested. Do not guess contract method names or simulate a completed liquidity removal/lock action in the panel. AseLock locks are deliberate custody restrictions: locked assets may be irretrievable before their release date.

## Token allocation and liquidity

1. Create a plain Standard ARC-20 token using the official AsePad factory. Do not use a tax-token template; the sale expects exact token delivery.
2. Verify token metadata, decimals, total supply and deployed source on the Asentum testnet explorer.
3. Keep the team reserve's 20M PLAY separate and transparent. The first 2M PLAY liquidity allocation is drawn from this 20M team reserve.
4. Keep 15M PLAY for future activities. At public market launch, create a six-month AseLock v2 token lock for this allocation. The current plan is a six-month lock/cliff, then full release; verify the UI's exact lock type and unlock semantics before creating it.
5. Transfer only the 65M PLAY presale allocation to the presale contract.
6. After the pool and liquidity amounts are available, create/manage the pool on AseDex. The initial planning target is 2M PLAY plus ~15K ASE, which approximates 0.0075 ASE per PLAY. This is not a price guarantee.
7. At presale finalization, the contract calculates unsold presale tokens after reserving every outstanding buyer vesting claim. It sends 50% of the genuinely unsold amount to the zero address and 50% to the owner-selected liquidity recipient. If the sale sells out, there will be no unsold balance to split.

The token standard's public ARC-20 interface does not itself promise an explicit burn method. The current contract models a burn as a transfer to the zero address; this must be simulated with the actual AsePad Standard Token on testnet before relying on it. If the token implementation rejects zero-address transfers, replace this burn path with a verified supported burn mechanism before deployment.

## Gameplay release mechanics

Each purchase allocates half the PLAY immediately and records the other half as a locked buyer liability in the presale contract. Five tranches each represent 20% of that locked half (10% of the original purchase allocation). The weekly time gates start after the presale end date.

The owner records verified game eligibility through `setGameplayEligibility(walletAddress, trancheNumber, eligible)` in the admin panel. The public presale page reads each connected wallet's remaining locked PLAY through `lockedOutstandingTokenUnitsOf(address)` and exposes a **Claim eligible weekly PLAY** action. The player calls `claimVested()` to receive matured tranches that are both time-unlocked and marked eligible; the page refreshes the locked balance and wallet balance after the confirmed receipt. This first version relies on trusted owner review for the gameplay decision; it is not a fully autonomous game oracle. An off-chain scoring/oracle design can replace this after its rules are specified and tested.

## Required contract and frontend validation

Before any deployment or purchase enablement, validate the JavaScript contract syntax and all method signatures in the exact Asentum VM version. Simulate at least:

1. Initialization by the intended owner, with verified token metadata and 100M supply; second initialization must fail.
2. Full 65M presale inventory funding and owner activation; activation with insufficient inventory must fail.
3. Sale start/end exactly seven days apart; purchases before start, after end, while paused and after hard cap must fail.
4. For a 5 ASE base purchase, buyer attaches 5.4 ASE; the token allocation is 1,000 PLAY, 500 delivered, and 500 locked.
5. Check ceil fee rounding, underpayment and overpayment reverts, and multiple purchases at the 50,000 ASE gross lifetime wallet boundary.
6. Confirm wallet cap counts base plus fees, while sale hard cap counts base proceeds only.
7. Exact token delivery and ARC-20 transfer semantics, including decimals and no transfer tax.
8. Non-owner rejection for all administrative methods.
9. Gameplay eligibility false/true, each weekly maturity gate, double-claim rejection and multiple matured tranche claims.
10. ASE withdrawal to a selected wallet, insufficient escrow balance rejection, and proof that amounts remain dynamic.
11. Per-wallet locked-claim getter before and after a weekly claim; verify the public page disables an empty claim and refreshes the balance after a successful receipt.
12. Unsold finalization after expiry and at hard cap; ensure outstanding locked buyer claims remain inside escrow.
13. Zero-address transfer behavior for the actual Standard Token; verify exact 50/50 split and recipient balance deltas.
14. Event payloads, contract balance deltas and transaction receipts.

The UI must also be tested for fee math, exact gross wallet cap, no purchase button while unconfigured, stale RPC errors and transaction failure messaging.

## Asentum deployment and initialization safety

Asentum documents that an uninitialized contract may be initialized by another caller. Deploy and initialize through the official atomic/bundled deployment flow, from the intended owner wallet. Do not deploy first and leave the contract uninitialized while preparing a later manual initializer call. Verify owner and both receipts immediately.

## Useful official references

- Asentum ARC-20: https://www.asentum.com/standards/arc-20
- AsePad token creation: https://docs.asepad.fun/create-token
- AsePad platform contracts: https://docs.asepad.fun/contracts
- AsePad AseLock: https://docs.asepad.fun/token-lock
- AseDex pools: https://asedex.asepad.fun/pools
- AseLock v2: https://aselock.asepad.fun/
- Asentum smart contract model: https://www.asentum.com/docs/concepts/contracts
- Asentum contract writing guide: https://www.asentum.com/docs/guides/writing-contracts

## Current uncompleted gates

- [ ] Create and verify the Standard PLAY token on Asentum testnet.
- [ ] Verify the deployed token's exact transfer-to-zero behavior.
- [ ] Validate the rewritten presale source on the matching Asentum VM.
- [ ] Complete all simulations above and inspect receipts/events.
- [ ] Implement and build the separate admin liquidity/locks tab.
- [ ] Verify AseDex pool create/add/remove flow and AseLock v2 lock flow on testnet.
- [ ] Confirm final team/future-reserve custody wallets and token transfer path.
- [ ] Only then configure the testnet deployment and run end-to-end test purchases.
