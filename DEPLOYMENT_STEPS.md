# Archived: legacy ASEBET V2 resolver runbook

> **Do not use this file as current deployment instructions.** It describes an earlier ASEBET V2 backend/resolver experiment and contains procedures for a legacy contract architecture. Those procedures are not the deployment path for the current ASE-PLAY / ASE Flip frontend.

The old instructions have intentionally been retired rather than refreshed with old wallet identifiers, contract addresses, or transaction-specific assumptions.

## Current project areas

- **ASE Flip frontend:** React/Vite app in `src/`, using the Asentum testnet contract integration in the current application.
- **ASE Flip settlement keeper:** optional off-chain automation in `keeper/`. It is disabled unless explicitly enabled in GitHub Actions and defaults to dry-run mode. See [keeper/README.md](keeper/README.md).
- **Wormhole City real-time relay:** optional visual-state synchronization Worker in `realtime/`. It does not authorize payments or settle matches. See [realtime/README.md](realtime/README.md).
- **Legacy ASEBET V2 resolver:** retained under `backend/` for historical/reference purposes. Do not deploy or expose it as part of the current ASE Flip flow without a separate review.

## Safe development baseline

1. Use Asentum testnet only (chain ID 1423).
2. Confirm the contract address and owner/configuration through the current deployed contract and project environment before testing.
3. Never put a wallet private key, recovery phrase, or keystore contents in source code, frontend variables, documentation, or commits.
4. Keep local `.env` files and wallet keystores outside Git; the repository ignore rules cover the expected local secret locations.
5. Run the root frontend checks with `npm run build` before publishing a frontend change.
6. Treat all contract code and testnet outcome logic as unaudited. Do not use real-value funds or describe block-derived outcomes as provably fair.

For current setup instructions, start with [README.md](README.md). This archived file is retained only to explain why the older resolver directory and related scripts remain in the repository.
