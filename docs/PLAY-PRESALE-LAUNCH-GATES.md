# $PLAY Presale and Claims — release gates

This document is a **release checklist**, not a live sale-status page. It must not be used to infer whether the sale, claims, or trading are currently open. Always verify the deployed contracts and current Cloudflare Pages environment before communicating status.

## Project setup

ASE-PLAY uses its own $PLAY token and dedicated sale/claims contracts on Asentum testnet. Do not substitute an AsePad factory token or another project's contract. The repository's `.env.example` contains public testnet configuration examples; public frontend variables are not signing secrets.

The current testnet project plan has included:
- 100,000,000 PLAY total supply;
- a 65,000,000 PLAY presale allocation at a planned fixed rate of 0.005 ASE per PLAY;
- an 8% purchase fee charged on top of the purchase amount;
- separate team, liquidity, and future-activities allocations;
- staged post-launch claims controlled by global and per-tranche admin switches.

Treat these as project parameters that must be checked against the final approved tokenomics and deployed contract reads before they are described as live guarantees. Do not calculate live sold supply, available inventory, claimable balances, or claim status from browser-side estimates.

## Environment and on-chain verification

Before enabling any sale or claim UI:

1. Verify the token, sale, and claims contract addresses on Asentum testnet (chain ID 1423).
2. Confirm token name, symbol, decimals, total supply, and balances using the deployed token's actual read methods.
3. Confirm the sale contract's price, fee, wallet cap, start/end configuration, pause state, inventory, and treasury destination from contract reads.
4. Confirm the claims manager is initialized with the intended token and authority, and that its funded claim balance matches the published allocation.
5. Confirm public status labels reflect the actual global switch and individual tranche switches. A timestamp alone must never make a tranche appear open when an admin switch is closed.
6. Confirm transaction receipts and emitted events before showing a purchase or claim as successful.

## Sale acceptance tests

Test successful and failed purchases, exact ASE attached value, fee arithmetic, wallet caps, sold-out behavior, start/end boundaries, pause/unpause, treasury withdrawal permissions, inventory accounting, and unsold-token handling. Verify that a failed purchase cannot transfer payment or consume inventory.

## Claims acceptance tests

Test the launch claim schedule, the initial claim tranche, all later weekly tranches, and the interaction between global and tranche-level switches. Verify that closing the global switch blocks claims even after a scheduled timestamp has passed. Test the admin's ability to pause and manually open/close each tranche, including after its nominal schedule time. Confirm duplicate claims are impossible and claimed totals never exceed funded allocation.

## Liquidity and communications

Before announcing trading:
- Verify the actual liquidity pair, token/ASE amounts, and transaction receipts.
- Publish the LP lock evidence separately; do not imply that liquidity is locked until it is verifiable.
- Publish final sale terms, fees, wallet cap, claim schedule, risk disclosure, and jurisdiction/eligibility restrictions.
- Keep testnet wording visible until the intended production network and contracts have been independently verified.

## Security and release controls

- Do not put private keys, seed phrases, keystore contents, or admin credentials in source code, frontend variables, documentation, or commits.
- Keep signing material in a managed secret store and use least-privilege access.
- Keep the public UI read-only for contract state; do not treat client-side labels as authority for sale or claim availability.
- Contract source and testnet testing are not a substitute for an independent security review.
- No deployment, token transfer, sale opening, claim opening, or liquidity action is authorized by this checklist.
