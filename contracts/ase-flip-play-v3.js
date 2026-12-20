// ASE-PLAY: $PLAY-only ASE Flip contract v3 (testnet draft).
//
// Asset and economics:
// - Wagers are pulled in $PLAY (ARC-20 transferFrom).
// - No wager fee, referral fee, treasury skim, or configured house edge exists.
// - For multiplier M hundredths, the contract samples uniformly from [0, M)
//   and wins when the sample is below 100. Gross payout = stake * M / 100.
//   This makes the expected gross payout equal the stake before indivisible-unit
//   rounding (stakes are therefore required to be multiples of 100 base units).
//
// Randomness:
// - This is SHA-256 commit/reveal, NOT a VRF proof system.
// - The house queues a hash of a 32-byte seed at least SEED_MATURITY_BLOCKS
//   before a wager can consume it. The queue is FIFO and cannot be selected
//   after seeing the player's wager.
// - The seed is revealed to settle the wager; anyone can submit the reveal.
// - If the house does not reveal before the deadline, forceSettle pays the
//   player's maximum reserved gross payout. This is a player-protective
//   non-reveal penalty and prevents an indefinitely pending wager. It is not
//   a cryptographic VRF and still requires independent review before mainnet.
//
// Safety:
// - Every wager reserves its maximum gross payout before it is accepted.
// - Owner recovery pauses new wagers and can recover only token balance above
//   reserved liabilities. Pending player liabilities cannot be swept.
// - Reveals and force settlement remain callable while paused.
// - This contract has no method to withdraw pending player allocations.

const PLAY_TOKEN = '0x2bda01c4e1d6d61652a1646734c9035fdd5d9783';
const PLAY_TOKEN_ASE1 = 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
const PLAY_UNIT = 10n ** 18n;
const MIN_HOLDING = 5000n * PLAY_UNIT;
const MIN_STAKE = 500n * PLAY_UNIT;
const MAX_STAKE = 10000n * PLAY_UNIT;
const ALLOWED_MULTIPLIERS = [150n, 200n, 250n, 300n, 450n, 500n]; // 1.5x, 2x, 2.5x, 3x, 4.5x, 5x
const MIN_MULTIPLIER = 150n;
const MAX_MULTIPLIER = 500n;
const MAX_GROSS_PAYOUT = 50000n * PLAY_UNIT;
const DAY_MS = 86_400_000n;
const PERIOD_MS = 14n * DAY_MS;
const DEFAULT_REVEAL_TIMEOUT_MS = 600_000n;
const SEED_MATURITY_BLOCKS = 10n;
const MAX_COMMIT_BATCH = 100;
const MAX_LEADERBOARD = 100;
const MAX_UINT256 = 1n << 256n;
const ZERO_ADDRESS = '0x' + '0'.repeat(40);

function _sha256hex(ascii) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
    0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = [];
  for (let i = 0; i < ascii.length; i++) {
    const c = ascii.charCodeAt(i);
    assert(c < 128, 'SHA-256 input must be ASCII');
    bytes.push(c);
  }
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  for (const word of [hi, bitLen >>> 0]) {
    bytes.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
  }
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let t = 0; t < 16; t++) {
      const j = off + t * 4;
      W[t] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}

