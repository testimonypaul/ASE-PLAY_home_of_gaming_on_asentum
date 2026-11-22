// ASE-PLAY $PLAY fixed-price presale — Asentum JavaScript VM
// TESTNET FIRST. The public tokenomics are compiled into this contract.
// Native ASE proceeds and purchase fees stay in this contract until the owner
// manually moves them with withdrawAse(). No automatic treasury/LP routing.
//
// Fixed economics:
//   Supply 100M PLAY; presale allocation 65M PLAY.
//   Price: 0.005 ASE / PLAY (1 ASE buys 200 PLAY).
//   Purchase fee: 8% ON TOP of the buyer's base purchase amount.
//   Minimum base purchase: 5 ASE.
//   Per-wallet total outlay cap: 50,000 ASE INCLUDING the 8% fee.
//   Sale length: exactly 7 days; base-proceeds hard cap: 325,000 ASE.
//   50% delivered at purchase; 50% held in this contract.
//   Locked half releases as 5 weekly 20%-of-locked-half tranches.
//   Each weekly tranche also needs owner-recorded gameplay eligibility.
//   Unsold presale inventory at finalization: 50% burned using the PLAY
//   token burn extension, 50% sent to the owner-selected liquidity recipient.
//   Buyer vesting liabilities remain reserved and extra stray tokens are untouched.
//
// Team reserve (20M) and future activities reserve (15M) are separate token
// allocations. The latter is locked using AseLock v2 from market launch.
// The 2M initial liquidity allocation comes from the 20M team reserve.

const ZERO = '0x' + '0'.repeat(40);
// Replace with the intended owner's lowercase 0x wallet before deployment.
const INITIALIZER_ADDRESS = 'REPLACE_WITH_DEPLOYER_HEX_ADDRESS';
const ASE_UNIT = 10n ** 18n;
const TOTAL_SUPPLY_PLAY = 100_000_000n;
const TEAM_RESERVE_PLAY = 20_000_000n;
const FUTURE_ACTIVITIES_RESERVE_PLAY = 15_000_000n;
const INITIAL_LIQUIDITY_PLAY = 2_000_000n;
const SALE_ALLOCATION_PLAY = 65_000_000n;
const SALE_PRICE_NUMERATOR = 1n;
const SALE_PRICE_DENOMINATOR = 200n;
const PURCHASE_FEE_BPS = 800n;
const MIN_BASE_PURCHASE_ASE = 5n * ASE_UNIT;
const MAX_BASE_PURCHASE_ASE = 50_000n * ASE_UNIT;
const WALLET_GROSS_CAP_ASE = 50_000n * ASE_UNIT;
const SALE_HARD_CAP_ASE = 325_000n * ASE_UNIT;
const SALE_DURATION_MS = 7n * 24n * 60n * 60n * 1000n;
const WEEK_MS = 7n * 24n * 60n * 60n * 1000n;

function requireInitialized() {
  assert(storage.get('initialized') === 'true', 'presale is not initialized');
}

function requireConfiguredInitializer() {
  const initializer = String(INITIALIZER_ADDRESS || '').toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(initializer) && initializer !== ZERO, 'replace INITIALIZER_ADDRESS with the intended owner hex address before deployment');
  assert(String(msg.sender).toLowerCase() === initializer, 'only the configured initializer wallet may initialize this presale');
  return initializer;
}

