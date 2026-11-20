# $PLAY Presale — launch gates and contract plan

## Current status

The homepage flyer and `/play-presale` page are public announcement UI. The review branch now includes a parameterized Asentum sale contract and a frontend integration for live on-chain reads and purchases. It has **not** been deployed or validated on Asentum yet.

**Network warning:** AsePad currently labels its products as Asentum Testnet. The Asentum Explorer reports testnet chain ID `1423`. Any token, ASE payment or presale interaction on this environment is testnet activity, not a live-value sale. Do not treat testnet ASE or testnet $PLAY as real-value assets. Keep the page clearly marked testnet until the network, token and sale are approved for the intended launch environment.

## Token creation and verification

Use AsePad's **Standard Token** option for a plain token allocated to the creator's wallet. Do not choose **Tax Token**: the sale contract verifies that the buyer receives the exact quoted token amount, so transfer-tax behavior is deliberately rejected. Do not choose an AsePad bonding-curve launch unless the intended product is a public curve launch rather than a fixed-price ASE-PLAY presale.

AsePad documents that its Standard and Tax Token modes use its verified ARC20 factory template. The factory address currently published in AsePad's platform-contract reference is:

`ase1t76r7d2vaymuggt35e8jag8qpmd7p3cxazjtx9`

Before proceeding, confirm the token page shows the expected **Verified** status and inspect its deployed source on the explorer. Verify the exact deployed methods and events, including `name`, `symbol`, `decimals`, `totalSupply`, `balanceOf`, `transfer`, `approve`, `allowance`, `transferFrom`, `Transfer` and `Approval`.

ARC-20 is still published as a Draft standard. AsePad's factory documentation says it deploys verified Standard and Tax templates, but the actual token contract remains the source of truth. Do not assume every unrelated fungible token uses the same method shape.

Useful official references:
- Asentum ARC-20: https://www.asentum.com/standards/arc-20
- AsePad Create a Token: https://docs.asepad.fun/create-token
- AsePad Platform Contracts: https://docs.asepad.fun/contracts
- Asentum Smart Contract Model: https://www.asentum.com/docs/concepts/contracts
- Asentum Writing Contracts: https://www.asentum.com/docs/guides/writing-contracts

## Purchase architecture

`contracts/play-presale.js` is a dedicated fixed-price sale contract for the Asentum JavaScript VM.

1. Deploy the contract **with its one-time `init` call bundled immediately behind deployment in the same deployment flow**. Asentum documents that anyone can call an uninitialized contract's `init`; do not deploy first and leave it uninitialized while preparing a later manual call. Use the official deploy-and-init flow (which sends init immediately after deployment) and verify both receipts. `init` sets `owner` to the caller, so the bundled initializer must be sent from the intended presale owner wallet. Pass the verified token, treasury, token decimals, fixed price ratio, start/end timestamps, per-transaction limits, per-wallet ASE cap and total ASE hard cap.
2. The owner transfers the chosen $PLAY sale allocation from the token wallet to the deployed presale contract using the token's `transfer` method.
3. A buyer calls `buy()` with native ASE attached as `msg.value`.
4. The sale contract calculates the token base units, transfers $PLAY from its own inventory to the buyer, and forwards the ASE to the treasury in the same atomic transaction.
5. If token delivery or treasury payment fails, the transaction reverts as a whole. The frontend waits for the receipt before showing a completed purchase.

Buyers do not need to approve $PLAY for the sale: the sale contract transfers inventory that it already owns. The token owner must fund the presale contract before the sale opens.

The contract exposes `getState()`, `saleStatus()`, `remainingTokenUnits()`, `purchasedAseWeiOf(address)` and `purchasedTokenUnitsOf(address)`. The page reads the actual token balance held by the sale contract for its remaining-inventory figure; it does not subtract browser estimates or accept a hand-maintained sold count.

The contract supports owner pause/resume and withdrawal of unsold inventory after the sale ends, reaches its hard cap or becomes sold out. Completed purchases deliver immediately; this version does not provide refunds for already completed purchases. Any different cancellation/refund promise must be designed and funded before the contract is deployed.

## One-time initialization parameters

The sale contract is immutable after deployment unless an explicit upgrade mechanism is added (not recommended for this simple sale). Do not deploy until all parameters are final.

