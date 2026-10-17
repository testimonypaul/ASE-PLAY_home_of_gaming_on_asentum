# ASEBET V2 — testnet starter

**Testnet-only starter. Do not use mainnet or real funds.** It preserves the supplied ASEBET UI and replaces the virtual-XP demo with a native-ASE wagering path. It has not been deployed or tested against the live Asentum runtime.

## Important status

This is a reviewable starter, not a production-ready or audited casino. The contract uses an **authorized, operator-trusted resolver**. Its server-side random draw is not independently proven by the contract, so this version is **not provably fair**. The operator could choose or censor outcomes. Do not market it as provably fair.

Address format is based on the live IDE test: `msg.sender` was emitted in native `ase1` form, and the IDE rejected `0x` input for an `ase1` address field. The corrected contract therefore stores and compares owner/resolver/recipient addresses in `ase1` form. The backend normalizes the returned resolver address and local SDK address to the same 0x representation only for comparison. The resolver script also refuses to write a keystore if the installed SDK does not expose a valid `wallet.secretKeyHex`, rather than saving an unusable file.

## What is included

- `contracts/asebet-v2.js`: object-literal contract shape, matching the observed CLI runtime path. `playRound(playId, multiplierHundredths)` receives native ASE through `msg.value`, records a play, reserves maximum payout exposure, and emits `PlayRequested`. Only the configured resolver may settle; winning payouts use native `transfer()`. Owner recovery can refund a pending play only after 300 blocks from creation; this is a resolver-failure recovery delay, not a game timer.
- `src/App.jsx`: existing ASEBET UI layout, real attached ASE stake call, pending-play persistence, status recovery, and no simulated outcome fallback after a transaction error. Owner comparison normalizes the wallet's address format.
- `backend/`: trusted resolver endpoint, cryptographic random draw, locally persisted decision ledger, and on-chain settlement through `@asentum/sdk`.
- `backend/lib/address.mjs`: address-format conversion and secret-key hex parsing helpers.

## Starter economics — not final product settings

- Stake: 0.1–10 ASE.
- Multiplier: 1.05×–50.00× in 0.01 increments.
- Maximum gross payout: 100 ASE per play.
- Gross payout includes the stake: `floor(stakeWei * multiplierHundredths / 100)`.
- Resolver output targets the illustrative 2% house-edge curve `P(win) ≈ 0.98 / multiplier`. The result is centrally generated and not verified by the contract.
- Each pending play reserves its maximum gross payout. A play is rejected if tracked bankroll cannot cover existing plus new reservations.

## Before setup

Use Node.js 22+; Node 24 is recommended. Keep your existing project and wallets untouched. Do not upload `backend/data/resolver-keystore.json`, `.env` files, private keys, or recovery phrases.

### 1. Install frontend dependencies

From the extracted project root (the folder containing the root `package.json`):

```powershell
npm install
Copy-Item .env.example .env.local
```

Leave `VITE_ASEBET_CONTRACT_ADDRESS` blank for now. Never point it at the old virtual-XP contract `ase1htjnt505v4u5qvfphgsekmytggg0u0y7g2wr7a`.

### 2. Create the resolver wallet — stop if the script reports an SDK mismatch

In a second terminal:

```powershell
cd backend
npm install
Copy-Item .env.example .env
npm run create:resolver
```

The script is designed to create `backend/data/resolver-keystore.json`, ignored by Git and written with owner-only file permissions. It prints both the `ase1` wallet address and its 0x form for contract configuration; it never prints the secret key.

**Important:** current published SDK docs document `AsentumWallet.fromSecretKey(client, skBytes)` and an `ase1` wallet address, but do not clearly document the key-export property used by this generator. The script validates the expected `wallet.secretKeyHex` property and fails closed if it is unavailable. If it errors that the SDK does not expose `wallet.secretKeyHex`, stop and send that error; do not improvise a private-key export or continue to deployment.

If it succeeds, fund the resolver wallet with a small amount of testnet ASE for settlement transaction fees. This is separate from the contract's house bankroll.

### 3. Confirm the native address format

The IDE's live `ValueProbeInitialized` event showed that `String(msg.sender)` is the native `ase1...` address, and the IDE rejected `0x...` in its address argument field. Therefore this contract compares and stores the owner/resolver/recipient in native `ase1` format. The backend converts the on-chain resolver and SDK wallet address to `0x` internally only when comparing them. Do not convert the resolver argument passed to `init`; use the native `ase1` string.