const lc = (v) => String(v || '').toLowerCase();
const HEX_ADDR = /^0x[0-9a-f]{40}$/;
const BECH32_CHARS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
function _normAddr(value) {
  const a = lc(value);
  if (HEX_ADDR.test(a)) return a;
  assert(/^ase1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(a), 'bad address');
  const data = [];
  for (let i = 4; i < a.length; i++) data.push(BECH32_CHARS.indexOf(a.charAt(i)));
  const vals = [3, 3, 3, 0, 1, 19, 5].concat(data);
  let chk = 1;
  for (const v of vals) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ BECH32_GEN[i]) >>> 0;
  }
  assert(chk === 1, 'address checksum invalid');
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
function _big(key) { return BigInt(storage.get(key) || '0'); }
function _setBig(key, value) { storage.set(key, BigInt(value).toString()); }
function _now() { return BigInt(chain.blockTimestamp); }
function _owner() { assert(_normAddr(msg.sender) === storage.get('owner'), 'owner only'); }
function _externalWallet(value, label = 'wallet', selfAddress = storage.get('self')) {
  const address = _normAddr(value);
  assert(address !== ZERO_ADDRESS, label + ' cannot be the zero address');
  assert(address !== selfAddress, label + ' cannot be the game contract');
  return address;
}
function _house() { const caller = _normAddr(msg.sender); assert(caller === storage.get('house') || caller === storage.get('owner'), 'house only'); }
function _round(id) {
  const raw = storage.get('round:' + String(id));
  assert(raw, 'unknown play');
  return JSON.parse(raw);
}
function _saveRound(round) { storage.set('round:' + round.id, JSON.stringify(round)); }
function _pullPlay(from, amount) {
  const self = storage.get('self');
  const before = BigInt(E(PLAY_TOKEN).balanceOf(self));
  assert(E(PLAY_TOKEN).transferFrom(_normAddr(from), self, amount.toString()) === true, 'PLAY transferFrom failed; approve this game contract first');
  const received = BigInt(E(PLAY_TOKEN).balanceOf(self)) - before;
  assert(received === amount, 'PLAY transfer was not exact; fee-on-transfer tokens are unsupported');
}
function _playBalance() { return BigInt(E(PLAY_TOKEN).balanceOf(storage.get('self'))); }
function _uniform(seed, clientSeed, playId, modulo) {
  const m = BigInt(modulo);
  const limit = MAX_UINT256 - (MAX_UINT256 % m);
  for (let counter = 0; counter < 16; counter++) {
    const digest = _sha256hex(seed + '|' + clientSeed + '|' + playId + '|' + String(counter));
    const value = BigInt('0x' + digest);
    if (value < limit) return value % m;
  }
  assert(false, 'random sampling failed');
  return 0n;
}
function _periodAt(timestamp) {
  const elapsed = BigInt(timestamp) - _big('periodStart');
  assert(elapsed >= 0n, 'invalid period timestamp');
  return elapsed / PERIOD_MS;
}
function _recordVolume(round) {
  const period = round.period;
  const pKey = 'volume:' + period + ':' + round.player;
  const total = _big(pKey) + BigInt(round.stake);
  _setBig(pKey, total);
  const listKey = 'leaderboard:' + period;
  let list = JSON.parse(storage.get(listKey) || '[]').filter((item) => item.player !== round.player);
  list.push({ player: round.player, volume: total.toString() });
  list.sort((a, b) => {
    const av = BigInt(a.volume), bv = BigInt(b.volume);
    if (av === bv) return a.player < b.player ? -1 : a.player > b.player ? 1 : 0;
    return av > bv ? -1 : 1;
  });
  storage.set(listKey, JSON.stringify(list.slice(0, MAX_LEADERBOARD)));
  emit('WagerVolumeRecorded', { period, player: round.player, token: PLAY_TOKEN_ASE1, amount: round.stake, totalVolume: total.toString() });
}
function _payPlay(to, amount) {
  if (amount <= 0n) return;
  assert(E(PLAY_TOKEN).transfer(_normAddr(to), amount.toString()) === true, 'PLAY payout failed');
}
function _finish(round, status, payout, outcome) {
  const reserve = BigInt(round.maxPayout);
  const paid = BigInt(payout);
  const totalReserved = _big('reserved');
  assert(totalReserved >= reserve, 'reserved liability underflow');
  assert(paid <= reserve, 'payout exceeds this round reserve');
  assert(_big('pendingCount') > 0n, 'pending round count underflow');
  const actualBefore = _playBalance();
  assert(actualBefore >= totalReserved, 'actual PLAY balance is below pending player reserves');
  const remainingReserved = totalReserved - reserve;
  assert(actualBefore - paid >= remainingReserved, 'payout would breach other pending player reserves');
  _setBig('reserved', remainingReserved);
  _setBig('bank', actualBefore - paid);
  _setBig('pendingCount', _big('pendingCount') - 1n);
  storage.delete('open:' + round.player);
  round.status = status;
  round.payout = paid.toString();
  round.outcome = outcome;
  round.settledAt = _now().toString();
  _saveRound(round);
  _recordVolume(round);
  if (paid > 0n) _payPlay(round.player, paid);
  emit('PlaySettled', {
    id: round.id, player: round.player, status, outcome,
    multiplierHundredths: round.multiplierHundredths,
    stake: round.stake, payout: paid.toString(),
    period: round.period, seedHash: round.seedHash,
  });
  return { id: round.id, status, outcome, payout: paid.toString(), period: round.period };
}

