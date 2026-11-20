// ASE-PLAY $PLAY Presale — Asentum JavaScript contract
// Testnet-first. Validate and simulate this source on the Asentum VM before deployment.
//
// Buyers attach native ASE to buy(). The contract transfers the matching $PLAY
// from its own ARC-20 inventory to the buyer and forwards ASE to the treasury
// in the SAME atomic transaction. If either transfer fails, the entire call reverts.
//
// Price is expressed as a rational number of whole ASE per whole PLAY:
//   1 PLAY = priceAseNumerator / priceAseDenominator ASE
// All payment limits are supplied in ASE wei (18 decimals). Sale times are Unix
// milliseconds, matching chain.blockTimestamp. Token amounts use token decimals.

const ZERO = '0x' + '0'.repeat(40);
const ASE_UNIT = 10n ** 18n;

function requireInitialized() {
  assert(storage.get('initialized') === 'true', 'presale is not initialized');
}

function noValue() {
  assert(BigInt(msg.value || '0') === 0n, 'this method does not accept ASE');
}

function asAddress(value, label) {
  const address = String(value || '').toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(address) && address !== ZERO, label + ' must be a non-zero hex address');
  return address;
}

function get(key) {
  const value = storage.get(key);
  assert(value !== undefined, 'presale configuration is incomplete: ' + key);
  return value;
}

function tokenContract() {
  return E(get('token'));
}

function tokenBalance() {
  return BigInt(tokenContract().balanceOf(msg.contractAddress));
}

function tokenUnit() {
  return 10n ** BigInt(get('tokenDecimals'));
}

function priceNumerator() {
  return BigInt(get('priceAseNumerator'));
}

function priceDenominator() {
  return BigInt(get('priceAseDenominator'));
}

function quoteTokenUnits(aseWei) {
  // Floor to the token's smallest unit. The frontend displays this same quote.
  return (aseWei * priceDenominator() * tokenUnit()) / (priceNumerator() * ASE_UNIT);
}

function status() {
  if (storage.get('initialized') !== 'true') return 'uninitialized';
  if (storage.get('paused') === 'true') return 'paused';
  if (chain.blockTimestamp < BigInt(get('saleStartsAtMs'))) return 'upcoming';
  if (BigInt(get('totalRaisedAseWei')) >= BigInt(get('hardCapAseWei'))) return 'sold-out';
  if (chain.blockTimestamp >= BigInt(get('saleEndsAtMs'))) return 'ended';
  if (tokenBalance() === 0n) {
    return BigInt(storage.get('totalSoldTokenUnits') || '0') > 0n ? 'sold-out' : 'awaiting-inventory';
  }
  return 'active';
}