| Parameter | Meaning |
| --- | --- |
| `tokenAddress` | Verified $PLAY ARC-20 token address |
| `treasuryAddress` | Wallet that receives native ASE proceeds |
| `tokenDecimals` | Must match the token's on-chain `decimals()` |
| `priceAseNumerator` / `priceAseDenominator` | Price in whole ASE per whole PLAY, represented as a positive ratio |
| `saleStartsAtMs` / `saleEndsAtMs` | Unix timestamps in milliseconds, Asentum's unit for `chain.blockTimestamp` |
| `minPurchaseAseWei` / `maxPurchaseAseWei` | Per-transaction limits in ASE base units (18 decimals) |
| `walletCapAseWei` | Cumulative ASE cap for each buyer |
| `hardCapAseWei` | Total ASE sale cap |

The sale contract address is the destination for the sale-token allocation. Do not send the sale allocation to an ordinary wallet address and do not use a wallet address as a substitute for the deployed contract.

## Frontend configuration

The app uses:

- `VITE_PLAY_PRESALE_CONTRACT_ADDRESS` — deployed sale contract address.
- `VITE_PLAY_TOKEN_ADDRESS` — token address used for the explorer link.
- `VITE_PLAY_PRESALE_STARTS_AT` and `VITE_PLAY_PRESALE_ENDS_AT` — homepage countdown fallback; the presale page uses the contract's timestamps after it connects.

The price, sale status, per-wallet limits, total raised, token amounts and remaining inventory are read from `getState()` once the contract address is configured. Do not use environment variables as a substitute for live sale state.

## Required Asentum validation and simulation

Before deploying, validate `contracts/play-presale.js` with Asentum's official contract validator / IDE against the same VM used by the network. Confirm the deployment tool can bundle the `init` arguments with deployment and that the resulting `owner` is the intended sale-owner wallet. Do not use a separate delayed `init` call. Then simulate at least:

1. `init` with a verified ARC-20 token address, correct decimals and valid sale parameters.
2. A second `init` attempt — it must fail.
3. `buy` before start, while paused, after end and after hard cap — all must fail without changing balances.
4. A valid purchase with a plain Standard Token — exact token amount delivered, exact ASE amount forwarded to treasury, purchaser totals and aggregate totals updated.
5. A tax or fee-on-transfer token — purchase must revert if the buyer's balance does not increase by exactly the quoted amount.
6. Insufficient presale inventory — purchase must revert and must not forward ASE.
7. Below-minimum, above-maximum, wallet-cap and hard-cap purchases — all must revert.
8. A token with mismatched decimals or missing ARC-20 methods — initialization must fail.
9. Owner pause/resume permissions and non-owner rejection.
10. Unsold-token withdrawal before close (must fail) and after close (must return only the remaining inventory).
11. Receipts and emitted `Purchased` / `PresaleInitialized` events; verify the source hash and deployed address on Explorer.

The contract source is prepared, but these validation and simulation steps have **not** been run here. Do not deploy it or enable a live purchase until they pass.

## Proposed community utility — still needs final rules

The current page describes these as proposed benefits, not guaranteed entitlements:

- discounts on eligible ASE-PLAY NFT sales;
- weekly community pools for qualifying $PLAY holders and NFT buyers;
- priority access to selected future ASE-PLAY programmes.

The proposed 5%+ holder tier still needs a precise denominator (total supply, circulating supply or eligible allocation), snapshot time, wallet aggregation rules, excluded balances and holding duration. Discount rate, eligible NFT collections, weekly-pool funding/selection/distribution rules and early-access criteria also need to be published. These utilities are not implemented by the presale purchase contract.

## Remaining launch decisions

- final token name/ticker/logo, supply, decimals and deployed token address;
- sale allocation and all other reserved allocations (liquidity, rewards, team, treasury);
- final ASE price ratio, minimum/maximum purchase, wallet cap and hard cap;
- start/end date and timezone;
- treasury recipient and proceeds policy;
- exact completed-purchase cancellation/refund policy, if any;
- whether sale tokens are delivered immediately (current contract) or vested/claimable;
- final 5% holder threshold and community-benefit rules;
- public sale terms, risk disclosure and eligibility restrictions;
- whether the intended event is testnet-only or waits for mainnet availability.

No token has been created by this branch. No sale contract has been deployed. No token allocation has been transferred, no ASE has been collected, and no purchase or treasury transaction has been performed.
