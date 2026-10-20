# ASE FLIP V2 — IDE-readable deployment file

The last single-line minified source deployed to an address but the IDE displayed `0 methods`. Do not call `init()` or fund that deployment unless its methods become visible and verified.

Use `contracts/ase-flip.ide.js` for the next test deployment. This file is generated from the readable updated contract, with comments/blank lines removed but callable methods left on separate lines. It preserves the source logic while keeping the file smaller than the fully commented source.

Deployment checklist:
1. Open `contracts/ase-flip.ide.js` and paste its entire contents into the Asentum IDE, or import that exact file if supported.
2. Before submitting the deploy transaction, confirm the method list includes `init`, `getOwner`, `playCustom`, `settleAuto`, `refundFlip`, and `getAccounting`.
3. Deploy once. If successful, call `init()` from the intended owner wallet and confirm `getOwner()` exactly matches it.
4. Do not fund until those checks pass.

Settings in this source: custom min stake 2.5 ASE, max 200 ASE, multiplier 1.05x–50x, stake-based 1% fee on each completed win/loss (zero on refund), max gross payout 10,000 ASE.

Testnet-only warning: auto settlement derives its roll from block timestamp/number; this is not a secure verifiable randomness source.
