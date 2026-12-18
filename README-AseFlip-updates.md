# Historical AseFlip frontend enhancement notes

This file records an earlier frontend-only enhancement set. It is **not** an installation patch or a complete description of the current application.

The historical update included:
- Browser-local play/win counts and best win streak
- Local badges
- Win sound toggle
- Confetti and a result shake effect
- A generated PNG share card
- Dark / Neon appearance toggle

Stats and preferences in that update were stored in the browser only. They were not on-chain, not synced across devices, and could be cleared with browser site data.

The current source of truth is the application code in `src/`. Do not overwrite current files with an old archive or copy an old `src` folder over the project. For current local setup and checks, use [README.md](README.md).

## Historical live-bets feed note

The original patch did not include a live public bets feed. A feed should only be labelled as on-chain activity after log encoding, event decoding, finality, and receipt reconciliation have been verified against actual testnet data.

## Safety note

The historical contract's block-derived outcome design was not provably fair. Frontend effects do not change contract security and do not make the game suitable for real-value play.
