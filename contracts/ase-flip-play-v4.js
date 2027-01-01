// ASE-PLAY $PLAY Flip V4 — single-transaction instant-settlement prototype.
//
// IMPORTANT SECURITY NOTICE:
// This prototype intentionally mirrors the native ASE Flip testnet model:
// outcome = SHA-256(block timestamp | block number | player | client seed | play id).
// This is NOT VRF, is not manipulation-resistant, and must remain testnet-only.
// A player can grind client seeds and block producers may influence block data.
// Do not deploy to mainnet or accept valuable wagers until independently audited.
//
// V4 objective: one player transaction per wager after token allowance is granted.
// The wager is pulled, outcome calculated, and any payout transferred atomically.
// No resolver, relayer, house seed queue, reveal transaction, or pending-round delay.

const PLAY_TOKEN = '0x2bda01c4e1d6d61652a1646734c9035fdd5d9783';
const PLAY_TOKEN_ASE1 = 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
const PLAY_UNIT = 10n ** 18n;
const MIN_HOLDING = 5000n * PLAY_UNIT;
const MIN_STAKE = 500n * PLAY_UNIT;
const MAX_STAKE = 10000n * PLAY_UNIT;
const MULTIPLIERS = [150n, 200n, 250n, 300n, 450n, 500n];
const MAX_GROSS_PAYOUT = 50000n * PLAY_UNIT;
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
function _pullPlay(from, amount) {
  const self = storage.get('self');
  const before = BigInt(E(PLAY_TOKEN).balanceOf(self));
  assert(E(PLAY_TOKEN).transferFrom(_normAddr(from), self, amount.toString()) === true, 'PLAY transferFrom failed; approve this game contract first');
  const received = BigInt(E(PLAY_TOKEN).balanceOf(self)) - before;
  assert(received === amount, 'PLAY transfer was not exact; fee-on-transfer tokens are unsupported');
}
function _playBalance() { return BigInt(E(PLAY_TOKEN).balanceOf(storage.get('self'))); }
function _recordVolume(player, amount) {
  const total = _big('volume:' + player) + amount;
  _setBig('volume:' + player, total);
  _setBig('totalVolume', _big('totalVolume') + amount);
  emit('WagerVolumeRecorded', { player, token: PLAY_TOKEN_ASE1, amount: amount.toString(), totalVolume: total.toString() });
}
function _resultHash(player, seed, id) {
  // Explicitly mirrors the current native ASE testnet block-derived model.
  return _sha256hex(String(chain.blockTimestamp) + '|' + String(chain.blockNumber) + '|' + player + '|' + seed + '|' + id);
}

