// ASE-PLAY AseFlip $PLAY wager contract
// Asentum testnet only (chain ID 1423). Plain JavaScript contract source.
//
// Token: official $PLAY ARC-20 token, fixed at init.
// All token amounts are 18-decimal base units.
// No native ASE is accepted for wagers. ASE is only used for network gas.
//
// IMPORTANT RANDOMNESS NOTE:
// This is operator-assisted SHA-256 commit/reveal, not a trustless VRF.
// A resolver commits to a unique secret hash before a player can wager.
// The resolver can still withhold a reveal; the player can recover the stake
// after the refund delay. Do not use for mainnet or real-value play before
// an independent audit and a stronger randomness / liveness design.

const PLAY_TOKEN_ASE1 = 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
const PLAY_DECIMALS = 18n;
const PLAY_UNIT = 10n ** PLAY_DECIMALS;
const MIN_PLAYER_BALANCE = 5000n * PLAY_UNIT;
const MAX_GROSS_PAYOUT = 50000n * PLAY_UNIT;
const SETTLEMENT_DELAY_BLOCKS = 3n;
const REFUND_DELAY_BLOCKS = 60n;
const ALLOWED_STAKES = [
  500n * PLAY_UNIT,
  1000n * PLAY_UNIT,
  2000n * PLAY_UNIT,
  5000n * PLAY_UNIT,
  10000n * PLAY_UNIT,
];
const ALLOWED_MULTIPLIERS = [150n, 200n, 250n, 300n, 450n, 500n];

function _sha256hex(ascii) {
  function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bytes = [];
  for (let i = 0; i < ascii.length; i++) bytes.push(ascii.charCodeAt(i) & 0xff);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 3; i >= 0; i--) bytes.push(0);
  for (let i = 3; i >= 0; i--) bytes.push((bitLen >>> (8 * i)) & 0xff);
  const w = new Array(64);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) |
        (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
      const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

const _B32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const _B32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function _normAddr(addr) {
  const a = String(addr || '').toLowerCase();
  if (/^0x[0-9a-f]{40}$/.test(a)) return a;
  if (!/^ase1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(a)) throw new Error('invalid address format');
  const data = [];
  for (let i = 4; i < a.length; i++) data.push(_B32.indexOf(a.charAt(i)));
  const vals = [3, 3, 3, 0, 1, 19, 5].concat(data);
  let chk = 1;
  for (const v of vals) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ _B32_GEN[i]) >>> 0;
  }
  if (chk !== 1) throw new Error('address checksum invalid');
  let acc = 0, bits = 0, hex = '';
  for (let j = 0; j < 32; j++) {
    acc = (acc << 5) | data[j];
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      hex += ((acc >> bits) & 255).toString(16).padStart(2, '0');
      acc &= (1 << bits) - 1;
    }
  }
  return '0x' + hex;
}

