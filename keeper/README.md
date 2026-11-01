# ASEFlip settlement keeper

This off-chain worker monitors the existing ASEFlip contract and calls its public `settleAuto(flipId, playId)` method once each play reaches its on-chain `autoSettleAtBlock`. It does not deploy, initialize, upgrade, or write contract code.

## Safety checks

- Confirms the RPC is Asentum testnet (chain ID 1423).
- Reads finalized `getAccounting()` and `listFlips()`; stops if the accounting invariant is false or auto-settlement is disabled.
- Reconstructs pending plays from finalized `FlipPlayed`, `FlipSettled`, `FlipAutoSettled`, and `FlipRefunded` events.
- Cross-checks reconstructed pending count against `listFlips().pendingCount`. Any mismatch stops the run before transaction submission.
- Re-reads each play and submits only if it remains pending and its settlement block is finalized.
- Persists transaction hashes before waiting. An unresolved hash is not blindly submitted again.
- Does not call `refundFlip()`; refunds remain player/owner controlled.

**Randomness warning:** the deployed contract's `settleAuto()` derives its outcome from block timestamp/number. The keeper only automates submission; it does not make that randomness provably fair. Keep the game testnet-only until the outcome design is reviewed.

## Create a dedicated keeper wallet

Requires Node.js 20 or newer.

```powershell
cd keeper
npm install
npm run create-wallet
```

The command creates `keeper/data/keeper-keystore.json` and prints only the wallet address. Fund that address with a small amount of testnet ASE for gas. Never commit or share the keystore.

## Configure GitHub

In repository `testimonypaul/aseflip`, open **Settings → Secrets and variables → Actions**.

Add this repository secret:

- `ASEFLIP_KEEPER_KEYSTORE_JSON`: the complete contents of `keeper/data/keeper-keystore.json`.

Add these repository variables:

- `ASEFLIP_CONTRACT_ADDRESS`: the existing deployed ASEFlip contract address (ase1 format), not the Wormhole City address.
- `ASEFLIP_KEEPER_FROM_BLOCK`: the existing contract deployment block. Use `0` if unknown; the keeper will backfill the full event history.
- `ASEFLIP_KEEPER_DRY_RUN`: defaults to `true`. Keep it true for the first report-only run; set it to `false` only after reviewing the reconciliation report and confirming the keeper wallet is funded.
- `ASENTUM_RPC_URL`: `https://testnet.asentum.com` (optional; this is the default).
- `ASEFLIP_KEEPER_ENABLED`: set to `true` only after the secret, address, deployment block, and keeper wallet funding are ready. Leave unset/false to keep the worker disabled.

PowerShell example for saving the secret without printing the private key:

```powershell
cd ..
Get-Content .\keeper\data\keeper-keystore.json -Raw | gh secret set ASEFLIP_KEEPER_KEYSTORE_JSON --repo testimonypaul/aseflip
```

The workflow is scheduled every five minutes and can be started manually from **Actions → ASEFlip settlement keeper → Run workflow**. It is disabled until `ASEFLIP_KEEPER_ENABLED` is exactly `true`.

## Local checks

```powershell
cd keeper
npm install
npm test
node --check .\keeper.mjs
```

**Important:** the keeper defaults to report-only dry-run mode. It does not submit transactions unless `ASEFLIP_KEEPER_DRY_RUN=false` is explicitly set. Keep dry-run enabled for the first reconciliation run, inspect the `backlog_check` and `dry_run_eligible` logs, and only then disable dry-run. Keep `.keeper-state` and its GitHub Actions cache: deleting the state forces event-history reconstruction from the configured start block.
