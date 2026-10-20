# AseFlip frontend enhancements

This update adds frontend-only features to the existing AseFlip app. It does not change the contract or betting/settlement calls.

## Included
- Browser-local play/win counts and best win streak
- Local badges: First Flip, Hot Streak (5 consecutive wins), Big Hit (10x+), Double Digits (10 wins)
- Win sound toggle
- Confetti on wins and a shake effect for 10x+ wins
- Generated PNG share card for wins (native share where supported, otherwise downloads the PNG)
- Dark / Neon appearance toggle

Stats and preferences are stored in this browser only. They are not on-chain, not synced across devices, and can be cleared with browser site data.

## Apply
Copy the `src` folder contents in this archive over the matching files in your project:
- `src/App.jsx`
- `src/index.css`

Then open PowerShell in your project folder and run:

```powershell
npm run build
```

If the build succeeds, start locally with `npm run dev` and test a wallet connection, a completed play, sound mute/unmute, theme toggle, and share card. Do not deploy until the build and a local test pass.

## Live public bets feed
Not included in this patch. The contract emits events, and Asentum documents `eth_getLogs`, but the exact log encoding and event decoding need to be verified against actual testnet receipts before the UI can label activity as live on-chain data. This avoids inventing players or showing false wins.

## Safety note
The existing contract's `settleAuto` policy uses block timestamp/number data and is not secure randomness. This patch leaves the contract untouched and does not make it suitable for real-value play.