function _bi(v, field) {
  const s = String(v);
  if (!/^[0-9]+$/.test(s)) throw new Error('invalid integer for ' + field);
  try { return BigInt(s); } catch { throw new Error('invalid integer for ' + field); }
}
function _hexOk(s, min, max) {
  return typeof s === 'string' && new RegExp('^[a-f0-9]{' + min + ',' + max + '}$').test(s);
}
function _requireTestnet() {
  if (chain.chainId !== 1423n) throw new Error('AseFlip PLAY contract is restricted to Asentum testnet (chain 1423)');
}
function _requireInitialized() {
  if (storage.get('initialized') !== 'true') throw new Error('not initialized');
  _requireTestnet();
}
function _requireOwner() {
  const owner = storage.get('owner');
  if (_normAddr(msg.sender) !== owner) throw new Error('owner only');
  return owner;
}
function _requireResolver() {
  const resolver = storage.get('resolver');
  const sender = _normAddr(msg.sender);
  if (sender !== resolver && sender !== storage.get('owner')) throw new Error('resolver only');
  return sender;
}
function _nonzeroAddr(address, label) {
  const normalized = _normAddr(address);
  if (normalized === '0x' + '0'.repeat(40)) throw new Error((label || 'address') + ' cannot be the zero address');
  return normalized;
}
function _tokenAddress() {
  const token = storage.get('token');
  if (!token) throw new Error('token not initialized');
  return token;
}
function _tokenBool(value, action) {
  if (!(value === true || value === 'true' || value === 1 || value === '1')) {
    throw new Error('$PLAY token ' + action + ' failed');
  }
}
function _tokenBalance(address) {
  return BigInt(E(_tokenAddress()).balanceOf(_normAddr(address)));
}
function _assertSolvent() {
  const actual = _tokenBalance(msg.contractAddress);
  const tracked = BigInt(storage.get('trackedPlay') || '0');
  const reserved = BigInt(storage.get('reservedPlay') || '0');
  if (actual < tracked) throw new Error('PLAY token balance is below the tracked balance');
  if (tracked < reserved) throw new Error('PLAY bankroll is below reserved payout liabilities');
}
function _loadCommit(playId) {
  const raw = storage.get('commit:' + playId);
  if (!raw) throw new Error('no seed commitment for this play');
  return JSON.parse(raw);
}
function _saveCommit(commit) {
  storage.set('commit:' + commit.playId, JSON.stringify(commit));
}
function _loadPlay(playId) {
  const raw = storage.get('play:' + playId);
  if (!raw) throw new Error('unknown PLAY round');
  return JSON.parse(raw);
}
function _savePlay(play) {
  storage.set('play:' + play.playId, JSON.stringify(play));
}
function _isStakeAllowed(stake) {
  return ALLOWED_STAKES.some((amount) => amount === stake);
}
function _isMultiplierAllowed(multiplier) {
  return ALLOWED_MULTIPLIERS.some((amount) => amount === multiplier);
}
function _transferPlay(to, amount) {
  if (amount <= 0n) return;
  _tokenBool(E(_tokenAddress()).transfer(_normAddr(to), amount.toString()), 'transfer');
}

