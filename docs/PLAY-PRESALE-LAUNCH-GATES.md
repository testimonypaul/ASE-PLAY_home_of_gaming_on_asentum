# $PLAY Presale — launch gates and contract plan

## Current branch status

The $PLAY page and homepage campaign banner are a **front-end preview only**. Purchases are deliberately disabled. No token, presale contract, treasury or inventory address is configured, and the UI must not imply that the sale is open.

The page supports these deployment-time variables:

- `VITE_PLAY_PRESALE_STARTS_AT` — ISO 8601 launch date/time, preferably with an explicit timezone.
- `VITE_PLAY_PRESALE_ENDS_AT` — ISO 8601 close date/time, preferably with an explicit timezone.
- `VITE_PLAY_TOKEN_ADDRESS` — deployed $PLAY token contract.
- `VITE_PLAY_PRESALE_CONTRACT_ADDRESS` — dedicated presale contract.
- `VITE_PLAY_TOKEN_PRICE_ASE` — final price expressed as ASE per PLAY (must be fixed and published).
- `VITE_PLAY_PRESALE_ALLOCATION` — planned sale allocation for display only; live remaining supply must come from contract reads.

Environment variables are not a substitute for on-chain state. Once contracts are deployed, the public page must read price, sale status, sold amount and remaining inventory from the chain. Do not set a hand-maintained “sold” number in production.

## Token creation on Asentum

Use the AsePad **Token Factory** to create a standard ARC-20 token, then use AseDex for exchange pools/swaps as required. The token factory and exchange are separate AsePad components.

Before using the token in the presale, verify the deployed token contract address and its actual methods against the current ARC-20 interface: `name`, `symbol`, `decimals`, `totalSupply`, `balanceOf`, `approve`, `allowance`, `transfer`, and `transferFrom`. ARC-20 is currently marked **Draft** in Asentum's standards list, so do not assume every third-party contract has identical behavior without checking it.

## Recommended purchase flow

1. Create the $PLAY token and verify its total supply, decimals, ownership/mint controls and transfer behavior.
2. Deploy a dedicated presale contract after the token address and sale parameters are fixed.
3. Transfer the presale allocation into that contract (not merely to an ordinary wallet address).
4. Verify that the sale contract can atomically accept the selected payment asset, deliver the exact $PLAY amount and account for the sale in one successful transaction.
5. Read inventory from the presale contract's actual $PLAY balance and sale accounting. Never subtract browser-side estimates to display the live supply remaining.

A manual flow where users send ASE to a normal wallet and then wait for a separate token transfer is not recommended: it creates a reconciliation burden, makes the “remaining supply” figure unreliable, and can leave a buyer waiting on a manual fulfilment step. The contract must be validated and simulated on testnet before any live launch. In particular, test successful purchases, failed/underfunded purchases, sold-out behavior, start/end boundaries, wallet caps, pause/unpause, treasury withdrawal and inventory withdrawal rules.

## Token utility presented by the UI

The page currently describes these as proposed benefits, not guaranteed entitlements:

- discounts on eligible ASE-PLAY NFT sales (discount rate and eligible collections to be published);
- weekly community pools for qualifying $PLAY holders and NFT buyers (eligibility, funding, selection and distribution rules to be published);
- priority access to selected future ASE-PLAY programmes.

The proposed 5%+ holder tier still needs an exact definition. Confirm whether 5% means 5% of total supply, circulating supply or a dedicated eligible supply denominator, and define the snapshot time, wallet aggregation rules, excluded contract/exchange balances and minimum holding duration. The UI intentionally labels the rule as proposed until those points are final.

## Information required before purchase integration

- token contract address, confirmed token decimals and final total supply;
- sale allocation and how much is reserved for liquidity, rewards, team, treasury and other purposes;
- price (ASE per PLAY), payment asset(s), minimum/maximum purchase and per-wallet limits;
- start and end date/time with timezone, hard cap and soft cap (if any);
- whether tokens are delivered immediately or vested/claimed later;
- presale proceeds recipient and withdrawal policy;
- pause, cancellation, refund and unsold-token rules;
- final holder threshold and exact NFT / weekly-pool benefit rules;
- published sale terms, risk disclosure and any jurisdiction/eligibility restrictions.

No token creation, contract deployment, wallet transfer, treasury change or purchase transaction is performed by this branch.
