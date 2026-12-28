# Contract and chain notes

This directory contains Asentum contract source and test material used by the ASE-PLAY project. The notes below describe project boundaries; the deployed contract state remains authoritative.

## Network

- Development and validation target: **Asentum testnet, chain ID 1423**.
- Do not use mainnet or real-value wagers while the contracts and outcome design remain unaudited.
- Confirm deployed addresses, owner settings, fees, and limits from the relevant on-chain read methods before every test campaign. Do not copy wallet identifiers from old runbooks.

## ASE Flip

- The current frontend integrates with the ASE Flip contract from the application.
- The game flow includes a stake transaction followed by a settlement/reveal stage. The displayed result must always come from the confirmed contract response; visual animations are presentation only.
- The optional off-chain settlement helper is in `keeper/`. It only submits the public automatic-settlement call when configured. It does not supply randomness or make the contract provably fair.
- The contract's block-derived outcome mechanism is not provably fair. Keep testing on testnet until the outcome design receives an independent security review.

## Wormhole City V12

- The existing V12 testnet contract is `ase1evme33asdn5mmz6v53zug0wvv6vnc7e7sep805`.
- The paid arena uses the deployed contract's policy as the source of truth. Current frontend guidance expects a 10 ASE entry and a minimum of three human players; verify the live contract reads before changing those values.
- The real-time Worker synchronizes visual match state only. It does not authorize ASE payments, settle matches, or determine prizes/refunds. See [realtime/README.md](../realtime/README.md).
- Do not rely on older practice-play settings in archived UI or deployment notes; use only the currently enabled game flow.

## Names Marketplace

The files `names-marketplace.js` and `names-marketplace.md` describe a testnet implementation draft and its intended interface. Treat it as a prototype until the Asentum VM, registry interactions, transfer semantics, rollback behavior, and wallet-specific receipts have passed the test plan in [names-marketplace-test-plan.md](names-marketplace-test-plan.md). Do not infer production availability from the presence of the source file.

## Security baseline

- Never commit wallet private keys, seed phrases, resolver keystores, keeper keystores, or populated `.env` files.
- Frontend `VITE_*` variables are public at runtime. Only public network/contract configuration belongs there.
- Use GitHub Actions Secrets for CI signing material and keep automation disabled until the configured wallet, limits, and dry-run report have been reviewed.
- Contract source, testnet deployments, and local tests are not a substitute for an independent audit.

## AseFlip $PLAY wager contract (draft)

- Source: [ase-flip-play.js](ase-flip-play.js)
- Operating notes and transaction flow: [ase-flip-play.md](ase-flip-play.md)
- Mocked call-flow tests: [test/ase-flip-play.test.mjs](test/ase-flip-play.test.mjs)
- Separate from the native-ASE AseFlip contract and frontend. It uses the fixed $PLAY ARC-20 token contract and explicit token approvals.
- Asentum testnet only (chain ID 1423). The contract is not deployed or funded.
- Uses operator-assisted SHA-256 commit/reveal. A resolver can withhold a reveal; the player refund is a timeout recovery path, not proof of trustless fairness. Not for mainnet or real-value play without independent review and a stronger randomness/liveness design.
