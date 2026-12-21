# ASE-PLAY

**The Home of Gaming on Asentum.**

This repository contains the ASE-PLAY web application and supporting testnet services. The frontend is built with React and Vite and includes ASE Flip, Wormhole City, the Asentum Names Marketplace UI, and the $PLAY token/claims interface.

> **Testnet software.** Smart contracts and supporting services have not received an independent security audit. Do not use mainnet or real-value funds based on this code. Block-derived game outcomes are not provably fair.

## Requirements

- Node.js 22.12 or newer (Node.js 24 is also suitable).
- npm.
- An Asentum testnet wallet for interactive test flows.

## Run the frontend locally

From the repository root in PowerShell:

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

The example file contains public network/contract configuration examples. Vite variables prefixed with `VITE_` are exposed to the browser bundle. **Never put private keys, seed phrases, passwords, populated keystores, or admin credentials in a `VITE_*` variable.**

## Build and lint

```powershell
npm run build
npm run lint
```

## Repository layout

| Path | Purpose |
|---|---|
| `src/` | React application, wallet integration, game UI and styles |
| `contracts/` | Contract source, interface notes and test plans |
| `keeper/` | Optional ASE Flip automatic-settlement helper |
| `realtime/` | Optional Wormhole City Cloudflare Worker / Durable Objects relay |
| `backend/` | Legacy ASEBET V2 resolver retained for historical reference; not required for the current frontend flow |
| `functions/` | Cloudflare Pages Functions |
| `docs/` | $PLAY sale/claims release checklist |
| `migration/` | Historical read-only sale-event migration notes |

## Optional services

### ASE Flip settlement keeper

See [keeper/README.md](keeper/README.md). The keeper is optional, requires a dedicated low-balance testnet wallet, and uses a GitHub Actions secret for its signing keystore. It is disabled unless explicitly enabled and defaults to dry-run mode. Never commit the generated keystore.

### Wormhole City realtime relay

See [realtime/README.md](realtime/README.md). This Worker synchronizes visual gameplay state only. It does not authorize payments, settle matches, or determine prizes/refunds.


### ASE-PLAY Game Activity Matrix

The lobby includes an anonymous 30-day game-launch ranking. It tracks launches for ASE Flip, Wormhole City, Mine$Bet and ASE Chicken Road. It does not send wallet addresses or stake amounts.

For platform-wide reporting on Cloudflare Pages:

1. Create or select a Cloudflare D1 database for ASE-PLAY.
2. Apply `migrations/aseplay_game_analytics.sql` to that database.
3. In the ASE-PLAY Pages project, add a D1 database binding named `DB` for the preview environment (and production only when separately approved).
4. Deploy the preview branch. The function is available at `/api/game-analytics`.

Without the D1 binding, the HUD clearly falls back to launch counts stored in the current browser and labels them as device data. The shared ranking counts anonymous game launches and browser-tab sessions over 30 days; it is not a count of completed rounds or monetary ASE wager volume. Those require game-specific on-chain event indexing and should be added as separate metrics rather than inferred from launches.

### Legacy resolver

The `backend/` directory contains an earlier ASEBET V2 resolver implementation. See [DEPLOYMENT_STEPS.md](DEPLOYMENT_STEPS.md) for the archive notice. Do not deploy the old resolver as part of the current ASE Flip frontend without a separate architecture and security review.

## Security and contribution notes

- Keep `.env`, `.env.local`, `.dev.vars`, `.wrangler/`, wallet keystores, and local state files out of Git.
- Use GitHub Actions Secrets for automation signing material. Keep automation disabled until its configuration and dry-run output have been reviewed.
- Verify contract addresses, ownership, fees, limits, and pause states from the deployed testnet contracts; documentation and browser UI are not authoritative.
- Do not publish buyer-level wallet allocations or private operational exports.
- Changes to game results, contract calls, payments, or settlement require separate review from visual/UI-only changes.

## Third-party components

Selected Sakuga VFX controls are vendored under `src/vendor/sakuga-vfx/`. Their original MIT license is retained in that directory.

## $PLAY Flip V3 testnet preview

The isolated $PLAY wager experiment lives at `/play-flip-v3` on the preview branch. It does not replace the existing ASE-funded ASE Flip or Wormhole City V12 deployments.

- Token: `ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp`
- Game contract source: `contracts/ase-flip-play-v3.js`
- Test command: `npm run test:play-v3`
- Preview deployment setting: `VITE_PLAY_FLIP_V3_CONTRACT_ADDRESS` (set only after deploying the contract to Asentum testnet)

The draft uses matured SHA-256 commit–reveal, not a VRF proof. Keep it testnet-only until a compatible VRF verifier, automated reveal service, live VM validation, and independent review are complete. The 1,000,000 PLAY competition allocation is tracked separately and distributed manually; no prize transfer is automated by this game contract.