({
  init(house) {
    assert(!storage.get('initialized'), 'already initialized');
    const owner = _normAddr(msg.sender);
    const self = _normAddr(msg.contractAddress);
    assert(owner !== ZERO_ADDRESS && self !== ZERO_ADDRESS, 'invalid owner or game contract address');
    const houseAddress = _externalWallet(house || msg.sender, 'house', self);
    storage.set('initialized', '1');
    storage.set('owner', owner);
    storage.set('house', houseAddress);
    storage.set('self', self);
    storage.set('paused', '0');
    storage.set('periodStart', _now().toString());
    storage.set('rounds', '0');
    storage.set('bank', '0');
    storage.set('reserved', '0');
    storage.set('pendingCount', '0');
    storage.set('commitHead', '0');
    storage.set('commitTail', '0');
    storage.set('revealTimeoutMs', DEFAULT_REVEAL_TIMEOUT_MS.toString());
    emit('PlayFlipV3Initialized', {
      owner: storage.get('owner'), house: storage.get('house'),
      playToken: PLAY_TOKEN_ASE1, periodStart: storage.get('periodStart'),
      feeBps: '0', houseEdgeBps: '0', randomness: 'sha256-commit-reveal-not-vrf',
    });
    return 'initialized';
  },

  // House commitments must mature before a player can consume them.
  commitSeedHashes(hashes) {
    _house();
    const list = typeof hashes === 'string' ? JSON.parse(hashes) : hashes;
    assert(Array.isArray(list) && list.length >= 1 && list.length <= MAX_COMMIT_BATCH, 'commit 1..100 hashes');
    let tail = _big('commitTail');
    for (const item of list) {
      const hash = lc(item);
      assert(/^[0-9a-f]{64}$/.test(hash), 'seed hash must be 64 lowercase hex characters');
      assert(!storage.get('used:' + hash), 'seed hash already used');
      storage.set('used:' + hash, '1');
      storage.set('commit:' + tail, hash);
      storage.set('commitBlock:' + tail, chain.blockNumber.toString());
      tail += 1n;
    }
    _setBig('commitTail', tail);
    emit('SeedHashesCommitted', { count: list.length, tail: tail.toString(), block: chain.blockNumber.toString() });
    return { committed: list.length, tail: tail.toString() };
  },

  // Owner-only bankroll deposit. PLAY allowance must be granted once beforehand.
  fundBankroll(amount) {
    _owner();
    const value = BigInt(amount);
    assert(value > 0n, 'fund amount must be positive');
    _pullPlay(msg.sender, value);
    const actual = _playBalance();
    _setBig('bank', actual);
    emit('BankrollFunded', { from: _normAddr(msg.sender), amount: value.toString(), bank: actual.toString() });
    return actual.toString();
  },

  setHouse(nextHouse) {
    _owner();
    const next = _externalWallet(nextHouse, 'house');
    storage.set('house', next);
    emit('HouseChanged', { house: next });
    return next;
  },

  // Permissionless accounting sync. It cannot withdraw funds or reduce reserves.
  // It only mirrors the real token balance after confirming every pending
  // player liability is still fully backed.
  syncBankroll() {
    const actual = _playBalance();
    const reserve = _big('reserved');
    assert(actual >= reserve, 'PLAY balance is below outstanding player reserves');
    _setBig('bank', actual);
    emit('BankrollSynced', { actualBalance: actual.toString(), reserved: reserve.toString() });
    return actual.toString();
  },

  setPaused(paused) {
    _owner();
    assert(paused === true || paused === false, 'paused must be boolean');
    storage.set('paused', paused ? '1' : '0');
    emit('PauseChanged', { paused });
    return paused;
  },

  setRevealTimeout(milliseconds) {
    _owner();
    const value = BigInt(milliseconds);
    assert(value >= 60_000n && value <= DAY_MS, 'reveal timeout must be 1 minute to 1 day');
    storage.set('revealTimeoutMs', value.toString());
    emit('RevealTimeoutChanged', { milliseconds: value.toString() });
    return value.toString();
  },

  // One player signature after their one-time PLAY approval.
  betToken(playId, playerSeed, multiplierHundredths, amount) {
    assert(storage.get('initialized') === '1', 'not initialized');
    assert(storage.get('paused') !== '1', 'new PLAY wagers are paused');
    assert(BigInt(msg.value || 0n) === 0n, 'this method accepts PLAY only; do not attach ASE');
    const p = _normAddr(msg.sender);
    assert(BigInt(E(PLAY_TOKEN).balanceOf(p)) >= MIN_HOLDING, 'wallet must hold at least 5,000 PLAY before wagering');
    const id = String(playId || '');
    const seed = lc(playerSeed);
    assert(/^[0-9a-f]{32,64}$/.test(id), 'playId must be 32..64 lowercase hex');
    assert(/^[0-9a-f]{16,128}$/.test(seed), 'playerSeed must be 16..128 lowercase hex');
    assert(!storage.get('round:' + id), 'playId already used');
    const existing = storage.get('open:' + p);
    if (existing) {
      const openRound = _round(existing);
      assert(openRound.status !== 'pending', 'settle your existing PLAY round first');
      storage.delete('open:' + p);
    }
    const mult = BigInt(multiplierHundredths);
    const stake = BigInt(amount);
    assert(mult >= MIN_MULTIPLIER && mult <= MAX_MULTIPLIER && ALLOWED_MULTIPLIERS.includes(mult), 'multiplier must be one of 1.5x, 2x, 2.5x, 3x, 4.5x or 5x');
    assert(stake >= MIN_STAKE && stake <= MAX_STAKE, 'PLAY stake must be between 500 and 10,000 PLAY');
    assert(stake % 100n === 0n, 'stake must be divisible by 100 base units for exact payout accounting');
    const maxPayout = (stake * mult) / 100n;
    assert(maxPayout > 0n && maxPayout <= MAX_GROSS_PAYOUT, 'maximum payout exceeds the contract cap');
    const head = _big('commitHead');
    assert(head < _big('commitTail'), 'house randomness queue is empty; try again shortly');
    const committedAt = BigInt(storage.get('commitBlock:' + head) || '0');
    assert(BigInt(chain.blockNumber) >= committedAt + SEED_MATURITY_BLOCKS, 'seed commitment is not mature yet');
    const seedHash = storage.get('commit:' + head);
    assert(seedHash, 'missing seed commitment');

    const currentReserved = _big('reserved');
    const nextReserved = currentReserved + maxPayout;
    const actualBefore = _playBalance();
    assert(actualBefore >= currentReserved, 'actual PLAY balance is below existing player reserves');
    assert(actualBefore + stake >= nextReserved, 'PLAY bankroll cannot cover this maximum payout');
    _pullPlay(p, stake);
    const nextBank = _playBalance();
    assert(nextBank >= nextReserved, 'actual PLAY balance cannot cover this maximum payout');

    const idNum = _big('rounds') + 1n;
    const createdAt = _now();
    const period = _periodAt(createdAt).toString();
    const round = {
      id, number: idNum.toString(), player: p, playerSeed: seed,
      stake: stake.toString(), multiplierHundredths: mult.toString(),
      maxPayout: maxPayout.toString(), seedHash, commitIndex: head.toString(),
      createdAt: createdAt.toString(), revealDeadline: (createdAt + _big('revealTimeoutMs')).toString(),
      period, status: 'pending', payout: '0', outcome: '',
    };
    _setBig('rounds', idNum);
    _setBig('commitHead', head + 1n);
    storage.delete('commit:' + head.toString());
    storage.delete('commitBlock:' + head.toString());
    _setBig('bank', nextBank);
    _setBig('reserved', nextReserved);
    _setBig('pendingCount', _big('pendingCount') + 1n);
    storage.set('open:' + p, id);
    _saveRound(round);
    emit('PlayOpened', {
      id, number: round.number, player: p, token: PLAY_TOKEN_ASE1,
      stake: round.stake, multiplierHundredths: round.multiplierHundredths,
      maxPayout: round.maxPayout, seedHash, commitIndex: round.commitIndex,
      revealDeadline: round.revealDeadline, period,
    });
    return { id, status: 'pending', revealDeadline: round.revealDeadline, period };
  },

  // Anyone may reveal the committed seed; no player settlement signature is needed.
  settle(playId, seed) {
    const round = _round(playId);
    assert(round.status === 'pending', 'play is not pending');
    assert(_now() < BigInt(round.revealDeadline), 'reveal deadline passed; use forceSettle');
    const secret = lc(seed);
    assert(/^[0-9a-f]{64}$/.test(secret), 'seed must be 32 bytes of lowercase hex');
    assert(_sha256hex(secret) === round.seedHash, 'seed does not match the pre-commitment');
    const roll = _uniform(secret, round.playerSeed, round.id, BigInt(round.multiplierHundredths));
    const won = roll < 100n;
    const payout = won ? BigInt(round.maxPayout) : 0n;
    round.roll = roll.toString();
    round.seed = secret;
    return _finish(round, won ? 'won' : 'lost', payout, won ? 'win' : 'loss');
  },

  // Player-protective liveness path: if the house does not reveal in time,
  // the full reserved maximum gross payout is sent to the player.
  forceSettle(playId) {
    const round = _round(playId);
    assert(round.status === 'pending', 'play is not pending');
    assert(_now() >= BigInt(round.revealDeadline), 'reveal deadline has not passed');
    return _finish(round, 'forced', BigInt(round.maxPayout), 'house-non-reveal');
  },

  // Pause + recover all PLAY not reserved for pending players, plus an explicit
  // native ASE amount (the UI reads the contract's ASE balance before calling).
  // Reserved player liabilities remain in the contract and cannot be swept.
  emergencyRecover(to, aseAmount) {
    _owner();
    const destination = _externalWallet(to || msg.sender, 'recovery destination');
    const nativeAmount = BigInt(aseAmount || '0');
    assert(nativeAmount >= 0n, 'invalid ASE amount');
    const actualPlay = _playBalance();
    const reserve = _big('reserved');
    // The actual ARC-20 balance is authoritative for recovery. This also
    // catches PLAY sent directly to the game without a bankroll deposit call.
    // Never transfer the amount reserved for outstanding player payouts.
    const recoverPlay = actualPlay > reserve ? actualPlay - reserve : 0n;
    storage.set('paused', '1');
    if (actualPlay >= reserve) _setBig('bank', reserve);
    if (recoverPlay > 0n) {
      assert(E(PLAY_TOKEN).transfer(destination, recoverPlay.toString()) === true, 'PLAY emergency recovery failed');
    }
    if (nativeAmount > 0n) transfer(destination, nativeAmount.toString());
    _setBig('bank', _playBalance());
    emit('EmergencyRecovered', {
      to: destination, playAmount: recoverPlay.toString(), aseAmount: nativeAmount.toString(),
      reservedPlayerLiabilities: reserve.toString(), paused: true,
    });
    return { paused: true, playRecovered: recoverPlay.toString(), aseRecovered: nativeAmount.toString(), reserved: reserve.toString() };
  },

  // Only genuinely stray non-PLAY ARC-20 tokens can be rescued here.
  rescueForeignToken(token, to, amount) {
    _owner();
    const tokenAddress = _normAddr(token);
    assert(tokenAddress !== PLAY_TOKEN, 'use emergencyRecover for PLAY');
    const value = BigInt(amount);
    assert(value > 0n, 'amount must be positive');
    const destination = _externalWallet(to || msg.sender, 'rescue destination');
    assert(E(tokenAddress).transfer(destination, value.toString()) === true, 'foreign-token rescue failed');
    emit('ForeignTokenRescued', { token: tokenAddress, to: destination, amount: value.toString() });
    return value.toString();
  },

  // ── read methods ──
  getPlayToken() { return PLAY_TOKEN_ASE1; },
  getOwner() { return storage.get('owner') || ''; },
  getHouse() { return storage.get('house') || ''; },
  getPaused() { return storage.get('paused') === '1'; },
  getCurrentPeriod() { return _periodAt(_now()).toString(); },
  getCommitQueue() {
    const head = _big('commitHead');
    const tail = _big('commitTail');
    const nextMatureAt = head < tail
      ? BigInt(storage.get('commitBlock:' + head.toString()) || '0') + SEED_MATURITY_BLOCKS
      : 0n;
    return { head: head.toString(), tail: tail.toString(), queued: (tail - head).toString(), currentBlock: BigInt(chain.blockNumber).toString(), nextMatureAtBlock: nextMatureAt.toString() };
  },
  getPeriodInfo(period) {
    const index = BigInt(period);
    const start = _big('periodStart') + index * PERIOD_MS;
    return { period: index.toString(), start: start.toString(), end: (start + PERIOD_MS).toString() };
  },
  getPeriodVolume(period, player) {
    return _big('volume:' + String(BigInt(period)) + ':' + _normAddr(player)).toString();
  },
  leaderboard(period, offset, limit) {
    const p = period === undefined || period === null || period === '' ? _periodAt(_now()) : BigInt(period);
    const rows = JSON.parse(storage.get('leaderboard:' + p.toString()) || '[]');
    const start = Math.max(0, Number(offset || 0));
    const count = Math.min(50, Math.max(1, Number(limit || 10)));
    return JSON.stringify({ period: p.toString(), total: rows.length, rows: rows.slice(start, start + count) });
  },
  getPlay(playId) {
    const raw = storage.get('round:' + String(playId));
    return raw || null;
  },
  getAccounting() {
    const actual = _playBalance();
    const bank = _big('bank');
    const reserved = _big('reserved');
    return JSON.stringify({
      token: PLAY_TOKEN_ASE1, actualBalance: actual.toString(), bank: actual.toString(),
      trackedBank: bank.toString(), reserved: reserved.toString(),
      freeBankroll: (actual >= reserved ? actual - reserved : 0n).toString(),
      recoverableNow: (actual >= reserved ? actual - reserved : 0n).toString(),
      pendingCount: _big('pendingCount').toString(), rounds: _big('rounds').toString(),
      feeBps: '0', houseEdgeBps: '0', paused: storage.get('paused') === '1',
      accountingInvariantOk: actual >= reserved,
    });
  },
  getConfig() {
    return JSON.stringify({
      token: PLAY_TOKEN_ASE1, minimumHolding: MIN_HOLDING.toString(),
      minStake: MIN_STAKE.toString(), maxStake: MAX_STAKE.toString(),
      allowedMultipliersHundredths: ALLOWED_MULTIPLIERS.map((value) => value.toString()),
      minMultiplierHundredths: MIN_MULTIPLIER.toString(), maxMultiplierHundredths: MAX_MULTIPLIER.toString(),
      maxGrossPayout: MAX_GROSS_PAYOUT.toString(), revealTimeoutMs: storage.get('revealTimeoutMs'),
      seedMaturityBlocks: SEED_MATURITY_BLOCKS.toString(), periodStart: storage.get('periodStart'),
      periodMs: PERIOD_MS.toString(), feeBps: '0', houseEdgeBps: '0', randomness: 'sha256-commit-reveal-not-vrf',
    });
  },
  sha256(value) { return _sha256hex(String(value)); },
});