### 4. Configure and deploy — only after reviewing the source

The corrected contract source is preconfigured for your confirmed public testnet operator address (`ase1c20jzzhf79dudfj4a0wey64fw506ypavyqu47f`) and resolver address (`ase1xkjwcjdhlzf54ceewz9sc679j3p5j489ep3st7`). Verify both carefully before deploying; changing either initial address requires editing source and deploying a new contract. Do not deploy this source on mainnet.

The contract file uses the object-literal source shape because that is the shape observed to expose methods in the Asentum IDE. The observed IDE event returned `msg.sender` in `ase1` form, so the contract pins and stores `ase1` owner/resolver addresses. Public Asentum docs currently show other examples too, so still verify the source/methods in the IDE before committing funds.

Deploy the new contract through the Asentum IDE on **testnet only**. Do not use the old virtual-XP contract. Initialize exactly once from the configured operator wallet, passing this resolver's **native `ase1` address**:

```text
init("ase1xkjwcjdhlzf54ceewz9sc679j3p5j489ep3st7")
```

The CLI path previously showed that `init` may be a separate transaction. Verify `getOwner()` and `getResolver()` after initialization before funding anything. If an initialization receipt fails, do not repeatedly resubmit; inspect the error and current contract state first.

### 5. Configure both apps

Root `.env.local`:

```text
VITE_ASEBET_CONTRACT_ADDRESS=ase1...NEW_V2_CONTRACT_ADDRESS
VITE_ASEBET_RESOLVER_URL=http://localhost:8787/api
```

`backend/.env`:

```text
ASENTUM_RPC_URL=https://testnet.asentum.com
ASEBET_CONTRACT_ADDRESS=ase1...NEW_V2_CONTRACT_ADDRESS
PORT=8787
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Restart Vite after changing `.env.local`. The backend compares the on-chain resolver with the resolver wallet's normalized 0x address and stops if they do not match.

### 6. Run the local checks

Before starting either app:

```powershell
cd backend
npm test
```

Then, from the project root, run:

```powershell
npm run build
```

The backend unit tests only test the address helper and result calculations. They do not execute the Asentum contract runtime or prove that wallet approvals, ASE receipt, transfer rollback, or settlement works on-chain.

### 7. Test with tiny testnet amounts only

1. Confirm the wallet and IDE are on Asentum testnet (Chain ID 1423).
2. Confirm the new contract source and both initialized addresses on the explorer.
3. Fund the resolver wallet separately for settlement gas.
4. Fund a small house bankroll through the owner-only panel.
5. Start with the minimum stake and low multiplier.
6. Confirm the player's native balance changes, `PlayRequested` is emitted, resolver settlement is confirmed, and payout transfer behaves correctly for both outcomes.
7. If resolver settlement fails after a stake succeeds, retry the **same pending play**. Do not submit a second wager until the first is settled or refunded.

## Operational and security limitations

- This is centralized resolver trust, not provable fairness.
- Resolver secret material is stored as a local plaintext JSON file with owner-only permissions. This is acceptable only for disposable testnet work; do not expose it or reuse the key elsewhere.
- The resolver ledger is local at `backend/data/resolver-ledger.json`. Back it up with the keystore and do not run multiple backend instances without a shared transactional store/lock.
- A compromised server can choose or withhold outcomes. On-chain payout caps and reservations constrain accounting but cannot prove fairness.
- The contract depends on failed transfers reverting state changes atomically. Verify this behavior on testnet before relying on it.
- The starter is not audited. Review transfer semantics, runtime gas/storage limits, key management, resolver retry/timeout policy, rate limiting, payout economics, and treasury controls before public launch.

## Checks performed for this revised bundle

- `node --check` passed for contract and backend JavaScript modules.
- The local Node test suite passed **8/8 tests** for address-format helper behavior and crash-result calculation/formatting.
- A live Vite build was verified in the user's Windows environment. Contract source syntax and backend local tests are not equivalent to live Asentum runtime tests. The native-value probe's receipts and the wagering contract's live payout/rollback behavior must be verified on testnet before the contract is funded or used for wagers.