({
  init(
    tokenAddress,
    treasuryAddress,
    tokenDecimals,
    priceAseNumerator,
    priceAseDenominator,
    saleStartsAtMs,
    saleEndsAtMs,
    minPurchaseAseWei,
    maxPurchaseAseWei,
    walletCapAseWei,
    hardCapAseWei
  ) {
    noValue();
    assert(!storage.has('initialized'), 'already initialized');

    const token = asAddress(tokenAddress, 'token address');
    const treasury = asAddress(treasuryAddress, 'treasury address');
    assert(token !== msg.contractAddress, 'token contract cannot be the presale contract');
    assert(treasury !== msg.contractAddress, 'treasury cannot be the presale contract');
    const decimals = BigInt(String(tokenDecimals));
    const numerator = BigInt(String(priceAseNumerator));
    const denominator = BigInt(String(priceAseDenominator));
    const starts = BigInt(String(saleStartsAtMs));
    const ends = BigInt(String(saleEndsAtMs));
    const minBuy = BigInt(String(minPurchaseAseWei));
    const maxBuy = BigInt(String(maxPurchaseAseWei));
    const walletCap = BigInt(String(walletCapAseWei));
    const hardCap = BigInt(String(hardCapAseWei));

    assert(decimals >= 0n && decimals <= 38n, 'token decimals out of range');
    assert(numerator > 0n && denominator > 0n, 'price ratio must be positive');
    assert(starts > chain.blockTimestamp, 'sale start must be in the future');
    assert(ends > starts, 'sale end must be after sale start');
    assert(minBuy > 0n && maxBuy >= minBuy, 'invalid per-transaction purchase limits');
    assert(walletCap >= maxBuy, 'wallet cap must be at least the max transaction');
    assert(hardCap >= minBuy, 'hard cap must be at least the minimum purchase');

    // Verify the selected token implements the required ARC-20 read surface now.
    const tokenName = String(E(token).name() || '');
    const tokenSymbol = String(E(token).symbol() || '');
    const actualDecimals = BigInt(String(E(token).decimals()));
    const totalSupply = BigInt(String(E(token).totalSupply()));
    assert(tokenName.length > 0 && tokenSymbol.length > 0, 'token metadata is unavailable');
    assert(actualDecimals === decimals, 'configured token decimals do not match token contract');
    assert(totalSupply > 0n, 'token total supply must be greater than zero');

    storage.set('initialized', 'true');
    storage.set('owner', msg.sender);
    storage.set('token', token);
    storage.set('tokenName', tokenName);
    storage.set('tokenSymbol', tokenSymbol);
    storage.set('tokenDecimals', decimals.toString());
    storage.set('treasury', treasury);
    storage.set('priceAseNumerator', numerator.toString());
    storage.set('priceAseDenominator', denominator.toString());
    storage.set('saleStartsAtMs', starts.toString());
    storage.set('saleEndsAtMs', ends.toString());
    storage.set('minPurchaseAseWei', minBuy.toString());
    storage.set('maxPurchaseAseWei', maxBuy.toString());
    storage.set('walletCapAseWei', walletCap.toString());
    storage.set('hardCapAseWei', hardCap.toString());
    storage.set('totalRaisedAseWei', '0');
    storage.set('totalSoldTokenUnits', '0');
    storage.set('paused', 'false');

    emit('PresaleInitialized', {
      owner: msg.sender,
      token,
      tokenName,
      tokenSymbol,
      tokenDecimals: decimals.toString(),
      treasury,
      priceAseNumerator: numerator.toString(),
      priceAseDenominator: denominator.toString(),
      saleStartsAtMs: starts.toString(),
      saleEndsAtMs: ends.toString(),
      minPurchaseAseWei: minBuy.toString(),
      maxPurchaseAseWei: maxBuy.toString(),
      walletCapAseWei: walletCap.toString(),
      hardCapAseWei: hardCap.toString(),
    });
    return true;
  },

  // Purchase with native ASE. msg.value is forwarded to the treasury only after
  // the token delivery succeeds. The chain rolls back both transfers on failure.
  buy() {
    requireInitialized();
    const paid = BigInt(msg.value || '0');
    assert(paid > 0n, 'send ASE with the purchase');
    assert(status() === 'active', 'presale is not open');

    const minBuy = BigInt(get('minPurchaseAseWei'));
    const maxBuy = BigInt(get('maxPurchaseAseWei'));
    const walletCap = BigInt(get('walletCapAseWei'));
    const hardCap = BigInt(get('hardCapAseWei'));
    const raised = BigInt(get('totalRaisedAseWei'));
    const buyerKey = 'buyerAseWei:' + msg.sender;
    const buyerPaid = BigInt(storage.get(buyerKey) || '0');

    assert(paid >= minBuy, 'purchase is below the minimum');
    assert(paid <= maxBuy, 'purchase exceeds the per-transaction maximum');
    assert(buyerPaid + paid <= walletCap, 'purchase exceeds this wallet cap');
    assert(raised + paid <= hardCap, 'purchase exceeds the presale hard cap');

    const tokenAmount = quoteTokenUnits(paid);
    assert(tokenAmount > 0n, 'purchase is too small to receive a token unit');
    const token = tokenContract();
    const saleBalanceBefore = BigInt(token.balanceOf(msg.contractAddress));
    const buyerBalanceBefore = BigInt(token.balanceOf(msg.sender));
    assert(saleBalanceBefore >= tokenAmount, 'not enough $PLAY inventory for this purchase');

    const delivered = token.transfer(msg.sender, tokenAmount.toString());
    assert(delivered === true, 'token transfer failed');
    const saleBalanceAfter = BigInt(token.balanceOf(msg.contractAddress));
    const buyerBalanceAfter = BigInt(token.balanceOf(msg.sender));
    assert(
      saleBalanceBefore - saleBalanceAfter === tokenAmount &&
      buyerBalanceAfter - buyerBalanceBefore === tokenAmount,
      'token must deliver the exact quoted amount without transfer tax'
    );

    // ASE forwarding is part of the same atomic transaction as token delivery.
    transfer(get('treasury'), paid);

    const nextRaised = raised + paid;
    const nextSold = BigInt(get('totalSoldTokenUnits')) + tokenAmount;
    storage.set('totalRaisedAseWei', nextRaised.toString());
    storage.set('totalSoldTokenUnits', nextSold.toString());
    storage.set(buyerKey, (buyerPaid + paid).toString());
    const buyerTokenKey = 'buyerTokenUnits:' + msg.sender;
    storage.set(buyerTokenKey, (BigInt(storage.get(buyerTokenKey) || '0') + tokenAmount).toString());

    emit('Purchased', {
      buyer: msg.sender,
      asePaidWei: paid.toString(),
      tokenAmount: tokenAmount.toString(),
      totalRaisedAseWei: nextRaised.toString(),
      totalSoldTokenUnits: nextSold.toString(),
    });
    return tokenAmount.toString();
  },

  getState() {
    noValue();
    requireInitialized();
    return {
      owner: get('owner'),
      token: get('token'),
      tokenName: get('tokenName'),
      tokenSymbol: get('tokenSymbol'),
      tokenDecimals: get('tokenDecimals'),
      treasury: get('treasury'),
      priceAseNumerator: get('priceAseNumerator'),
      priceAseDenominator: get('priceAseDenominator'),
      saleStartsAtMs: get('saleStartsAtMs'),
      saleEndsAtMs: get('saleEndsAtMs'),
      minPurchaseAseWei: get('minPurchaseAseWei'),
      maxPurchaseAseWei: get('maxPurchaseAseWei'),
      walletCapAseWei: get('walletCapAseWei'),
      hardCapAseWei: get('hardCapAseWei'),
      totalRaisedAseWei: get('totalRaisedAseWei'),
      totalSoldTokenUnits: get('totalSoldTokenUnits'),
      remainingTokenUnits: tokenBalance().toString(),
      paused: storage.get('paused') === 'true',
      status: status(),
    };
  },

  purchasedAseWeiOf(walletAddress) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    return storage.get('buyerAseWei:' + wallet) || '0';
  },

  purchasedTokenUnitsOf(walletAddress) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    return storage.get('buyerTokenUnits:' + wallet) || '0';
  },

  pause() {
    noValue();
    requireInitialized();
    assert(msg.sender === get('owner'), 'owner only');
    assert(status() !== 'ended' && status() !== 'sold-out', 'presale has already ended');
    storage.set('paused', 'true');
    emit('PresalePaused', { owner: msg.sender });
    return true;
  },

  resume() {
    noValue();
    requireInitialized();
    assert(msg.sender === get('owner'), 'owner only');
    assert(chain.blockTimestamp < BigInt(get('saleEndsAtMs')), 'presale has ended');
    assert(BigInt(get('totalRaisedAseWei')) < BigInt(get('hardCapAseWei')), 'presale hard cap reached');
    assert(tokenBalance() > 0n, 'presale has no token inventory');
    storage.set('paused', 'false');
    emit('PresaleResumed', { owner: msg.sender });
    return true;
  },

  withdrawUnsoldTokens() {
    noValue();
    requireInitialized();
    assert(msg.sender === get('owner'), 'owner only');
    assert(
      chain.blockTimestamp >= BigInt(get('saleEndsAtMs')) ||
      BigInt(get('totalRaisedAseWei')) >= BigInt(get('hardCapAseWei')) ||
      tokenBalance() === 0n,
      'presale is still running'
    );
    const amount = tokenBalance();
    if (amount > 0n) {
      const token = tokenContract();
      const owner = get('owner');
      const ownerBefore = BigInt(token.balanceOf(owner));
      const ok = token.transfer(owner, amount.toString());
      const ownerAfter = BigInt(token.balanceOf(owner));
      assert(ok === true && ownerAfter - ownerBefore === amount, 'unsold token withdrawal failed or delivered an unexpected amount');
      assert(tokenBalance() === 0n, 'unsold inventory was not fully withdrawn');
    }
    emit('UnsoldTokensWithdrawn', { owner: msg.sender, amount: amount.toString() });
    return amount.toString();
  },

  saleStatus() {
    noValue();
    requireInitialized();
    return status();
  },

  remainingTokenUnits() {
    noValue();
    requireInitialized();
    return tokenBalance().toString();
  },
});
