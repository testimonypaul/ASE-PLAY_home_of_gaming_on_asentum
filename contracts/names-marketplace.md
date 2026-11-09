# ASE-PLAY Names Marketplace

This folder contains the first testnet implementation draft for the native Asentum @-Names marketplace.

## Design

- Only already-registered Asentum names are accepted.
- A seller creates a listing intent, transfers the name to this contract through the native Name Registry `transfer` method, signed by the connected wallet, then finalizes the listing within 300 blocks.
- Finalization reads `get(name)` and verifies `owner === msg.contractAddress` within a 300-block preparation window. (A transfer to self reverts and must not be used as an ownership check.)
- A buyer's exact ASE payment, the registry transfer to the buyer, and the 95% seller / 5% treasury payout happen in the same contract call. A failure reverts the entire sale.
- Offers are escrowed in ASE. The seller can accept or reject them; buyers can cancel open offers or withdraw rejected / no-longer-live offers.
- Sellers can cancel an active listing and receive the name back.
- No listing fee. The 5% fee is charged only on completed sales.

## Contract interface

- `init(treasuryHex)` — callable only by the configured `DEPLOYER` wallet (`0xc29f210ae9f15bc6a655ebdd926aa9751fa207ac`); all state-changing marketplace methods remain disabled until successful initialization
- `createListingIntent(name, priceWei)` — must be activated within 300 blocks
- `finalizeListing(name)`
- `cancelListingIntent(name)` — clears the seller's intent and returns the name only if it is already in escrow; the UI exposes this recovery action
- `buyNow(listingId)`
- `makeOffer(listingId)` — send offer amount as `msg.value`
- `acceptOffer(offerId)`
- `rejectOffer(offerId)`
- `cancelOffer(offerId)`
- `withdrawOffer(offerId)`
- `rescueOrphanedName(name, recipientHex)` — owner-only recovery for a name accidentally sent to escrow without a listing intent; never applies to a listed or intentionally pending name
- `cancelListing(listingId)`
- Read methods: `getConfig`, `getListingIntent`, `getListings`, `getListing`, `getOffers`, `getMyOffers`, `getMyListings`

## Initialization security

- The initializer is restricted to the ASE-PLAY authority wallet `0xc29f210ae9f15bc6a655ebdd926aa9751fa207ac` (the hex form of the approved `ase1` treasury wallet).
- A second caller cannot claim ownership or select a different treasury.
- All state-changing marketplace methods reject calls until initialization succeeds.
- The treasury must be a valid, non-zero hex address.

## Before deployment

This source is not approved for production deployment yet. Validate it against the live Asentum VM and the actual Name Registry implementation first. In particular, test registry ownership reads, the native ASE transfer primitive, all failure/revert paths, and the `@asentum/connect` 0.2.0 `useContract` registry `transfer` call and wallet-specific receipt behavior. Confirm the 300-block prepare window works with real wallet confirmation delays. Do not configure the frontend address until these tests pass.

The contract is intended for Asentum testnet chain 1423 first. Deploy and initialize it with the treasury's hex address, then set `VITE_NAMES_MARKETPLACE_CONTRACT_ADDRESS` in the ASE-PLAY Pages environment. Never use a wallet private key in the frontend or source code. The owner-only rescue method is for accidental orphaned deposits only; it cannot move names with a pending intent or active listing.
