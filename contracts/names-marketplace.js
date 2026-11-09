// ASE-PLAY Native Names Marketplace — Asentum JavaScript contract
// Testnet-first. Deploy and validate this source before setting the frontend address.
//
// Escrow flow:
// 1) Seller calls createListingIntent(name, priceWei).
// 2) Seller calls the native registry transfer through the connected wallet.
// 3) Seller calls finalizeListing(name), which checks the registry's recorded owner.
// 4) Buy/accepted offer transfers the name and ASE in one atomic contract call.
//
// Registry transfers and ASE payouts revert together if any step fails.

const REGISTRY = '0x000000000000000000000000000000000000000b';
const DEPLOYER = '0xc29f210ae9f15bc6a655ebdd926aa9751fa207ac'; // ASE-PLAY marketplace initializer authority
const FEE_BPS = 500n;
const BPS = 10_000n;
const PREPARE_WINDOW = 300n;

function noValue() {
  assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
}

function requireInitialized() {
  assert(storage.get('initialized') === 'true', 'marketplace is not initialized');
}

function keyId(id) {
  return String(id).padStart(12, '0');
}
function load(key) {
  const raw = storage.get(key);
  return raw === undefined ? null : JSON.parse(raw);
}
function save(key, value) {
  storage.set(key, JSON.stringify(value));
}
function validName(input) {
  const name = String(input || '').trim().replace(/^@/, '').toLowerCase();
  assert(/^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/.test(name) && !name.includes('--'), 'invalid registered name');
  return name;
}
function payout(seller, gross) {
  const fee = (gross * FEE_BPS) / BPS;
  const sellerAmount = gross - fee;
  const treasury = storage.get('treasury');
  assert(sellerAmount > 0n, 'sale amount too small');
  if (fee > 0n) transfer(treasury, fee);
  transfer(seller, sellerAmount);
  emit('SalePaid', {
    seller,
    treasury,
    grossWei: gross.toString(),
    sellerWei: sellerAmount.toString(),
    feeWei: fee.toString(),
  });
  return { sellerWei: sellerAmount.toString(), feeWei: fee.toString() };
}