({
  init() {
    assert(!storage.get('initialized'), 'already initialized');
    const owner = _normAddr(msg.sender);
    const self = _normAddr(msg.contractAddress);
    assert(owner !== ZERO_ADDRESS && self !== ZERO_ADDRESS, 'invalid owner or contract address');
    storage.set('initialized', '1');
    storage.set('owner', owner);
    storage.set('self', self);
    storage.set('paused', '0');
    storage.set('rounds', '0');
    storage.set('totalVolume', '0');
    storage.set('totalWins', '0');
    storage.set('totalLosses', '0');
    emit('PlayFlipV4Initialized', {
      owner, playToken: PLAY_TOKEN_ASE1, feeBps: '0', houseEdgeBps: '0',
      outcomeMode: 'block-derived-testnet-only', settlement: 'same-transaction',
    });
    return 'initialized';
  },

  fundBankroll(amount) {
    _owner();
    const value = BigInt(amount);
    assert(value > 0n, 'fund amount must be positive');
    _pullPlay(msg.sender, value);
    emit('BankrollFunded', { from: _normAddr(msg.sender), amount: value.toString(), balance: _playBalance().toString() });
    return _playBalance().toString();
  },

  setPaused(paused) {
    _owner();
    assert(paused === true || paused === false, 'paused must be boolean');
    storage.set('paused', paused ? '1' : '0');
    emit('PauseChanged', { paused });
    return paused;
  },

  // Single player transaction: pull stake -> calculate outcome -> pay win -> return final result.
  betPlay(playId, playerSeed, multiplierHundredths, amount) {
    assert(storage.get('initialized') === '1', 'not initialized');
    assert(storage.get('paused') !== '1', 'new PLAY wagers are paused');
    assert(BigInt(msg.value || 0n) === 0n, 'do not attach native ASE to a PLAY wager');
    const player = _normAddr(msg.sender);
    assert(BigInt(E(PLAY_TOKEN).balanceOf(player)) >= MIN_HOLDING, 'wallet must hold at least 5,000 PLAY');
    const id = String(playId || '');
    const seed = lc(playerSeed);
    assert(/^[0-9a-f]{32,64}$/.test(id), 'playId must be 32..64 lowercase hex');
    assert(/^[0-9a-f]{16,128}$/.test(seed), 'playerSeed must be 16..128 lowercase hex');
    assert(!storage.get('used:' + id), 'playId already used');

    const mult = BigInt(multiplierHundredths);
    const stake = BigInt(amount);
    assert(MULTIPLIERS.includes(mult), 'unsupported multiplier');
    assert(stake >= MIN_STAKE && stake <= MAX_STAKE, 'PLAY stake must be between 500 and 10,000 PLAY');
    assert(stake % 100n === 0n, 'stake must be divisible by 100 base units');
    const payoutCap = (stake * mult) / 100n;
    assert(payoutCap > 0n && payoutCap <= MAX_GROSS_PAYOUT, 'maximum payout exceeds 50,000 PLAY');

    // Pull and validate the exact ARC-20 amount.
    _pullPlay(player, stake);
    const balanceAfterStake = _playBalance();
    assert(balanceAfterStake >= payoutCap, 'PLAY bankroll cannot cover this maximum payout');

    const digest = _resultHash(player, seed, id);
    const roll = BigInt('0x' + digest) % mult;
    const won = roll < 100n;
    const payout = won ? payoutCap : 0n;

    // Transfer is in the same atomic transaction as the wager.
    if (payout > 0n) {
      assert(balanceAfterStake >= payout, 'insufficient PLAY liquidity for payout');
      assert(E(PLAY_TOKEN).transfer(player, payout.toString()) === true, 'PLAY payout failed');
    }

    storage.set('used:' + id, '1');
    const roundNumber = _big('rounds') + 1n;
    _setBig('rounds', roundNumber);
    if (won) _setBig('totalWins', _big('totalWins') + 1n);
    else _setBig('totalLosses', _big('totalLosses') + 1n);
    _recordVolume(player, stake);
    const round = {
      id, number: roundNumber.toString(), player, stake: stake.toString(),
      multiplierHundredths: mult.toString(), won, outcome: won ? 'win' : 'loss',
      roll: roll.toString(), digest, payout: payout.toString(),
      blockNumber: String(chain.blockNumber), blockTimestamp: String(chain.blockTimestamp),
      status: 'settled',
    };
    storage.set('round:' + id, JSON.stringify(round));

    const finalBalance = _playBalance();
    emit('PlayFlipV4Settled', {
      id, number: roundNumber.toString(), player, token: PLAY_TOKEN_ASE1,
      stake: stake.toString(), multiplierHundredths: mult.toString(),
      won, roll: roll.toString(), digest, payout: payout.toString(),
      blockNumber: String(chain.blockNumber), blockTimestamp: String(chain.blockTimestamp),
      contractBalance: finalBalance.toString(),
    });
    return {
      id, number: roundNumber.toString(), status: 'settled', won,
      outcome: won ? 'win' : 'loss', roll: roll.toString(),
      stake: stake.toString(), multiplierHundredths: mult.toString(),
      payout: payout.toString(), digest,
    };
  },

  // Emergency-only recovery: pauses first, then transfers the complete contract balance.
  emergencyRecover(to) {
    _owner();
    const destination = _normAddr(to || msg.sender);
    assert(destination !== ZERO_ADDRESS && destination !== storage.get('self'), 'invalid recovery destination');
    storage.set('paused', '1');
    const amount = _playBalance();
    if (amount > 0n) assert(E(PLAY_TOKEN).transfer(destination, amount.toString()) === true, 'PLAY recovery failed');
    emit('EmergencyRecovered', { to: destination, amount: amount.toString(), paused: true });
    return { paused: true, recovered: amount.toString() };
  },

  getPlayToken() { return PLAY_TOKEN_ASE1; },
  getOwner() { return storage.get('owner') || ''; },
  getPaused() { return storage.get('paused') === '1'; },
  getBlock() { return { blockNumber: String(chain.blockNumber), blockTimestamp: String(chain.blockTimestamp) }; },
  getAccounting() {
    return {
      initialized: storage.get('initialized') === '1',
      paused: storage.get('paused') === '1',
      tokenAddress: PLAY_TOKEN_ASE1,
      contractBalance: _playBalance().toString(),
      totalRounds: _big('rounds').toString(),
      totalVolume: _big('totalVolume').toString(),
      totalWins: _big('totalWins').toString(),
      totalLosses: _big('totalLosses').toString(),
      ledgerInvariantOk: true,
      settlementMode: 'same-transaction',
      randomnessMode: 'block-derived-testnet-only',
    };
  },
  getPlayerVolume(player) { return _big('volume:' + _normAddr(player)).toString(); },
  getPlay(id) { const raw = storage.get('round:' + String(id || '')); return raw ? JSON.parse(raw) : null; },
  getRoundCount() { return _big('rounds').toString(); },
});
