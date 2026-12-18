# ASE-PLAY Names Marketplace

This folder contains a testnet implementation draft for the native Asentum @Names marketplace. It is a prototype specification, not a statement that the marketplace is live or approved for production.

## Design

- Only already-registered Asentum names are accepted.
- A seller creates a listing intent, transfers the name to this contract through the native Name Registry `transfer` method, signed by the connected wallet, then finalizes the listing within 300 blocks.
- Finalization reads `get(name)` and verifies `owner === msg.contractAddress` within a 300-block preparation window. A transfer to self reverts and must not be used as an ownership check.
- A buyer's exact ASE payment, the registry transfer to the buyer, and the 95% seller / 5% treasury payout happen in the same contract call. A failure should revert the entire sale.
- Offers are escrowed in ASE. The seller can accept or reject them; buyers can cancel open offers or withdraw rejected / no-longer-live offers.
- Sellers can cancel an active listing and receive the name back.
- No listing fee. The 5% fee is charged only on completed sales.

## Contract interface

- `init(treasuryAddress)` — callable only by the authority configured in the contract source/deployment. Use the approved deployment record and verify the result with `getConfig()`; do not copy authority or treasury wallet identifiers from old notes.
- `createListingIntent(name, priceWei)` — must be activated within 300 blocks
- `finalizeListing(name)`
- `cancelListingIntent(name)` — clears the seller's intent and returns the name only if it is already in escrow
- `buyNow(listingId)`
- `makeOffer(listingId)` — send offer amount as `msg.value`
- `acceptOffer(offerId)`
- `rejectOffer(offerId)`
- `cancelOffer(offerId)`
- `withdrawOffer(offerId)`
- `rescueOrphanedName(name, recipientAddress)` — owner-only recovery for a name accidentally sent to escrow without a listing intent; never applies to a listed or intentionally pending name
- `cancelListing(listingId)`
- Read methods: `getConfig`, `getListingIntent`, `getListings`, `getListing`, `getOffers`, `getMyOffers`, `getMyListings`

## Initialization security

- The initializer is restricted to the authority configured in the contract source.
- A second caller must not be able to claim ownership or select a different treasury.
- All state-changing marketplace methods must reject calls until initialization succeeds.
- The treasury must be a valid, non-zero address in the format required by the deployed Name Registry and Asentum VM.

## Before deployment

This source is not approved for production deployment. Validate it against the live Asentum VM and the actual Name Registry implementation first. In particular, test registry ownership reads, the native ASE transfer primitive, all failure/revert paths, and wallet-specific receipt behavior. Confirm the 300-block prepare window works with real wallet confirmation delays.

The intended first deployment target is Asentum testnet (chain ID 1423). Only configure the frontend marketplace address after the full test plan passes and the owner, treasury, registry, fee, and accounting reads have been independently checked. Never use a wallet private key in the frontend or source code. The owner-only rescue method is for accidental orphaned deposits only; it cannot move names with a pending intent or active listing.