({
  init(resolverAddress) {
    if (storage.get('initialized') === 'true') throw new Error('already initialized');
    _requireTestnet();
    const token = _normAddr(PLAY_TOKEN_ASE1);
    const decimals = Number(E(token).decimals());
    if (decimals !== 18) throw new Error('configured $PLAY token must use 18 decimals');
    const owner = _normAddr(msg.sender);
    const resolver = resolverAddress ? _nonzeroAddr(resolverAddress, 'resolver') : owner;
    storage.set('initialized', 'true');
    storage.set('owner', owner);
    storage.set('resolver', resolver);
    storage.set('token', token);
    storage.set('paused', 'false');
    storage.set('trackedPlay', '0');
    storage.set('reservedPlay', '0');
    storage.set('totalPlays', '0');
    storage.set('totalSettled', '0');
    storage.set('totalRefunded', '0');
    storage.set('pendingPlays', '0');
    emit('AseFlipPlayInitialized', {
      owner,
      resolver,
      token,
      tokenDisplay: PLAY_TOKEN_ASE1,
      policy: 'play-arc20-zero-edge-commit-reveal-v1',
    });
    return { owner, resolver, token: PLAY_TOKEN_ASE1, decimals: 18 };
  },

  // Resolver publishes a one-use secret commitment BEFORE the player's wager.
  // The player address is bound into the commitment to prevent front-running.
  commitSeed(playerAddress, playId, seedHash) {
    _requireInitialized();
    if (storage.get('paused') === 'true') throw new Error('new PLAY rounds are paused');
    _requireResolver();
    const player = _nonzeroAddr(playerAddress, 'player');
    const id = String(playId || '');
    const hash = String(seedHash || '').toLowerCase();
    if (!/^[a-f0-9]{32,64}$/.test(id)) throw new Error('playId must be 32-64 lowercase hex characters');
    if (!_hexOk(hash, 64, 64)) throw new Error('seedHash must be 64 lowercase hex characters');
    if (storage.has('commit:' + id) || storage.has('play:' + id)) throw new Error('playId has already been used');
    if (storage.has('used-seed:' + hash)) throw new Error('seed commitment hash has already been used');
    const commit = {
      playId: id,
      player,
      seedHash: hash,
      status: 'available',
      committedBlock: String(chain.blockNumber),
      consumedBlock: null,
    };
    storage.set('used-seed:' + hash, '1');
    _saveCommit(commit);
    emit('PlaySeedCommitted', { playId: id, player, seedHash: hash, committedBlock: commit.committedBlock });
    return commit;
  },

  // Resolver may cancel only an unused commitment. Its hash remains burned.
  cancelSeedCommit(playId) {
    _requireInitialized();
    _requireResolver();
    const id = String(playId || '');
    const commit = _loadCommit(id);
    if (commit.status !== 'available') throw new Error('commitment is not available to cancel');
    commit.status = 'cancelled';
    commit.cancelledBlock = String(chain.blockNumber);
    _saveCommit(commit);
    emit('PlaySeedCommitCancelled', { playId: id, player: commit.player });
    return commit;
  },

  // Player must first approve this contract to spend the exact PLAY wager.
  // stakeAmountBaseUnits is a decimal string in 18-decimal token base units.
  playPlay(playId, playerSeed, stakeAmountBaseUnits, multiplierHundredths) {
    _requireInitialized();
    if (storage.get('paused') === 'true') throw new Error('new PLAY rounds are paused');
    const player = _normAddr(msg.sender);
    const id = String(playId || '');
    const seed = String(playerSeed || '').toLowerCase();
    if (!/^[a-f0-9]{32,64}$/.test(id)) throw new Error('playId must be 32-64 lowercase hex characters');
    if (!_hexOk(seed, 64, 64)) throw new Error('playerSeed must be 64 lowercase hex characters');
    if (storage.has('play:' + id)) throw new Error('playId already used');
    const commit = _loadCommit(id);
    if (commit.status !== 'available') throw new Error('seed commitment is not available');
    if (commit.player !== player) throw new Error('seed commitment is for a different player');
    const stake = _bi(stakeAmountBaseUnits, 'stakeAmountBaseUnits');
    const multiplier = _bi(multiplierHundredths, 'multiplierHundredths');
    if (!_isStakeAllowed(stake)) throw new Error('stake must be 500, 1000, 2000, 5000 or 10000 PLAY');
    if (!_isMultiplierAllowed(multiplier)) throw new Error('multiplier must be 1.5x, 2x, 2.5x, 3x, 4.5x or 5x');
    const grossPayout = (stake * multiplier) / 100n;
    if (grossPayout <= 0n || grossPayout > MAX_GROSS_PAYOUT) throw new Error('gross payout exceeds the 50000 PLAY cap');

    _assertSolvent();
    const token = _tokenAddress();
    const playerBalance = BigInt(E(token).balanceOf(player));
    if (playerBalance < MIN_PLAYER_BALANCE) throw new Error('wallet must hold at least 5000 PLAY before wagering');
    const allowance = BigInt(E(token).allowance(player, msg.contractAddress));
    if (allowance < stake) throw new Error('approve this contract for at least the selected PLAY wager');

    const tracked = BigInt(storage.get('trackedPlay') || '0');
    const reserved = BigInt(storage.get('reservedPlay') || '0');
    if (tracked + stake < reserved + grossPayout) throw new Error('PLAY bankroll cannot cover this maximum payout');

    _tokenBool(E(token).transferFrom(player, msg.contractAddress, stake.toString()), 'transferFrom');
    const nextTracked = tracked + stake;
    const nextReserved = reserved + grossPayout;
    const actualAfterDeposit = BigInt(E(token).balanceOf(msg.contractAddress));
    if (actualAfterDeposit < nextTracked || nextTracked < nextReserved) throw new Error('PLAY deposit did not leave the bankroll fully collateralized');

    const created = BigInt(chain.blockNumber);
    const play = {
      playId: id,
      player,
      stakeBaseUnits: String(stake),
      multiplierHundredths: String(multiplier),
      grossPayoutBaseUnits: String(grossPayout),
      winChanceNumerator: '100',
      winChanceDenominator: String(multiplier),
      playerSeed: seed,
      seedHash: commit.seedHash,
      status: 'pending',
      won: null,
      resultHash: null,
      payoutBaseUnits: '0',
      createdBlock: String(created),
      settleAfterBlock: String(created + SETTLEMENT_DELAY_BLOCKS),
      refundAfterBlock: String(created + REFUND_DELAY_BLOCKS),
      settledBlock: null,
      settledBy: null,
    };
    commit.status = 'consumed';
    commit.consumedBlock = String(created);
    _saveCommit(commit);
    _savePlay(play);
    storage.set('trackedPlay', String(nextTracked));
    storage.set('reservedPlay', String(nextReserved));
    storage.set('pendingPlays', String(BigInt(storage.get('pendingPlays') || '0') + 1n));
    storage.set('totalPlays', String(BigInt(storage.get('totalPlays') || '0') + 1n));
    emit('PlayStarted', {
      playId: id,
      player,
      stakeBaseUnits: String(stake),
      multiplierHundredths: String(multiplier),
      grossPayoutBaseUnits: String(grossPayout),
      seedHash: commit.seedHash,
      createdBlock: String(created),
      settleAfterBlock: play.settleAfterBlock,
      refundAfterBlock: play.refundAfterBlock,
    });
    return {
      playId: id,
      status: 'pending',
      stakeBaseUnits: String(stake),
      grossPayoutBaseUnits: String(grossPayout),
      settleAfterBlock: play.settleAfterBlock,
      refundAfterBlock: play.refundAfterBlock,
    };
  },

  // Anyone can settle after the maturity window, provided the resolver's
  // precommitted secret is revealed. This makes settlement submission public.
  settlePlay(playId, houseSeed) {
    _requireInitialized();
    const id = String(playId || '');
    const play = _loadPlay(id);
    if (play.status !== 'pending') throw new Error('PLAY round is not pending');
    const now = BigInt(chain.blockNumber);
    if (now < BigInt(play.settleAfterBlock)) throw new Error('PLAY round is not mature yet');
    const secret = String(houseSeed || '').toLowerCase();
    if (!_hexOk(secret, 64, 64)) throw new Error('houseSeed must be 64 lowercase hex characters');
    const expectedCommit = _sha256hex('ASEFLIP-PLAY-SEED-V1|' + secret);
    if (expectedCommit !== play.seedHash) throw new Error('houseSeed does not match the committed hash');

    const digest = _sha256hex('ASEFLIP-PLAY-RESULT-V1|' + secret + '|' + play.playId + '|' + play.playerSeed);
    const score = BigInt('0x' + digest);
    const multiplier = BigInt(play.multiplierHundredths);
    const threshold = ((1n << 256n) * 100n) / multiplier;
    const won = score < threshold;
    const grossPayout = BigInt(play.grossPayoutBaseUnits);
    const tracked = BigInt(storage.get('trackedPlay') || '0');
    const reserved = BigInt(storage.get('reservedPlay') || '0');
    const pending = BigInt(storage.get('pendingPlays') || '0');
    if (reserved < grossPayout || pending <= 0n) throw new Error('PLAY accounting underflow');
    if (tracked < reserved) throw new Error('PLAY bankroll accounting invariant failed');

    const payout = won ? grossPayout : 0n;
    const nextTracked = tracked - payout;
    const nextReserved = reserved - grossPayout;
    play.status = 'settled';
    play.won = won;
    play.resultHash = digest;
    play.payoutBaseUnits = String(payout);
    play.settledBlock = String(now);
    play.settledBy = _normAddr(msg.sender);
    storage.set('trackedPlay', String(nextTracked));
    storage.set('reservedPlay', String(nextReserved));
    storage.set('pendingPlays', String(pending - 1n));
    storage.set('totalSettled', String(BigInt(storage.get('totalSettled') || '0') + 1n));
    _savePlay(play);
    if (payout > 0n) _transferPlay(play.player, payout);
    _assertSolvent();
    emit('PlaySettled', {
      playId: id,
      player: play.player,
      won,
      resultHash: digest,
      stakeBaseUnits: play.stakeBaseUnits,
      multiplierHundredths: play.multiplierHundredths,
      payoutBaseUnits: String(payout),
      feeBaseUnits: '0',
      settledBlock: String(now),
      settledBy: play.settledBy,
    });
    return {
      playId: id,
      status: 'settled',
      won,
      resultHash: digest,
      payoutBaseUnits: String(payout),
      feeBaseUnits: '0',
    };
  },

  // Only the player can recover an unresolved wager after the fixed timeout.
  // The full stake is returned; no fee is charged on a refund.
  refundPlay(playId) {
    _requireInitialized();
    const id = String(playId || '');
    const play = _loadPlay(id);
    if (play.status !== 'pending') throw new Error('PLAY round is not pending');
    if (_normAddr(msg.sender) !== play.player) throw new Error('only the player can refund this PLAY round');
    const now = BigInt(chain.blockNumber);
    if (now < BigInt(play.refundAfterBlock)) throw new Error('PLAY refund is not available yet');
    const stake = BigInt(play.stakeBaseUnits);
    const grossPayout = BigInt(play.grossPayoutBaseUnits);
    const tracked = BigInt(storage.get('trackedPlay') || '0');
    const reserved = BigInt(storage.get('reservedPlay') || '0');
    const pending = BigInt(storage.get('pendingPlays') || '0');
    if (tracked < stake || reserved < grossPayout || pending <= 0n) throw new Error('PLAY refund accounting invariant failed');
    const nextTracked = tracked - stake;
    const nextReserved = reserved - grossPayout;
    if (nextTracked < nextReserved) throw new Error('refund would under-collateralize another PLAY round');

    play.status = 'refunded';
    play.payoutBaseUnits = String(stake);
    play.refundedBlock = String(now);
    storage.set('trackedPlay', String(nextTracked));
    storage.set('reservedPlay', String(nextReserved));
    storage.set('pendingPlays', String(pending - 1n));
    storage.set('totalRefunded', String(BigInt(storage.get('totalRefunded') || '0') + 1n));
    _savePlay(play);
    _transferPlay(play.player, stake);
    _assertSolvent();
    emit('PlayRefunded', {
      playId: id,
      player: play.player,
      refundBaseUnits: String(stake),
      refundedBlock: String(now),
    });
    return { playId: id, status: 'refunded', refundBaseUnits: String(stake) };
  },

  // Owner approves this contract, then calls fundBankroll(amountBaseUnits).
  fundBankroll(amountBaseUnits) {
    _requireInitialized();
    _requireOwner();
    const amount = _bi(amountBaseUnits, 'amountBaseUnits');
    if (amount <= 0n) throw new Error('bankroll deposit must be positive');
    _assertSolvent();
    const owner = storage.get('owner');
    const allowance = BigInt(E(_tokenAddress()).allowance(owner, msg.contractAddress));
    if (allowance < amount) throw new Error('approve this contract for the bankroll deposit first');
    _tokenBool(E(_tokenAddress()).transferFrom(owner, msg.contractAddress, amount.toString()), 'transferFrom');
    const next = BigInt(storage.get('trackedPlay') || '0') + amount;
    if (BigInt(E(_tokenAddress()).balanceOf(msg.contractAddress)) < next) throw new Error('PLAY bankroll deposit did not arrive');
    storage.set('trackedPlay', String(next));
    emit('PlayBankrollFunded', { from: owner, amountBaseUnits: String(amount), trackedPlay: String(next) });
    return String(next);
  },

  // Reconcile unsolicited PLAY transfers into the tracked bankroll.
  syncDonations() {
    _requireInitialized();
    _requireOwner();
    const actual = _tokenBalance(msg.contractAddress);
    const tracked = BigInt(storage.get('trackedPlay') || '0');
    if (actual < tracked) throw new Error('actual PLAY balance is below tracked bankroll');
    const donation = actual - tracked;
    if (donation <= 0n) throw new Error('no untracked PLAY donation to sync');
    storage.set('trackedPlay', String(actual));
    emit('PlayDonationsSynced', { amountBaseUnits: String(donation), trackedPlay: String(actual) });
    return String(actual);
  },

  // Withdraw only free bankroll, never tokens reserved for pending winnings.
  withdrawSurplus(toAddress, amountBaseUnits) {
    _requireInitialized();
    _requireOwner();
    const to = _nonzeroAddr(toAddress, 'withdrawal recipient');
    const amount = _bi(amountBaseUnits, 'amountBaseUnits');
    if (amount <= 0n) throw new Error('withdrawal must be positive');
    _assertSolvent();
    const tracked = BigInt(storage.get('trackedPlay') || '0');
    const reserved = BigInt(storage.get('reservedPlay') || '0');
    const available = tracked - reserved;
    if (amount > available) throw new Error('withdrawal would consume reserved PLAY payouts');
    storage.set('trackedPlay', String(tracked - amount));
    _transferPlay(to, amount);
    _assertSolvent();
    emit('PlaySurplusWithdrawn', { to, amountBaseUnits: String(amount) });
    return String(tracked - amount);
  },

  setPaused(pausedInput) {
    _requireInitialized();
    _requireOwner();
    let paused;
    if (pausedInput === true || pausedInput === 'true') paused = true;
    else if (pausedInput === false || pausedInput === 'false') paused = false;
    else throw new Error('paused must be true or false');
    storage.set('paused', paused ? 'true' : 'false');
    emit('PlayPauseChanged', { paused });
    return paused;
  },

  setResolver(nextResolver) {
    _requireInitialized();
    _requireOwner();
    const resolver = _nonzeroAddr(nextResolver, 'resolver');
    storage.set('resolver', resolver);
    emit('PlayResolverChanged', { resolver });
    return resolver;
  },

  getPolicy() {
    return {
      tokenAddress: PLAY_TOKEN_ASE1,
      tokenDecimals: '18',
      minimumWalletBalance: String(MIN_PLAYER_BALANCE),
      minimumStake: String(MIN_STAKE),
      allowedStakes: ALLOWED_STAKES.map(String),
      allowedMultipliersHundredths: ALLOWED_MULTIPLIERS.map(String),
      maximumGrossPayout: String(MAX_GROSS_PAYOUT),
      houseEdgeBps: '0',
      houseFeeBps: '0',
      payoutIncludesStake: true,
      settlementDelayBlocks: String(SETTLEMENT_DELAY_BLOCKS),
      refundDelayBlocks: String(REFUND_DELAY_BLOCKS),
      outcomeMode: 'sha256-operator-commit-reveal-v1',
      testnetOnly: true,
      randomnessWarning: 'A resolver can withhold a reveal. This is not trustless VRF or a production randomness system.',
    };
  },

  // This getter intentionally reads storage only. Asentum executes view calls
  // without cross-contract access, so the ARC-20 balance must be read directly
  // from the PLAY token contract by the caller (balanceOf(gameContractAddress)).
  // Transaction methods still call _assertSolvent() against the live token balance
  // before changing bankrolls, accepting wagers, settling or withdrawing funds.
  getAccounting() {
    const tracked = BigInt(storage.get('trackedPlay') || '0');
    const reserved = BigInt(storage.get('reservedPlay') || '0');
    const ledgerInvariantOk = tracked >= reserved;
    return {
      initialized: storage.get('initialized') === 'true',
      paused: storage.get('paused') === 'true',
      tokenAddress: PLAY_TOKEN_ASE1,
      actualBalanceBaseUnits: null,
      trackedBalanceBaseUnits: String(tracked),
      reservedPayoutBaseUnits: String(reserved),
      availableSurplusBaseUnits: String(ledgerInvariantOk ? tracked - reserved : 0n),
      untrackedDonationsBaseUnits: null,
      pendingPlays: storage.get('pendingPlays') || '0',
      totalPlays: storage.get('totalPlays') || '0',
      totalSettled: storage.get('totalSettled') || '0',
      totalRefunded: storage.get('totalRefunded') || '0',
      invariantOk: ledgerInvariantOk,
      ledgerInvariantOk,
      liveBalanceCheckRequired: true,
    };
  },

  getPlay(playId) {
    const raw = storage.get('play:' + String(playId || ''));
    return raw ? JSON.parse(raw) : null;
  },

  getCommit(playId) {
    const raw = storage.get('commit:' + String(playId || ''));
    return raw ? JSON.parse(raw) : null;
  },

  getOwner() { return storage.get('owner') || null; },
  getResolver() { return storage.get('resolver') || null; },
  getPaused() { return storage.get('paused') === 'true'; },
  getTokenAddress() { return PLAY_TOKEN_ASE1; },
  getBlock() {
    return { blockNumber: String(chain.blockNumber), blockTimestamp: String(chain.blockTimestamp) };
  },
});