function effectiveSaleCloseAtMs() {
  const recorded = BigInt(storage.get('saleClosedAtMs') || '0');
  return recorded > 0n ? recorded : BigInt(get('saleEndsAtMs'));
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

function requireOwner() {
  assert(String(msg.sender).toLowerCase() === get('owner'), 'owner only');
}

function tokenContract() {
  return E(get('token'));
}

function tokenUnit() {
  return 10n ** BigInt(get('tokenDecimals'));
}

function tokenBalance() {
  return BigInt(tokenContract().balanceOf(msg.contractAddress));
}

function saleAllocationUnits() {
  return SALE_ALLOCATION_PLAY * tokenUnit();
}

function quoteTokenUnits(baseAseWei) {
  return (baseAseWei * SALE_PRICE_DENOMINATOR * tokenUnit()) / (SALE_PRICE_NUMERATOR * ASE_UNIT);
}

function purchaseFeeWei(baseAseWei) {
  // Round up by one wei where required, never undercharge the published 8%.
  return (baseAseWei * PURCHASE_FEE_BPS + 9_999n) / 10_000n;
}

function lockedOutstandingUnits() {
  const allocated = BigInt(storage.get('totalLockedAllocatedTokenUnits') || '0');
  const claimed = BigInt(storage.get('totalVestedClaimedTokenUnits') || '0');
  return allocated - claimed;
}

function status() {
  if (storage.get('initialized') !== 'true') return 'uninitialized';
  const starts = BigInt(get('saleStartsAtMs'));
  const ends = BigInt(get('saleEndsAtMs'));
  const raised = BigInt(get('totalRaisedAseWei'));
  if (raised >= SALE_HARD_CAP_ASE) return 'sold-out';
  if (chain.blockTimestamp >= ends) return 'ended';
  if (storage.get('saleActivated') !== 'true') return 'awaiting-inventory';
  if (storage.get('paused') === 'true') return 'paused';
  if (chain.blockTimestamp < starts) return 'upcoming';
  return 'active';
}

function trancheAmount(lockedUnits, trancheNumber) {
  const base = lockedUnits / 5n;
  if (trancheNumber < 5) return base;
  return lockedUnits - (base * 4n);
}

({
  init(tokenAddress, tokenDecimals, saleStartsAtMs) {
    noValue();
    assert(!storage.has('initialized'), 'already initialized');
    const initializer = requireConfiguredInitializer();

    const token = asAddress(tokenAddress, 'token address');
    assert(token !== msg.contractAddress, 'token contract cannot be the presale contract');
    const decimals = BigInt(String(tokenDecimals));
    const starts = BigInt(String(saleStartsAtMs));
    assert(decimals >= 0n && decimals <= 38n, 'token decimals out of range');
    assert(starts > chain.blockTimestamp, 'sale start must be in the future');

    const actualDecimals = BigInt(String(E(token).decimals()));
    const actualSupply = BigInt(String(E(token).totalSupply()));
    const tokenName = String(E(token).name() || '');
    const tokenSymbol = String(E(token).symbol() || '');
    assert(actualDecimals === decimals, 'configured decimals do not match token');
    assert(
      actualSupply === TOTAL_SUPPLY_PLAY * (10n ** decimals),
      'token total supply must be exactly 100,000,000 PLAY'
    );
    assert(
      TEAM_RESERVE_PLAY + FUTURE_ACTIVITIES_RESERVE_PLAY + SALE_ALLOCATION_PLAY === TOTAL_SUPPLY_PLAY,
      'compiled token allocations do not balance to the fixed supply'
    );
    assert(tokenName === 'ASE-PLAY Community Token' && tokenSymbol === 'PLAY', 'AsePad Standard Token metadata must match ASE-PLAY');

    storage.set('initialized', 'true');
    storage.set('owner', initializer);
    storage.set('token', token);
    storage.set('tokenName', tokenName);
    storage.set('tokenSymbol', tokenSymbol);
    storage.set('tokenDecimals', decimals.toString());
    storage.set('saleStartsAtMs', starts.toString());
    storage.set('saleEndsAtMs', (starts + SALE_DURATION_MS).toString());
    storage.set('minPurchaseAseWei', MIN_BASE_PURCHASE_ASE.toString());
    storage.set('maxPurchaseAseWei', MAX_BASE_PURCHASE_ASE.toString());
    storage.set('walletCapAseWei', WALLET_GROSS_CAP_ASE.toString());
    storage.set('hardCapAseWei', SALE_HARD_CAP_ASE.toString());
    storage.set('priceAseNumerator', SALE_PRICE_NUMERATOR.toString());
    storage.set('priceAseDenominator', SALE_PRICE_DENOMINATOR.toString());
    storage.set('purchaseFeeBps', PURCHASE_FEE_BPS.toString());
    storage.set('saleAllocationTokenUnits', saleAllocationUnits().toString());
    storage.set('totalRaisedAseWei', '0');
    storage.set('totalFeesCollectedAseWei', '0');
    storage.set('totalGrossCollectedAseWei', '0');
    storage.set('totalAseWithdrawnWei', '0');
    storage.set('saleClosedAtMs', '0');
    storage.set('totalSoldTokenUnits', '0');
    storage.set('totalImmediateDeliveredTokenUnits', '0');
    storage.set('totalLockedAllocatedTokenUnits', '0');
    storage.set('totalVestedClaimedTokenUnits', '0');
    storage.set('saleActivated', 'false');
    storage.set('paused', 'false');
    storage.set('unsoldFinalized', 'false');

    emit('PresaleInitialized', {
      owner: initializer,
      token,
      tokenName,
      tokenSymbol,
      tokenDecimals: decimals.toString(),
      priceAseNumerator: SALE_PRICE_NUMERATOR.toString(),
      priceAseDenominator: SALE_PRICE_DENOMINATOR.toString(),
      purchaseFeeBps: PURCHASE_FEE_BPS.toString(),
      saleStartsAtMs: starts.toString(),
      saleEndsAtMs: (starts + SALE_DURATION_MS).toString(),
      saleAllocationTokenUnits: saleAllocationUnits().toString(),
      walletGrossCapAseWei: WALLET_GROSS_CAP_ASE.toString(),
      hardCapAseWei: SALE_HARD_CAP_ASE.toString(),
    });
    return true;
  },

  activateSale() {
    noValue();
    requireInitialized();
    requireOwner();
    assert(storage.get('saleActivated') !== 'true', 'sale already activated');
    assert(chain.blockTimestamp < BigInt(get('saleEndsAtMs')), 'scheduled sale window has already ended');
    assert(tokenBalance() === saleAllocationUnits(), 'fund exactly 65,000,000 PLAY into the sale contract first');
    storage.set('saleActivated', 'true');
    emit('PresaleActivated', { owner: msg.sender, tokenInventory: tokenBalance().toString() });
    return true;
  },

  // basePurchaseAseWei is the amount the buyer wants to spend on PLAY.
  // The 8% fee is added on top and must be attached in msg.value.
  buy(basePurchaseAseWei) {
    requireInitialized();
    const base = BigInt(String(basePurchaseAseWei));
    const fee = purchaseFeeWei(base);
    const gross = base + fee;
    assert(BigInt(msg.value || '0') === gross, 'attached ASE must equal purchase amount plus the 8% fee');
    assert(status() === 'active', 'presale is not open');
    assert(base >= MIN_BASE_PURCHASE_ASE, 'minimum base purchase is 5 ASE');
    assert(base <= MAX_BASE_PURCHASE_ASE, 'base purchase exceeds the per-transaction maximum');

    const buyer = asAddress(msg.sender, 'buyer wallet');
    const buyerPaidKey = 'buyerAseWei:' + buyer;
    const buyerBaseKey = 'buyerBaseAseWei:' + buyer;
    const buyerPaid = BigInt(storage.get(buyerPaidKey) || '0');
    const buyerBase = BigInt(storage.get(buyerBaseKey) || '0');
    assert(buyerPaid + gross <= WALLET_GROSS_CAP_ASE, 'wallet cap is 50,000 ASE including fees');

    const raised = BigInt(get('totalRaisedAseWei'));
    assert(raised + base <= SALE_HARD_CAP_ASE, 'purchase exceeds the remaining presale hard cap');

    const tokenAmount = quoteTokenUnits(base);
    const immediate = tokenAmount / 2n;
    const locked = tokenAmount - immediate;
    const sold = BigInt(get('totalSoldTokenUnits'));
    assert(tokenAmount > 0n, 'purchase is too small to receive a token unit');
    assert(sold + tokenAmount <= saleAllocationUnits(), 'purchase exceeds the 65,000,000 PLAY presale allocation');

    const token = tokenContract();
    const beforeSale = BigInt(token.balanceOf(msg.contractAddress));
    const beforeBuyer = BigInt(token.balanceOf(buyer));
    assert(beforeSale >= lockedOutstandingUnits() + immediate, 'not enough PLAY inventory to cover delivery and locked claims');
    const ok = token.transfer(buyer, immediate.toString());
    assert(ok === true, 'immediate PLAY transfer failed');
    const afterSale = BigInt(token.balanceOf(msg.contractAddress));
    const afterBuyer = BigInt(token.balanceOf(buyer));
    assert(beforeSale - afterSale === immediate && afterBuyer - beforeBuyer === immediate, 'token must deliver the exact immediate amount');

    const nextRaised = raised + base;
    const nextFees = BigInt(get('totalFeesCollectedAseWei')) + fee;
    const nextGross = BigInt(get('totalGrossCollectedAseWei')) + gross;
    storage.set('totalRaisedAseWei', nextRaised.toString());
    if (nextRaised >= SALE_HARD_CAP_ASE && BigInt(storage.get('saleClosedAtMs') || '0') === 0n) {
      storage.set('saleClosedAtMs', String(chain.blockTimestamp));
    }
    storage.set('totalFeesCollectedAseWei', nextFees.toString());
    storage.set('totalGrossCollectedAseWei', nextGross.toString());
    storage.set(buyerPaidKey, (buyerPaid + gross).toString());
    storage.set(buyerBaseKey, (buyerBase + base).toString());
    storage.set('totalSoldTokenUnits', (sold + tokenAmount).toString());
    storage.set('totalImmediateDeliveredTokenUnits', (BigInt(get('totalImmediateDeliveredTokenUnits')) + immediate).toString());
    storage.set('totalLockedAllocatedTokenUnits', (BigInt(get('totalLockedAllocatedTokenUnits')) + locked).toString());
    storage.set('buyerTokenUnits:' + buyer, (BigInt(storage.get('buyerTokenUnits:' + buyer) || '0') + tokenAmount).toString());
    storage.set('buyerLockedUnits:' + buyer, (BigInt(storage.get('buyerLockedUnits:' + buyer) || '0') + locked).toString());
    // Accrue each purchase's own five tranches. This keeps earlier claims correct
    // even when the same wallet makes later purchases after claiming one or more weeks.
    for (let week = 1n; week <= 5n; week += 1n) {
      const trancheKey = 'buyerTrancheUnits:' + buyer + ':' + week.toString();
      const previous = BigInt(storage.get(trancheKey) || '0');
      storage.set(trancheKey, (previous + trancheAmount(locked, Number(week))).toString());
    }

    emit('Purchased', {
      buyer,
      basePurchaseAseWei: base.toString(),
      feeAseWei: fee.toString(),
      grossPaidAseWei: gross.toString(),
      totalTokenAllocation: tokenAmount.toString(),
      deliveredImmediately: immediate.toString(),
      lockedForGameplayClaims: locked.toString(),
      totalRaisedAseWei: nextRaised.toString(),
      totalFeesCollectedAseWei: nextFees.toString(),
    });
    return { totalTokenUnits: tokenAmount.toString(), deliveredNow: immediate.toString(), locked: locked.toString(), feeAseWei: fee.toString(), grossPaidAseWei: gross.toString() };
  },

  // The owner marks each buyer's weekly gameplay qualification after verification.
  // This does not bypass the tranche's on-chain weekly time gate.
  setGameplayEligibility(walletAddress, trancheNumber, eligible) {
    noValue();
    requireInitialized();
    requireOwner();
    const wallet = asAddress(walletAddress, 'wallet address');
    const tranche = BigInt(String(trancheNumber));
    assert(tranche >= 1n && tranche <= 5n, 'tranche number must be 1 through 5');
    assert(BigInt(storage.get('buyerLockedUnits:' + wallet) || '0') > 0n, 'wallet has no locked PLAY allocation');
    assert(typeof eligible === 'boolean', 'eligible must be true or false');
    storage.set('eligible:' + wallet + ':' + tranche.toString(), eligible ? 'true' : 'false');
    emit('GameplayEligibilityUpdated', { owner: msg.sender, wallet, trancheNumber: tranche.toString(), eligible });
    return true;
  },

  claimVested() {
    noValue();
    requireInitialized();
    const wallet = asAddress(msg.sender, 'claim wallet');
    const locked = BigInt(storage.get('buyerLockedUnits:' + wallet) || '0');
    assert(locked > 0n, 'wallet has no locked PLAY allocation');
    const claimedKey = 'claimedTranches:' + wallet;
    let claimedMask = BigInt(storage.get(claimedKey) || '0');
    let amount = 0n;
    const ends = effectiveSaleCloseAtMs();
    for (let week = 1n; week <= 5n; week += 1n) {
      const mask = 1n << (week - 1n);
      const alreadyClaimed = (claimedMask & mask) !== 0n;
      const eligible = storage.get('eligible:' + wallet + ':' + week.toString()) === 'true';
      const unlockedAt = ends + (week * WEEK_MS);
      if (!alreadyClaimed && eligible && chain.blockTimestamp >= unlockedAt) {
        amount += BigInt(storage.get('buyerTrancheUnits:' + wallet + ':' + week.toString()) || '0');
        claimedMask |= mask;
      }
    }
    assert(amount > 0n, 'no gameplay-approved weekly tranche is currently claimable');
    const token = tokenContract();
    const beforeSale = BigInt(token.balanceOf(msg.contractAddress));
    const beforeBuyer = BigInt(token.balanceOf(wallet));
    assert(beforeSale >= amount, 'locked PLAY inventory is not available');
    const ok = token.transfer(wallet, amount.toString());
    assert(ok === true, 'vested PLAY transfer failed');
    const afterSale = BigInt(token.balanceOf(msg.contractAddress));
    const afterBuyer = BigInt(token.balanceOf(wallet));
    assert(beforeSale - afterSale === amount && afterBuyer - beforeBuyer === amount, 'claim did not deliver the exact PLAY amount');
    storage.set(claimedKey, claimedMask.toString());
    const buyerClaimedKey = 'buyerVestedClaimedUnits:' + wallet;
    storage.set(buyerClaimedKey, (BigInt(storage.get(buyerClaimedKey) || '0') + amount).toString());
    storage.set('totalVestedClaimedTokenUnits', (BigInt(get('totalVestedClaimedTokenUnits')) + amount).toString());
    emit('VestedTokensClaimed', { beneficiary: wallet, amount: amount.toString(), claimedTranchesMask: claimedMask.toString() });
    return amount.toString();
  },

  purchasedAseWeiOf(walletAddress) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    return storage.get('buyerAseWei:' + wallet) || '0';
  },

  purchasedBaseAseWeiOf(walletAddress) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    return storage.get('buyerBaseAseWei:' + wallet) || '0';
  },

  purchasedTokenUnitsOf(walletAddress) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    return storage.get('buyerTokenUnits:' + wallet) || '0';
  },

  lockedOutstandingTokenUnitsOf(walletAddress) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    const allocated = BigInt(storage.get('buyerLockedUnits:' + wallet) || '0');
    const claimed = BigInt(storage.get('buyerVestedClaimedUnits:' + wallet) || '0');
    return (allocated - claimed).toString();
  },

  gameplayEligibilityOf(walletAddress, trancheNumber) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    const tranche = BigInt(String(trancheNumber));
    assert(tranche >= 1n && tranche <= 5n, 'tranche number must be 1 through 5');
    return storage.get('eligible:' + wallet + ':' + tranche.toString()) === 'true';
  },

  getVestingSchedule(walletAddress) {
    noValue();
    requireInitialized();
    const wallet = asAddress(walletAddress, 'wallet address');
    const allocated = BigInt(storage.get('buyerLockedUnits:' + wallet) || '0');
    const claimedMask = BigInt(storage.get('claimedTranches:' + wallet) || '0');
    const closeAt = effectiveSaleCloseAtMs();
    const result = [];
    for (let week = 1n; week <= 5n; week += 1n) {
      const mask = 1n << (week - 1n);
      const claimed = (claimedMask & mask) !== 0n;
      const eligible = storage.get('eligible:' + wallet + ':' + week.toString()) === 'true';
      const unlockAt = closeAt + (week * WEEK_MS);
      result.push({
        trancheNumber: week.toString(),
        amountTokenUnits: (BigInt(storage.get('buyerTrancheUnits:' + wallet + ':' + week.toString()) || '0')).toString(),
        unlockAtMs: unlockAt.toString(),
        eligible,
        claimed,
        claimable: !claimed && eligible && chain.blockTimestamp >= unlockAt,
      });
    }
    return result;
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
      totalSupplyPlay: TOTAL_SUPPLY_PLAY.toString(),
      teamReservePlay: TEAM_RESERVE_PLAY.toString(),
      initialLiquidityPlay: INITIAL_LIQUIDITY_PLAY.toString(),
      futureActivitiesReservePlay: FUTURE_ACTIVITIES_RESERVE_PLAY.toString(),
      presaleAllocationPlay: SALE_ALLOCATION_PLAY.toString(),
      priceAseNumerator: get('priceAseNumerator'),
      priceAseDenominator: get('priceAseDenominator'),
      purchaseFeeBps: get('purchaseFeeBps'),
      saleStartsAtMs: get('saleStartsAtMs'),
      saleEndsAtMs: get('saleEndsAtMs'),
      saleClosedAtMs: storage.get('saleClosedAtMs') || '0',
      effectiveSaleCloseAtMs: effectiveSaleCloseAtMs().toString(),
      tokenBurnSupported: storage.get('tokenBurnSupported') === 'true',
      minPurchaseAseWei: get('minPurchaseAseWei'),
      maxPurchaseAseWei: get('maxPurchaseAseWei'),
      walletCapAseWei: get('walletCapAseWei'),
      hardCapAseWei: get('hardCapAseWei'),
      saleAllocationTokenUnits: get('saleAllocationTokenUnits'),
      totalRaisedAseWei: get('totalRaisedAseWei'),
      totalFeesCollectedAseWei: get('totalFeesCollectedAseWei'),
      totalGrossCollectedAseWei: get('totalGrossCollectedAseWei'),
      totalAseWithdrawnWei: get('totalAseWithdrawnWei'),
      totalSoldTokenUnits: get('totalSoldTokenUnits'),
      totalImmediateDeliveredTokenUnits: get('totalImmediateDeliveredTokenUnits'),
      totalLockedAllocatedTokenUnits: get('totalLockedAllocatedTokenUnits'),
      totalVestedClaimedTokenUnits: get('totalVestedClaimedTokenUnits'),
      remainingTokenUnits: tokenBalance().toString(),
      unsoldFinalized: storage.get('unsoldFinalized') === 'true',
      saleActivated: storage.get('saleActivated') === 'true',
      paused: storage.get('paused') === 'true',
      status: status(),
    };
  },

  getAccounting() {
    noValue();
    requireInitialized();
    return {
      baseProceedsAseWei: get('totalRaisedAseWei'),
      purchaseFeesAseWei: get('totalFeesCollectedAseWei'),
      grossBuyerPaymentsAseWei: get('totalGrossCollectedAseWei'),
      totalAseWithdrawnWei: get('totalAseWithdrawnWei'),
      lockedPlayOutstandingUnits: lockedOutstandingUnits().toString(),
      contractPlayBalanceUnits: tokenBalance().toString(),
    };
  },

  pause() {
    noValue();
    requireInitialized();
    requireOwner();
    assert(status() !== 'ended' && status() !== 'sold-out', 'presale has already ended');
    storage.set('paused', 'true');
    emit('PresalePaused', { owner: msg.sender });
    return true;
  },

  resume() {
    noValue();
    requireInitialized();
    requireOwner();
    assert(chain.blockTimestamp < BigInt(get('saleEndsAtMs')), 'presale has ended');
    assert(BigInt(get('totalRaisedAseWei')) < SALE_HARD_CAP_ASE, 'presale hard cap reached');
    assert(storage.get('saleActivated') === 'true', 'sale inventory is not activated');
    storage.set('paused', 'false');
    emit('PresaleResumed', { owner: msg.sender });
    return true;
  },

  // Native ASE is deliberately not routed automatically. The owner can move
  // any amount to a treasury, liquidity destination or reserve wallet at any time.
  withdrawAse(destination, amountAseWei) {
    noValue();
    requireInitialized();
    requireOwner();
    const to = asAddress(destination, 'ASE destination');
    assert(to !== msg.contractAddress, 'destination cannot be this presale contract');
    const amount = BigInt(String(amountAseWei));
    assert(amount > 0n, 'withdrawal amount must be positive');
    transfer(to, amount);
    const total = BigInt(get('totalAseWithdrawnWei')) + amount;
    storage.set('totalAseWithdrawnWei', total.toString());
    emit('AseWithdrawn', { owner: msg.sender, destination: to, amountAseWei: amount.toString(), totalAseWithdrawnWei: total.toString() });
    return amount.toString();
  },

  // After close, split only genuinely unsold inventory. Outstanding buyer
  // vesting claims remain reserved. ARC-20 has no standard burn() method and
  // normal transfers to 0x0 must revert, so the designated half is sent to a
  // caller-supplied NON-ZERO dead/burn address. This makes the balance
  // inaccessible only if that address is truly unrecoverable; totalSupply
  // does not decrease. The other half goes to the selected liquidity wallet.
  finalizeUnsoldTokens(deadAddress, liquidityRecipient) {
    noValue();
    requireInitialized();
    requireOwner();
    assert(storage.get('unsoldFinalized') !== 'true', 'unsold inventory already finalized');
    assert(
      chain.blockTimestamp >= BigInt(get('saleEndsAtMs')) || BigInt(get('totalRaisedAseWei')) >= SALE_HARD_CAP_ASE,
      'presale has not ended'
    );
    const dead = asAddress(deadAddress, 'non-zero dead/burn address');
    const recipient = asAddress(liquidityRecipient, 'liquidity recipient');
    assert(dead !== recipient, 'dead address and liquidity recipient must be different');
    assert(dead !== msg.contractAddress && dead !== get('token'), 'dead address cannot be the presale or PLAY token contract');
    assert(recipient !== msg.contractAddress && recipient !== get('token'), 'liquidity recipient cannot be the presale or PLAY token contract');
    assert(dead !== String(msg.sender).toLowerCase(), 'dead address cannot be the connected owner wallet');
    const balance = tokenBalance();
    const reserved = lockedOutstandingUnits();
    const sold = BigInt(get('totalSoldTokenUnits'));
    const unsold = saleAllocationUnits() - sold;
    assert(balance >= reserved + unsold, 'PLAY balance is below unsold inventory plus outstanding buyer claims');
    const deadAmount = unsold / 2n;
    const liquidityAmount = unsold - deadAmount;
    const token = tokenContract();

    if (deadAmount > 0n) {
      const before = BigInt(token.balanceOf(msg.contractAddress));
      const deadBefore = BigInt(token.balanceOf(dead));
      const ok = token.transfer(dead, deadAmount.toString());
      const after = BigInt(token.balanceOf(msg.contractAddress));
      const deadAfter = BigInt(token.balanceOf(dead));
      assert(ok === true && before - after === deadAmount && deadAfter - deadBefore === deadAmount, 'transfer to the selected dead address failed');
    }
    if (liquidityAmount > 0n) {
      const before = BigInt(token.balanceOf(msg.contractAddress));
      const recipientBefore = BigInt(token.balanceOf(recipient));
      const ok = token.transfer(recipient, liquidityAmount.toString());
      const after = BigInt(token.balanceOf(msg.contractAddress));
      const recipientAfter = BigInt(token.balanceOf(recipient));
      assert(ok === true && before - after === liquidityAmount && recipientAfter - recipientBefore === liquidityAmount, 'liquidity token transfer failed');
    }
    storage.set('unsoldFinalized', 'true');
    emit('UnsoldTokensFinalized', {
      owner: msg.sender,
      unsoldTokenUnits: unsold.toString(),
      sentToDeadAddress: deadAmount.toString(),
      deadAddress: dead,
      sentToLiquidityRecipient: liquidityAmount.toString(),
      liquidityRecipient: recipient,
      lockedBuyerClaimsReserved: reserved.toString(),
      totalSupplyReduced: false,
    });
    return { unsold: unsold.toString(), sentToDeadAddress: deadAmount.toString(), deadAddress: dead, liquidity: liquidityAmount.toString() };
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
