# Names Marketplace — testnet validation plan

This is a test plan, not a record of tests already passed. Run it against the Asentum VM simulator first, then on testnet with disposable names and small ASE amounts. Do not configure the ASE-PLAY production environment or enable marketplace UI until every applicable case passes.

## 1. Deploy and initialize

1. Open the Asentum IDE and create a JavaScript contract file from `contracts/names-marketplace.js`.
2. Run the IDE's VM validation/simulator before deploying.
3. Deploy from the approved marketplace authority wallet recorded in the secure deployment notes. Do not place private wallet identifiers or key material in this public test plan.
4. Confirm every non-init state-changing method rejects calls before initialization.
5. Confirm a different wallet cannot call `init()` and cannot choose the treasury.
6. From the approved authority wallet, call `init(treasuryAddress)` using the intended treasury address in the format required by the deployed VM.
7. Confirm `getConfig()` returns the expected owner, treasury, fee basis points, and registry address.
8. Confirm a second `init()` call reverts.

## 2. Name listing and escrow

Use a disposable registered name owned by wallet A and a separate buyer wallet B.

1. Wallet A calls `createListingIntent(name, priceWei)`.
2. Confirm the call rejects non-zero ASE and rejects a name wallet A does not own.
3. Wallet A transfers the name to the marketplace through the native Name Registry `transfer` method.
4. Confirm `get(name)` reports the marketplace contract as owner.
5. Wallet A calls `finalizeListing(name)` within 300 blocks.
6. Confirm `getListings()`, `getListing(id)`, and `getMyListings(walletA)` show the active listing and the exact asking price.
7. Confirm another wallet cannot finalize wallet A's intent and cannot prepare an already-listed name.
8. Confirm activation after 300 blocks reverts without losing the seller's ability to cancel and recover the name.

## 3. Buy-now and fee arithmetic

1. Wallet B calls `buyNow(id)` with the exact asking price.
2. Confirm the registry owner becomes wallet B.
3. Confirm seller receives exactly 95% and treasury receives exactly 5% of the gross sale amount.
4. Try one wei less and one wei more than the asking price; both must revert with no name transfer, payout, or listing-state change.
5. Try buying one's own listing; it must revert.
6. Confirm a failed registry transfer or payout rolls back the whole sale.

## 4. Offers and refunds

1. Wallet B creates an offer with ASE attached; zero-value offers must revert.
2. Confirm the offer appears in `getOffers(id)` and `getMyOffers(walletB)`.
3. Test buyer cancellation of an open offer and confirm the full offer amount is returned with no marketplace fee.
4. Create another offer, have the seller reject it, then let the buyer withdraw it and confirm the full refund.
5. Create a third offer and have the seller accept it. Confirm the name moves to the buyer, seller gets 95%, treasury gets 5%, and the listing becomes sold.
6. Leave a second offer open, complete or cancel the listing, then confirm its buyer can withdraw the now-unlive offer in full.
7. Confirm a non-seller cannot accept or reject offers, and a non-buyer cannot cancel or withdraw them.

## 5. Seller cancellation and recovery

1. Cancel an active listing and confirm the name returns to the seller with no ASE fee.
2. Create a listing intent but do not transfer the name; call `cancelListingIntent(name)` and confirm the intent clears while the seller keeps the name.
3. Create another intent and transfer the name into escrow; cancel the intent and confirm the name returns to the seller.
4. Transfer a disposable name directly to the marketplace without creating an intent. Confirm normal users cannot rescue it and the owner-only `rescueOrphanedName(name, recipientAddress)` returns it only when no intent or active listing exists.
5. Confirm the rescue method cannot move an active listing or a name with a pending seller intent, and a non-owner cannot call it.

## 6. UI and wallet acceptance

1. Test listing with the Asentum browser extension and Telegram wallet.
2. Test the AseVault wallet path separately.
3. Confirm wallet prompts are in the order prepare → registry transfer → activate.
4. Reject each wallet prompt in turn and confirm the page shows a useful error and the seller can retry or recover the pending intent.
5. Test resuming after the name reached escrow but activation was not completed.
6. Confirm the dashboard reads the connected wallet's normalized address while the UI displays the user's native Asentum address.
7. Confirm no listing, rejected offer, cancelled offer, or refunded transaction pays the 5% fee.

## Release gate

Only after the simulator and testnet cases pass should the contract be deployed, initialized, and its address configured in the intended environment. The marketplace must remain disabled while the address is unset. Record the simulator output, testnet transaction references, wallet types tested, and outstanding issues in a separate test report. Never put wallet secrets or seed phrases in that report.