({
  init(treasuryAddress) {
    noValue();
    assert(msg.sender === DEPLOYER, 'only the configured deployer may initialize');
    assert(!storage.has('initialized'), 'already initialized');
    assert(typeof treasuryAddress === 'string' && /^0x[0-9a-f]{40}$/.test(treasuryAddress) && treasuryAddress !== '0x0000000000000000000000000000000000000000', 'treasury must be a non-zero hex address');
    storage.set('initialized', 'true');
    storage.set('owner', msg.sender);
    storage.set('treasury', treasuryAddress);
    storage.set('listingSeq', '0');
    storage.set('offerSeq', '0');
    emit('MarketplaceInitialized', { owner: msg.sender, treasury: treasuryAddress, feeBps: FEE_BPS.toString() });
  },

  getListingIntent(nameInput) {
    assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
    return load('intent:' + validName(nameInput));
  },

  getConfig() {
    assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
    return {
      owner: storage.get('owner'),
      treasury: storage.get('treasury'),
      feeBps: FEE_BPS.toString(),
      registry: REGISTRY,
    };
  },

  createListingIntent(nameInput, priceWei) {
    noValue();
    requireInitialized();
    const name = validName(nameInput);
    const price = BigInt(String(priceWei));
    assert(price > 0n, 'price must be positive');
    const record = E(REGISTRY).get(name);
    assert(record && record.owner === msg.sender, 'you do not own this registered name');
    assert(!storage.has('listing-name:' + name), 'name already has a listing');
    const key = 'intent:' + name;
    const existing = load(key);
    assert(!existing || existing.seller === msg.sender, 'another wallet has reserved this listing');
    save(key, {
      name,
      seller: msg.sender,
      priceWei: price.toString(),
      createdBlock: chain.blockNumber.toString(),
    });
    emit('ListingIntentCreated', { name, seller: msg.sender, priceWei: price.toString() });
    return name;
  },

  finalizeListing(nameInput) {
    noValue();
    requireInitialized();
    const name = validName(nameInput);
    const intent = load('intent:' + name);
    assert(intent, 'no listing intent found');
    assert(intent.seller === msg.sender, 'only the listing seller can finalize');
    assert(chain.blockNumber - BigInt(intent.createdBlock) <= PREPARE_WINDOW, 'listing preparation expired; cancel and prepare again');
    const record = E(REGISTRY).get(name);
    assert(record && record.owner === msg.contractAddress, 'transfer the name to the marketplace first');
    const next = BigInt(storage.get('listingSeq') || '0') + 1n;
    storage.set('listingSeq', next.toString());
    const listing = {
      id: next.toString(),
      name,
      seller: intent.seller,
      priceWei: intent.priceWei,
      status: 'active',
      createdBlock: chain.blockNumber.toString(),
    };
    save('listing:' + keyId(next), listing);
    storage.set('listing-name:' + name, next.toString());
    storage.delete('intent:' + name);
    emit('NameListed', listing);
    return listing;
  },

  cancelListingIntent(nameInput) {
    noValue();
    requireInitialized();
    const name = validName(nameInput);
    const intent = load('intent:' + name);
    assert(intent && intent.seller === msg.sender, 'no listing intent owned by caller');
    const record = E(REGISTRY).get(name);
    if (record && record.owner === msg.contractAddress) {
      E(REGISTRY).transfer(name, msg.sender);
    }
    storage.delete('intent:' + name);
    emit('ListingIntentCancelled', { name, seller: msg.sender });
    return true;
  },

  rescueOrphanedName(nameInput, recipientHex) {
    noValue();
    requireInitialized();
    assert(msg.sender === storage.get('owner'), 'owner only');
    const name = validName(nameInput);
    assert(!storage.has('intent:' + name), 'seller must cancel the pending listing intent');
    assert(!storage.has('listing-name:' + name), 'listed names cannot be rescued');
    const record = E(REGISTRY).get(name);
    assert(record && record.owner === msg.contractAddress, 'marketplace does not hold this name');
    const recipient = String(recipientHex || '').toLowerCase();
    assert(/^0x[0-9a-f]{40}$/.test(recipient), 'recipient must be a hex address');
    E(REGISTRY).transfer(name, recipient);
    emit('OrphanedNameRescued', { name, recipient, admin: msg.sender });
    return true;
  },

  buyNow(listingId) {
    requireInitialized();
    const id = String(listingId);
    const listing = load('listing:' + keyId(id));
    assert(listing && listing.status === 'active', 'listing is not active');
    assert(msg.sender !== listing.seller, 'seller cannot buy own listing');
    const price = BigInt(listing.priceWei);
    assert(msg.value === price, 'send the exact asking price');
    // Name transfer and both payouts are part of this same atomic transaction.
    E(REGISTRY).transfer(listing.name, msg.sender);
    const paid = payout(listing.seller, price);
    listing.status = 'sold';
    listing.buyer = msg.sender;
    listing.saleWei = price.toString();
    listing.saleBlock = chain.blockNumber.toString();
    save('listing:' + keyId(id), listing);
    storage.delete('listing-name:' + listing.name);
    emit('NameSold', {
      listingId: id,
      name: listing.name,
      seller: listing.seller,
      buyer: msg.sender,
      priceWei: price.toString(),
      feeWei: paid.feeWei,
    });
    return listing;
  },

  makeOffer(listingId) {
    requireInitialized();
    const id = String(listingId);
    const listing = load('listing:' + keyId(id));
    assert(listing && listing.status === 'active', 'listing is not active');
    assert(msg.sender !== listing.seller, 'seller cannot offer on own listing');
    assert(msg.value > 0n, 'offer must include ASE');
    const next = BigInt(storage.get('offerSeq') || '0') + 1n;
    storage.set('offerSeq', next.toString());
    const offer = {
      id: next.toString(),
      listingId: id,
      name: listing.name,
      seller: listing.seller,
      buyer: msg.sender,
      amountWei: msg.value.toString(),
      status: 'open',
      createdBlock: chain.blockNumber.toString(),
    };
    save('offer:' + keyId(next), offer);
    emit('OfferMade', offer);
    return offer;
  },

  acceptOffer(offerId) {
    noValue();
    requireInitialized();
    const id = String(offerId);
    const offer = load('offer:' + keyId(id));
    assert(offer && offer.status === 'open', 'offer is not open');
    assert(offer.seller === msg.sender, 'only the name owner can accept');
    const listing = load('listing:' + keyId(offer.listingId));
    assert(listing && listing.status === 'active', 'listing is no longer active');
    E(REGISTRY).transfer(listing.name, offer.buyer);
    const paid = payout(offer.seller, BigInt(offer.amountWei));
    listing.status = 'sold';
    listing.buyer = offer.buyer;
    listing.saleWei = offer.amountWei;
    listing.saleBlock = chain.blockNumber.toString();
    save('listing:' + keyId(offer.listingId), listing);
    storage.delete('listing-name:' + listing.name);
    offer.status = 'accepted';
    save('offer:' + keyId(id), offer);
    emit('OfferAccepted', {
      offerId: id,
      listingId: offer.listingId,
      name: listing.name,
      seller: offer.seller,
      buyer: offer.buyer,
      amountWei: offer.amountWei,
      feeWei: paid.feeWei,
    });
    return true;
  },

  rejectOffer(offerId) {
    noValue();
    requireInitialized();
    const id = String(offerId);
    const offer = load('offer:' + keyId(id));
    assert(offer && offer.status === 'open', 'offer is not open');
    assert(offer.seller === msg.sender, 'only the name owner can reject');
    offer.status = 'rejected';
    save('offer:' + keyId(id), offer);
    emit('OfferRejected', { offerId: id, listingId: offer.listingId, buyer: offer.buyer });
    return true;
  },

  cancelOffer(offerId) {
    noValue();
    requireInitialized();
    const id = String(offerId);
    const offer = load('offer:' + keyId(id));
    assert(offer && offer.buyer === msg.sender, 'only the offer maker can cancel');
    assert(offer.status === 'open', 'offer is not open');
    offer.status = 'withdrawn';
    save('offer:' + keyId(id), offer);
    transfer(offer.buyer, BigInt(offer.amountWei));
    emit('OfferCancelled', { offerId: id, buyer: offer.buyer, amountWei: offer.amountWei });
    return offer.amountWei;
  },

  withdrawOffer(offerId) {
    noValue();
    requireInitialized();
    const id = String(offerId);
    const offer = load('offer:' + keyId(id));
    assert(offer && offer.buyer === msg.sender, 'only the offer maker can withdraw');
    assert(offer.status === 'open' || offer.status === 'rejected', 'offer is not refundable');
    const listing = load('listing:' + keyId(offer.listingId));
    assert(offer.status === 'rejected' || !listing || listing.status !== 'active', 'offer is still live');
    offer.status = 'withdrawn';
    save('offer:' + keyId(id), offer);
    transfer(offer.buyer, BigInt(offer.amountWei));
    emit('OfferWithdrawn', { offerId: id, buyer: offer.buyer, amountWei: offer.amountWei });
    return offer.amountWei;
  },

  cancelListing(listingId) {
    noValue();
    requireInitialized();
    const id = String(listingId);
    const listing = load('listing:' + keyId(id));
    assert(listing && listing.status === 'active', 'listing is not active');
    assert(listing.seller === msg.sender, 'only the seller can cancel');
    const record = E(REGISTRY).get(listing.name);
    assert(record && record.owner === msg.contractAddress, 'marketplace no longer holds this name');
    E(REGISTRY).transfer(listing.name, listing.seller);
    listing.status = 'cancelled';
    listing.cancelledBlock = chain.blockNumber.toString();
    save('listing:' + keyId(id), listing);
    storage.delete('listing-name:' + listing.name);
    emit('ListingCancelled', { listingId: id, name: listing.name, seller: listing.seller });
    return true;
  },

  getListings() {
    assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
    const out = [];
    for (const key of storage.keys('listing:')) {
      const listing = load(key);
      if (listing && listing.status === 'active') out.push(listing);
    }
    return out;
  },

  getListing(listingId) {
    assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
    return load('listing:' + keyId(listingId));
  },

  getOffers(listingId) {
    assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
    const id = String(listingId);
    const out = [];
    for (const key of storage.keys('offer:')) {
      const offer = load(key);
      if (offer && offer.listingId === id && (offer.status === 'open' || offer.status === 'rejected')) out.push(offer);
    }
    return out;
  },

  getMyOffers(address) {
    assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
    const who = String(address).toLowerCase();
    const out = [];
    for (const key of storage.keys('offer:')) {
      const offer = load(key);
      if (offer && offer.buyer === who) out.push(offer);
    }
    return out;
  },

  getMyListings(address) {
    assert(BigInt(msg.value) === 0n, 'this method does not accept ASE');
    const who = String(address).toLowerCase();
    const out = [];
    for (const key of storage.keys('listing:')) {
      const listing = load(key);
      if (listing && listing.seller === who) out.push(listing);
    }
    return out;
  },

  updateTreasury(nextTreasury) {
    noValue();
    requireInitialized();
    assert(msg.sender === storage.get('owner'), 'owner only');
    assert(/^0x[0-9a-f]{40}$/.test(String(nextTreasury)) && String(nextTreasury) !== '0x0000000000000000000000000000000000000000', 'invalid treasury address');
    storage.set('treasury', String(nextTreasury));
    emit('TreasuryUpdated', { treasury: String(nextTreasury) });
    return true;
  },
});
