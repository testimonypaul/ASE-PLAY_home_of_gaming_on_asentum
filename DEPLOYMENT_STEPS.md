# ASEBET V2 — corrected address-format deployment runbook

**Testnet only. Do not use mainnet or real-value wagers. The contract and resolver remain unaudited, operator-trusted code.**

## Why a new deployment is required

The currently deployed contract at `ase1x8u0krl2wym2qpde0rfdmx2t6j2upnc28nnp4q` was built with `0x...` addresses hardcoded in `init()`. Your live IDE evidence showed `msg.sender` emitted as `ase1c20jzzhf79dudfj4a0wey64fw506ypavyqu47f`, and the IDE address input rejects `0x...` values for `resolverAddress`. Therefore that deployed copy will fail its own init check. Contract source cannot be edited in place; deploy a new corrected copy instead. Do not keep retrying init on the old copy.

## Correct address formats

- Owner (IDE / runtime `ase1`): `ase1c20jzzhf79dudfj4a0wey64fw506ypavyqu47f`
- Resolver (IDE / runtime `ase1`): `ase1xkjwcjdhlzf54ceewz9sc679j3p5j489ep3st7`
- Resolver SDK `0x` form, only for backend SDK normalization: `0x35a4ec49b7f8934ae339708b0c6bc594434954e5`

**In the IDE, pass the `ase1...` resolver address to `init`, not the `0x...` representation.** The corrected source stores `ase1` strings. The backend normalizes both returned and local addresses to hex before comparing them.

## 1. Patch the current project safely

Download the `asebet-v2-address-format-patch.zip` and extract it into the existing project root, allowing it to overwrite only these files:

- `contracts/asebet-v2.js`
- `backend/index.mjs`
- `DEPLOYMENT_STEPS.md`
- `README.md`

Do not delete or replace `backend/data/resolver-keystore.json`, `backend/data/resolver-ledger.json`, `backend/.env`, or root `.env.local`. Keep secret files local.

## 2. Local checks

From the project root in PowerShell:

```powershell
node --check .\contractssebet-v2.js
Push-Location .ackend
npm test
node --check .\index.mjs
Pop-Location
npm run build
```

Passing these is not proof that Asentum runtime calls or transfers work.

## 3. Deploy a new contract from the corrected source

1. Open the corrected `contracts/asebet-v2.js` in the Asentum IDE.
2. Confirm the IDE is on Asentum testnet (Chain ID 1423).
3. Connect the owner wallet `ase1c20jzzhf79dudfj4a0wey64fw506ypavyqu47f`.
4. Deploy the corrected object-literal source and wait for a successful deploy receipt. Save the **new** `ase1...` contract address. Do not use the old address `ase1x8u0krl2wym2qpde0rfdmx2t6j2upnc28nnp4q`.
5. On the new contract, call `init(resolverAddress)` exactly once. For the `resolverAddress` argument, enter:

   `ase1xkjwcjdhlzf54ceewz9sc679j3p5j489ep3st7`

   Attached value: `0 ASE`. Wait for a successful init receipt.
6. Read `getOwner()`, `getResolver()`, `getPaused()`, `getAccounting()`, and `getPolicy()` after init confirmation. Expected owner/resolver values are the `ase1...` addresses above, `initialized: true`, zero tracked funds/reserves, and `invariantOk: true`.
7. If initialization or any value fails, stop. Don't retry init repeatedly and don't fund the contract.

## 4. Configure environment files

Yes, both local environment files are required for this starter. If they do not exist, create them by copying the example files:

Root PowerShell:

```powershell
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
if (!(Test-Path .ackend\.env)) { Copy-Item .ackend\.env.example .ackend\.env }
```

Root `.env.local`:

```dotenv
VITE_ASEBET_CONTRACT_ADDRESS=ase1...NEW_CORRECTED_CONTRACT_ADDRESS
VITE_ASEBET_RESOLVER_URL=http://localhost:8787/api
```

`backend/.env`:

```dotenv
ASENTUM_RPC_URL=https://testnet.asentum.com
ASEBET_CONTRACT_ADDRESS=ase1...NEW_CORRECTED_CONTRACT_ADDRESS
PORT=8787
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Use the same newly deployed contract address in both files. Do not put any private key in either environment file. The resolver private material remains in `backend/data/resolver-keystore.json`.

## 5. Start the apps only after verifying init

Terminal 1, PowerShell:

```powershell
cd backend
npm test
npm run dev
```

Terminal 2, PowerShell, from project root:

```powershell
npm run dev
```

Check `http://localhost:8787/api/health` returns `ok: true` and the new contract address. The backend checks `getResolver()` against the local resolver keystore after normalizing both address formats.

## 6. Do not fund the bankroll until the native-value probe is conclusive

The recent `TEST-value.js` read returning `sender: "none"` and `amountWei: "0"` did not prove receipt. The transaction hashes and init event were supplied, but there is no confirmed evidence in this runbook that deposit actually stored `msg.value` or that refund actually returned ASE. Inspect the `deposit` and `refund` receipts/events and balances on the explorer first.

Only after that test is verified, initialize the new contract and then fund a small testnet bankroll via the owner-only `fundBankroll` control. Start with a 0.1 ASE stake at 2x. Confirm:

1. Player `playRound` receipt succeeded and attached value was 0.1 ASE.
2. `PlayRequested` contains the expected player and stake.
3. Resolver `settlePlay` succeeds for the same play ID.
4. `PlaySettled` and `getPlay(playId)` agree.
5. Winning payouts reach the player's native wallet; losing stakes remain in the contract.
6. `getAccounting().invariantOk` remains true.

If settlement fails after stake inclusion, do not create another play. Retry the same play or wait for the 300-block recovery threshold before an owner refund.

## Safety caveats

- This is an operator-trusted resolver, not provably fair.
- Contract code and backend have not been audited.
- Local tests do not prove Asentum runtime semantics or atomic rollback if `transfer` fails.
- The public settlement endpoint has rate limiting but no user authentication; restrict access or add suitable play authorization before a public launch.
- Never expose resolver keystore contents, private keys, or recovery phrases.
