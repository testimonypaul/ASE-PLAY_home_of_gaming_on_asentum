// ASE FLIP V2 - on-chain coinflip for Asentum testnet. No dedicated game server.
//
// IMPORTANT SECURITY NOTE:
// The permissionless settleAuto() path uses block timestamp/number entropy. A
// technical player can grind play IDs/seeds and may predict or influence likely
// outcomes. This is TESTNET-GRADE randomness, not provably fair. Do not use for
// real-value play without a secure, verifiable randomness source.
//
// Fee policy:
//   - feeBps is a percentage of the original stake.
//   - Every completed play pays this fee, whether it wins or loses.
//   - A refunded/unresolved play pays no fee.
//   - On a win, the fee is deducted from the gross payout.
//   - On a loss, the fee is accounted from the stake retained by the house.
//
// Custom defaults: stake 2.5-200 ASE; multiplier 1.05x-50x; fee 1% of stake;
// house edge 2%; max gross payout 1,000 ASE. The contract still checks that
// available collateral can cover the maximum payout liability for each play.
//
// Refund note:
// A pending play can be refunded after refundAvailableAtBlock, even if the
// auto-settle window has opened. This avoids permanently locking funds when no
// caller settles, but with block-based randomness it also creates a selective
// refund option for an unresolved play. That is another reason this contract is
// for testnet only until a secure, verifiable randomness design is added.

// ── fixed safety limits ──────────────────────────────────────────────────
const MAX_GROSS_PAYOUT_WEI = 1000n * 10n ** 18n;

// ── helpers ──────────────────────────────────────────────────────────────
// sha256 (pure JS, SES-safe). Input: string -> 64-char lowercase hex.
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
  for (let i = 3; i >= 0; i--) bytes.push(0); // high 32 bits of length (inputs stay < 2^32 bits)
  for (let i = 3; i >= 0; i--) bytes.push((bitLen >>> (8 * i)) & 0xff); // low 32 bits, big-endian
  const w = new Array(64);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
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

// ase1 (bech32) or 0x -> canonical lowercase 0x hex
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
    while (bits >= 8) { bits -= 8; hex += ((acc >> bits) & 255).toString(16).padStart(2, '0'); acc &= (1 << bits) - 1; }
  }
  return '0x' + hex;
}

function _bi(v, field) {
  try { return BigInt(String(v)); } catch { throw new Error('invalid integer for ' + field); }
}

function _hexOk(s, min, max) {
  return typeof s === 'string' && new RegExp('^[a-f0-9]{' + min + ',' + max + '}$').test(s);
}

function _requireOwner() {
  const o = storage.get('owner');
  if (_normAddr(msg.sender) !== o) throw new Error('owner only');
  return o;
}
function _requireResolver() {
  const r = storage.get('resolver');
  const s = _normAddr(msg.sender);
  if (s !== r && s !== storage.get('owner')) throw new Error('resolver only');
  return s;
}
function _getFlip(id) {
  const raw = storage.get('flip:' + String(id));
  if (!raw) throw new Error('unknown flip');
  return JSON.parse(raw);
}
function _saveFlip(f) {
  storage.set('flip:' + String(f.id), JSON.stringify(f));
}
function _custom() {
  return {
    minStake: _bi(storage.get('customMinStakeWei'), 'customMinStake'),
    maxStake: _bi(storage.get('customMaxStakeWei'), 'customMaxStake'),
    minMult: _bi(storage.get('customMinMult'), 'customMinMult'),
    maxMult: _bi(storage.get('customMaxMult'), 'customMaxMult'),
    edge: _bi(storage.get('customEdgeBps'), 'customEdge'),
    fee: _bi(storage.get('customFeeBps'), 'customFee'),
  };
}

// Shared by playFlip (preset flips) and playCustom (player-chosen terms).
function _openPlay(f, id, seed, stake, mult, chance, fee) {
  const key = 'play:' + f.id + ':' + id;
  if (storage.has(key)) throw new Error('playId already used on this flip');
  const maxPayout = (stake * mult) / 100n;
  if (maxPayout <= 0n) throw new Error('payout rounds to zero');
  if (maxPayout > _bi(storage.get('maxGrossPayoutWei'), 'maxGross')) throw new Error('payout exceeds the max gross payout');

  const tracked = _bi(storage.get('trackedFundsWei'), 'tracked') + stake;
  const reserved = _bi(storage.get('reservedPayoutWei'), 'reserved') + maxPayout;
  const fees = _bi(storage.get('feesWei'), 'fees');
  if (tracked < reserved + fees) throw new Error('house bankroll cannot cover this payout');

  const player = _normAddr(msg.sender);
  const created = _bi(chain.blockNumber, 'blockNumber');
  const refundAt = created + _bi(storage.get('refundDelayBlocks'), 'refundDelay');
  const autoDelay = _bi(storage.get('autoSettleBlocks') || '0', 'autoSettle');
  const autoAt = autoDelay > 0n ? created + autoDelay : 0n;
  const play = {
    flipId: f.id, playId: id, player, playerSeed: seed,
    stakeWei: String(stake), multiplierHundredths: String(mult),
    winChanceBps: String(chance), feeBps: String(fee),
    seedHash: f.seedHash,
    maxPayoutWei: String(maxPayout), status: 'pending', won: null,
    payoutWei: '0', feeWei: '0', createdBlock: String(created),
    refundAvailableAtBlock: String(refundAt),
    autoSettleAtBlock: String(autoAt), settlementBlock: null, settledBy: null,
  };
  f.pendingCount += 1; f.plays += 1;
  _saveFlip(f);
  storage.set('trackedFundsWei', String(tracked));
  storage.set('reservedPayoutWei', String(reserved));
  storage.set(key, JSON.stringify(play));
  storage.set('totalPlays', String(_bi(storage.get('totalPlays'), 'tp') + 1n));
  emit('FlipPlayed', { flipId: f.id, playId: id, player, stakeWei: String(stake), multiplierHundredths: String(mult), winChanceBps: String(chance), feeBps: String(fee), maxPayoutWei: String(maxPayout), refundAvailableAtBlock: String(refundAt), autoSettleAtBlock: String(autoAt) });
  return { flipId: f.id, playId: id, status: 'pending', refundAvailableAtBlock: String(refundAt), autoSettleAtBlock: String(autoAt) };
}

({
  // ── setup ────────────────────────────────────────────────────────────────
  init(resolver) {
    if (storage.get('initialized') === 'true') throw new Error('already initialized');
    const owner = _normAddr(msg.sender);
    storage.set('initialized', 'true');
    storage.set('owner', owner);
    storage.set('resolver', resolver ? _normAddr(resolver) : owner);
    storage.set('paused', 'false');
    storage.set('trackedFundsWei', '0');
    storage.set('reservedPayoutWei', '0');
    storage.set('feesWei', '0');
    storage.set('flipSeq', '1'); // flip #1 is built-in Custom; owner presets start at #2
    storage.set('customFlipId', '1');
    storage.set('customMinStakeWei', '2500000000000000000');      // 2.5 ASE
    storage.set('customMaxStakeWei', '200000000000000000000');    // 200 ASE
    storage.set('customMinMult', '105');                          // 1.05x
    storage.set('customMaxMult', '5000');                         // 50.00x
    storage.set('customEdgeBps', '200');                          // 2% house edge before per-play fee
    storage.set('customFeeBps', '100');                           // 1% of stake on every completed play
    _saveFlip({
      id: '1', name: 'Custom', custom: true, stakeWei: '0', multiplierHundredths: '0', winChanceBps: '0',
      feeBps: '100', seedHash: '0'.repeat(64), active: true, pendingCount: 0, plays: 0, createdBlock: String(chain.blockNumber),
    });
    storage.set('refundDelayBlocks', '60');
    storage.set('autoSettleBlocks', '3');
    storage.set('maxGrossPayoutWei', String(MAX_GROSS_PAYOUT_WEI)); // 1,000 ASE
    storage.set('totalPlays', '0');
    storage.set('totalSettled', '0');
    emit('AseFlipInitialized', { owner, resolver: storage.get('resolver'), policy: 'auto-settle-testnet-v3-stake-fee' });
    return 'initialized';
  },

  // ── owner: bankroll ──────────────────────────────────────────────────────
  fundBankroll() {
    if (storage.get('initialized') !== 'true') throw new Error('not initialized');
    _requireOwner();
    const amount = _bi(msg.value || 0n, 'value');
    if (amount <= 0n) throw new Error('attach a positive ASE amount');
    const next = _bi(storage.get('trackedFundsWei'), 'tracked') + amount;
    storage.set('trackedFundsWei', String(next));
    emit('BankrollFunded', { amountWei: String(amount), trackedFundsWei: String(next) });
    return String(next);
  },

  withdrawSurplus(to, amountWei) {
    _requireOwner();
    const amount = _bi(amountWei, 'amountWei');
    if (amount <= 0n) throw new Error('withdrawal must be positive');
    const tracked = _bi(storage.get('trackedFundsWei'), 'tracked');
    const reserved = _bi(storage.get('reservedPayoutWei'), 'reserved');
    const fees = _bi(storage.get('feesWei'), 'fees');
    const available = tracked - reserved - fees;
    if (available < amount) throw new Error('would consume reserved funds or fees');
    storage.set('trackedFundsWei', String(tracked - amount));
    transfer(_normAddr(to), amount);
    emit('SurplusWithdrawn', { to: _normAddr(to), amountWei: String(amount) });
    return String(tracked - amount);
  },

  claimFees(to, amountWei) {
    _requireOwner();
    const amount = _bi(amountWei, 'amountWei');
    const fees = _bi(storage.get('feesWei'), 'fees');
    if (amount <= 0n || amount > fees) throw new Error('exceeds accrued fees');
    const tracked = _bi(storage.get('trackedFundsWei'), 'tracked');
    if (tracked < amount) throw new Error('tracked funds are insufficient for fee claim');
    storage.set('feesWei', String(fees - amount));
    storage.set('trackedFundsWei', String(tracked - amount));
    transfer(_normAddr(to), amount);
    emit('FeesClaimed', { to: _normAddr(to), amountWei: String(amount) });
    return String(fees - amount);
  },

  // ── owner: flip management ───────────────────────────────────────────────
  createFlip(name, stakeWei, multiplierHundredths, winChanceBps, feeBps, seedHash) {
    _requireOwner();
    const nm = String(name || '').trim();
    if (!nm || nm.length > 64) throw new Error('bad name');
    const stake = _bi(stakeWei, 'stakeWei');
    const mult = _bi(multiplierHundredths, 'multiplierHundredths');
    const chance = _bi(winChanceBps, 'winChanceBps');
    const fee = _bi(feeBps, 'feeBps');
    if (stake <= 0n) throw new Error('stake must be positive');
    if (mult < 100n || mult > 10000n) throw new Error('multiplier must be 1.00x-100.00x');
    if (chance <= 0n || chance >= 10000n) throw new Error('winChanceBps must be 1-9999');
    if (fee < 0n || fee > 2000n) throw new Error('feeBps must be 0-2000');
    if (!_hexOk(seedHash, 64, 64)) throw new Error('seedHash must be 64 hex chars');
    const maxPayout = (stake * mult) / 100n;
    if (maxPayout > _bi(storage.get('maxGrossPayoutWei'), 'maxGross')) throw new Error('stake*multiplier exceeds max gross payout');
    const seq = _bi(storage.get('flipSeq'), 'flipSeq') + 1n;
    const id = String(seq);
    const flip = {
      id, name: nm, stakeWei: String(stake), multiplierHundredths: String(mult),
      winChanceBps: String(chance), feeBps: String(fee), seedHash: String(seedHash).toLowerCase(),
      active: true, pendingCount: 0, plays: 0, createdBlock: String(chain.blockNumber),
    };
    storage.set('flipSeq', String(seq));
    storage.set('flipIndex:' + id, '1');
    _saveFlip(flip);
    emit('FlipCreated', flip);
    return id;
  },

  updateFlip(flipId, stakeWei, multiplierHundredths, winChanceBps, feeBps) {
    _requireOwner();
    const f = _getFlip(flipId);
    if (f.custom) throw new Error('use setCustomConfig for the custom flip');
    const stake = _bi(stakeWei, 'stakeWei');
    const mult = _bi(multiplierHundredths, 'multiplierHundredths');
    const chance = _bi(winChanceBps, 'winChanceBps');
    const fee = _bi(feeBps, 'feeBps');
    if (stake <= 0n) throw new Error('stake must be positive');
    if (mult < 100n || mult > 10000n) throw new Error('multiplier must be 1.00x-100.00x');
    if (chance <= 0n || chance >= 10000n) throw new Error('winChanceBps must be 1-9999');
    if (fee < 0n || fee > 2000n) throw new Error('feeBps must be 0-2000');
    const maxPayout = (stake * mult) / 100n;
    if (maxPayout > _bi(storage.get('maxGrossPayoutWei'), 'maxGross')) throw new Error('stake*multiplier exceeds max gross payout');
    f.stakeWei = String(stake); f.multiplierHundredths = String(mult);
    f.winChanceBps = String(chance); f.feeBps = String(fee);
    _saveFlip(f);
    emit('FlipUpdated', { id: f.id, stakeWei: f.stakeWei, multiplierHundredths: f.multiplierHundredths, winChanceBps: f.winChanceBps, feeBps: f.feeBps });
    return f;
  },

  setFlipActive(flipId, activeInput) {
    _requireOwner();
    const f = _getFlip(flipId);
    const a = activeInput === true || activeInput === 'true';
    if (!(activeInput === true || activeInput === 'true' || activeInput === false || activeInput === 'false')) throw new Error('active must be true or false');
    f.active = a;
    _saveFlip(f);
    emit('FlipActiveChanged', { id: f.id, active: a });
    return a;
  },

  rotateSeed(flipId, newSeedHash) {
    _requireOwner();
    const f = _getFlip(flipId);
    if (f.custom) throw new Error('the custom flip has no seed');
    if (!_hexOk(newSeedHash, 64, 64)) throw new Error('seedHash must be 64 hex chars');
    f.seedHash = String(newSeedHash).toLowerCase();
    _saveFlip(f);
    emit('SeedRotated', { id: f.id });
    return f.seedHash;
  },

  removeFlip(flipId) {
    _requireOwner();
    const f = _getFlip(flipId);
    if (f.custom) throw new Error('the custom flip cannot be removed');
    if (f.pendingCount !== 0) throw new Error('flip has pending plays');
    storage.delete('flip:' + String(f.id));
    emit('FlipRemoved', { id: f.id, name: f.name });
    return f.id;
  },

  // ── owner: housekeeping ──────────────────────────────────────────────────
  setPaused(pausedInput) {
    _requireOwner();
    let p;
    if (pausedInput === true || pausedInput === 'true') p = true;
    else if (pausedInput === false || pausedInput === 'false') p = false;
    else throw new Error('paused must be true or false');
    storage.set('paused', p ? 'true' : 'false');
    emit('PauseChanged', { paused: p });
    return p;
  },

  setResolver(nextResolver) {
    _requireOwner();
    const r = _normAddr(nextResolver);
    storage.set('resolver', r);
    emit('ResolverChanged', { resolver: r });
    return r;
  },

  setRefundDelay(blocks) {
    _requireOwner();
    const b = _bi(blocks, 'blocks');
    if (b < 10n || b > 100000n) throw new Error('refund delay must be 10-100000 blocks');
    const auto = _bi(storage.get('autoSettleBlocks') || '0', 'autoSettle');
    if (auto > 0n && b <= auto) throw new Error('refundDelay must stay above autoSettle');
    storage.set('refundDelayBlocks', String(b));
    emit('RefundDelayChanged', { blocks: String(b) });
    return String(b);
  },

  setMaxGrossPayout(amountWei) {
    _requireOwner();
    const a = _bi(amountWei, 'amountWei');
    if (a <= 0n || a > MAX_GROSS_PAYOUT_WEI) throw new Error('max gross payout must be between 1 wei and 1,000 ASE');
    storage.set('maxGrossPayoutWei', String(a));
    emit('MaxGrossPayoutChanged', { amountWei: String(a) });
    return String(a);
  },

  setAutoSettleBlocks(blocks) {
    _requireOwner();
    const b = _bi(blocks, 'blocks');
    if (b !== 0n && (b < 3n || b > 100000n)) throw new Error('autoSettle must be 0 (off) or 3-100000 blocks');
    if (b > 0n && b >= _bi(storage.get('refundDelayBlocks'), 'refundDelay')) throw new Error('autoSettle must be shorter than refundDelay');
    storage.set('autoSettleBlocks', String(b));
    emit('AutoSettleBlocksChanged', { blocks: String(b) });
    return String(b);
  },

  setCustomConfig(minStakeWei, maxStakeWei, minMultHundredths, maxMultHundredths, edgeBps, feeBps) {
    _requireOwner();
    const minS = _bi(minStakeWei, 'minStakeWei');
    const maxS = _bi(maxStakeWei, 'maxStakeWei');
    const minM = _bi(minMultHundredths, 'minMult');
    const maxM = _bi(maxMultHundredths, 'maxMult');
    const edge = _bi(edgeBps, 'edgeBps');
    const fee = _bi(feeBps, 'feeBps');
    if (minS <= 0n || maxS < minS) throw new Error('bad stake range');
    if (minM < 101n || maxM > 10000n || maxM < minM) throw new Error('multiplier range must be within 1.01x-100.00x');
    if (edge < 0n || edge > 2000n) throw new Error('edgeBps must be 0-2000');
    if (fee < 0n || fee > 2000n) throw new Error('feeBps must be 0-2000');
    if ((100n * (10000n - edge)) / minM > 9999n) throw new Error('edge too low for the minimum multiplier');
    storage.set('customMinStakeWei', String(minS));
    storage.set('customMaxStakeWei', String(maxS));
    storage.set('customMinMult', String(minM));
    storage.set('customMaxMult', String(maxM));
    storage.set('customEdgeBps', String(edge));
    storage.set('customFeeBps', String(fee));
    const customId = storage.get('customFlipId');
    const customFlip = _getFlip(customId);
    customFlip.feeBps = String(fee);
    _saveFlip(customFlip);
    emit('CustomConfigChanged', { minStakeWei: String(minS), maxStakeWei: String(maxS), minMult: String(minM), maxMult: String(maxM), edgeBps: String(edge), feeBps: String(fee) });
    return 'ok';
  },

  // ── player: open a play ──────────────────────────────────────────────────
  playFlip(flipId, playId, playerSeed, expectMultHundredths, expectWinChanceBps, expectFeeBps) {
    if (storage.get('initialized') !== 'true') throw new Error('not initialized');
    if (storage.get('paused') === 'true') throw new Error('new plays are paused');
    const f = _getFlip(flipId);
    if (f.custom) throw new Error('use playCustom for the custom flip');
    if (!f.active) throw new Error('flip is not active');
    if (String(expectMultHundredths) !== f.multiplierHundredths || String(expectWinChanceBps) !== f.winChanceBps || String(expectFeeBps) !== f.feeBps) {
      throw new Error('flip terms changed - refresh and try again');
    }
    const id = String(playId || '');
    if (!/^[a-f0-9]{32,64}$/.test(id)) throw new Error('playId must be 32-64 lowercase hex');
    const seed = String(playerSeed || '');
    if (!seed || seed.length > 128) throw new Error('playerSeed required (max 128 chars)');
    const stake = _bi(msg.value || 0n, 'value');
    if (stake !== _bi(f.stakeWei, 'stakeWei')) throw new Error('stake must be exactly ' + f.stakeWei + ' wei for this flip');
    return _openPlay(f, id, seed, stake, _bi(f.multiplierHundredths, 'mult'), _bi(f.winChanceBps, 'chance'), _bi(f.feeBps, 'feeBps'));
  },

  // The player picks the stake (attached value) and the multiplier. Chance is
  // computed on-chain from the house edge; feeBps is assessed on stake on every
  // completed win or loss, never on an unresolved/refunded play.
  playCustom(playId, playerSeed, multiplierHundredths, expectWinChanceBps) {
    if (storage.get('initialized') !== 'true') throw new Error('not initialized');
    if (storage.get('paused') === 'true') throw new Error('new plays are paused');
    const f = _getFlip(storage.get('customFlipId'));
    if (!f.active) throw new Error('custom play is disabled');
    const cfg = _custom();
    const id = String(playId || '');
    if (!/^[a-f0-9]{32,64}$/.test(id)) throw new Error('playId must be 32-64 lowercase hex');
    const seed = String(playerSeed || '');
    if (!seed || seed.length > 128) throw new Error('playerSeed required (max 128 chars)');
    const stake = _bi(msg.value || 0n, 'value');
    if (stake < cfg.minStake || stake > cfg.maxStake) throw new Error('stake must be between ' + String(cfg.minStake) + ' and ' + String(cfg.maxStake) + ' wei');
    const mult = _bi(multiplierHundredths, 'multiplierHundredths');
    if (mult < cfg.minMult || mult > cfg.maxMult) throw new Error('multiplier must be between ' + String(cfg.minMult) + ' and ' + String(cfg.maxMult) + ' (hundredths)');
    const chance = (100n * (10000n - cfg.edge)) / mult;
    if (chance < 1n || chance > 9999n) throw new Error('multiplier out of range');
    if (String(expectWinChanceBps) !== String(chance)) throw new Error('odds changed - refresh and try again');
    return _openPlay(f, id, seed, stake, mult, chance, cfg.fee);
  },

  // ── resolver: commit-reveal settle for preset flips ──────────────────────
  settleFlip(flipId, playId, ownerSeed, nextSeedHash) {
    if (storage.get('initialized') !== 'true') throw new Error('not initialized');
    _requireResolver();
    const key = 'play:' + String(flipId) + ':' + String(playId || '');
    const raw = storage.get(key);
    if (!raw) throw new Error('unknown play');
    const play = JSON.parse(raw);
    if (play.status !== 'pending') throw new Error('play is not pending');
    if (play.seedHash === '0'.repeat(64)) throw new Error('custom plays settle via settleAuto only');
    if (!_hexOk(nextSeedHash, 64, 64)) throw new Error('nextSeedHash required (64 hex chars)');
    if (String(nextSeedHash).toLowerCase() === play.seedHash) throw new Error('nextSeedHash must be a fresh hash');
    const seed = String(ownerSeed || '');
    if (!seed || seed.length > 128) throw new Error('ownerSeed required');
    if (_sha256hex(seed) !== play.seedHash) throw new Error('seed does not match committed hash');

    const rollHex = _sha256hex(seed + '|' + play.flipId + '|' + play.playId + '|' + play.playerSeed);
    const roll = parseInt(rollHex.slice(0, 8), 16) % 10000;
    const won = BigInt(roll) < _bi(play.winChanceBps, 'chance');
    const tracked = _bi(storage.get('trackedFundsWei'), 'tracked');
    const reserved = _bi(storage.get('reservedPayoutWei'), 'reserved');
    const fees = _bi(storage.get('feesWei'), 'fees');
    const maxPayout = _bi(play.maxPayoutWei, 'maxPayout');
    const stake = _bi(play.stakeWei, 'stake');
    const fee = (stake * _bi(play.feeBps, 'feeBps')) / 10000n; // fee for every completed play
    const payout = won ? maxPayout - fee : 0n;

    if (fee > maxPayout) throw new Error('fee exceeds gross payout');
    if (reserved < maxPayout) throw new Error('reserved liability underflow');
    if (tracked < reserved + fees) throw new Error('accounting invariant failed');
    if (tracked - payout < reserved - maxPayout + fees + fee) throw new Error('would under-collateralize');

    play.status = 'settled';
    play.won = won;
    play.roll = String(roll);
    play.payoutWei = String(payout);
    play.feeWei = String(fee);
    play.settledBy = _normAddr(msg.sender);
    play.settlementBlock = String(chain.blockNumber);
    const f = _getFlip(play.flipId);
    f.pendingCount -= 1;
    f.seedHash = String(nextSeedHash).toLowerCase(); // rotate atomically with the settlement
    _saveFlip(f);
    storage.set('reservedPayoutWei', String(reserved - maxPayout));
    storage.set('trackedFundsWei', String(tracked - payout));
    storage.set('feesWei', String(fees + fee));
    storage.set(key, JSON.stringify(play));
    storage.set('totalSettled', String(_bi(storage.get('totalSettled'), 'ts') + 1n));
    if (payout > 0n) transfer(play.player, payout);
    emit('FlipSettled', { flipId: play.flipId, playId: play.playId, player: play.player, won, roll: String(roll), stakeWei: String(stake), payoutWei: String(payout), feeWei: String(fee) });
    return { playId: play.playId, won, roll: String(roll), payoutWei: String(payout), feeWei: String(fee) };
  },

  // ── anyone: auto-settle after play.autoSettleAtBlock ──────────────────────
  // Block entropy removes the owner requirement but is not secure randomness.
  settleAuto(flipId, playId) {
    if (storage.get('initialized') !== 'true') throw new Error('not initialized');
    const key = 'play:' + String(flipId) + ':' + String(playId || '');
    const raw = storage.get(key);
    if (!raw) throw new Error('unknown play');
    const play = JSON.parse(raw);
    if (play.status !== 'pending') throw new Error('play is not pending');
    const autoAt = _bi(play.autoSettleAtBlock || '0', 'autoAt');
    if (autoAt <= 0n) throw new Error('auto-settle not enabled for this play');
    const now = _bi(chain.blockNumber, 'blockNumber');
    if (now < autoAt) throw new Error('auto-settle only after block ' + String(autoAt));
    const ts = _bi(chain.blockTimestamp, 'blockTimestamp');
    const rollHex = _sha256hex('auto|' + String(ts) + '|' + String(now) + '|' + play.flipId + '|' + play.playId + '|' + play.playerSeed);
    const roll = parseInt(rollHex.slice(0, 8), 16) % 10000;
    const won = BigInt(roll) < _bi(play.winChanceBps, 'chance');
    const tracked = _bi(storage.get('trackedFundsWei'), 'tracked');
    const reserved = _bi(storage.get('reservedPayoutWei'), 'reserved');
    const fees = _bi(storage.get('feesWei'), 'fees');
    const maxPayout = _bi(play.maxPayoutWei, 'maxPayout');
    const stake = _bi(play.stakeWei, 'stake');
    const fee = (stake * _bi(play.feeBps, 'feeBps')) / 10000n; // fee for every completed play
    const payout = won ? maxPayout - fee : 0n;

    if (fee > maxPayout) throw new Error('fee exceeds gross payout');
    if (reserved < maxPayout) throw new Error('reserved liability underflow');
    if (tracked < reserved + fees) throw new Error('accounting invariant failed');
    if (tracked - payout < reserved - maxPayout + fees + fee) throw new Error('would under-collateralize');

    play.status = 'settled';
    play.won = won;
    play.roll = String(roll);
    play.payoutWei = String(payout);
    play.feeWei = String(fee);
    play.settledBy = 'auto:' + _normAddr(msg.sender);
    play.settlementBlock = String(now);
    const f = _getFlip(play.flipId);
    f.pendingCount -= 1;
    _saveFlip(f);
    storage.set('reservedPayoutWei', String(reserved - maxPayout));
    storage.set('trackedFundsWei', String(tracked - payout));
    storage.set('feesWei', String(fees + fee));
    storage.set(key, JSON.stringify(play));
    storage.set('totalSettled', String(_bi(storage.get('totalSettled'), 'ts') + 1n));
    if (payout > 0n) transfer(play.player, payout);
    emit('FlipAutoSettled', { flipId: play.flipId, playId: play.playId, player: play.player, won, roll: String(roll), stakeWei: String(stake), payoutWei: String(payout), feeWei: String(fee), settler: _normAddr(msg.sender) });
    return { playId: play.playId, won, roll: String(roll), payoutWei: String(payout), feeWei: String(fee), mode: 'auto' };
  },

  // ── player OR owner: reclaim stake if still pending past refund deadline ──
  refundFlip(flipId, playId) {
    if (storage.get('initialized') !== 'true') throw new Error('not initialized');
    const key = 'play:' + String(flipId) + ':' + String(playId || '');
    const raw = storage.get(key);
    if (!raw) throw new Error('unknown play');
    const play = JSON.parse(raw);
    if (play.status !== 'pending') throw new Error('play is not pending');
    const caller = _normAddr(msg.sender);
    if (caller !== play.player && caller !== storage.get('owner')) throw new Error('only the player or owner can refund');
    const now = _bi(chain.blockNumber, 'blockNumber');
    if (now < _bi(play.refundAvailableAtBlock, 'refundAt')) throw new Error('refund only available after block ' + play.refundAvailableAtBlock);

    // Refunds are allowed after the deadline even if auto-settlement was available.
    // This avoids indefinite lockup, but combined with block entropy it permits a
    // player to opt out of an unresolved play. Testnet only until RNG is replaced.
    const tracked = _bi(storage.get('trackedFundsWei'), 'tracked');
    const reserved = _bi(storage.get('reservedPayoutWei'), 'reserved');
    const fees = _bi(storage.get('feesWei'), 'fees');
    const stake = _bi(play.stakeWei, 'stake');
    const maxPayout = _bi(play.maxPayoutWei, 'maxPayout');
    if (tracked < stake || reserved < maxPayout) throw new Error('accounting invariant failed');
    if (tracked - stake < reserved - maxPayout + fees) throw new Error('would under-collateralize');

    play.status = 'refunded';
    play.payoutWei = '0';
    play.feeWei = '0';
    play.refundedBlock = String(now);
    const f = _getFlip(play.flipId);
    f.pendingCount -= 1;
    _saveFlip(f);
    storage.set('trackedFundsWei', String(tracked - stake));
    storage.set('reservedPayoutWei', String(reserved - maxPayout));
    storage.set(key, JSON.stringify(play));
    transfer(play.player, stake);
    emit('FlipRefunded', { flipId: play.flipId, playId: play.playId, player: play.player, stakeWei: String(stake) });
    return { playId: play.playId, status: 'refunded', refundWei: String(stake) };
  },

  // ── views ────────────────────────────────────────────────────────────────
  getCustomConfig() {
    const id = storage.get('customFlipId');
    const raw = id ? storage.get('flip:' + id) : null;
    return {
      flipId: id || null,
      active: raw ? JSON.parse(raw).active === true : false,
      minStakeWei: storage.get('customMinStakeWei') || '0',
      maxStakeWei: storage.get('customMaxStakeWei') || '0',
      minMultiplierHundredths: storage.get('customMinMult') || '0',
      maxMultiplierHundredths: storage.get('customMaxMult') || '0',
      edgeBps: storage.get('customEdgeBps') || '0',
      feeBps: storage.get('customFeeBps') || '0',
      maxGrossPayoutWei: storage.get('maxGrossPayoutWei') || '0',
    };
  },

  getBlock() { return { blockNumber: String(chain.blockNumber), blockTimestamp: String(chain.blockTimestamp) }; },
  getOwner() { return storage.get('owner') || null; },
  getResolver() { return storage.get('resolver') || null; },
  getPaused() { return storage.get('paused') === 'true'; },

  getFlip(flipId) {
    const raw = storage.get('flip:' + String(flipId));
    return raw ? JSON.parse(raw) : null;
  },

  listFlips() {
    const n = Number(storage.get('flipSeq') || '0');
    const out = [];
    for (let i = 1; i <= n; i++) {
      const raw = storage.get('flip:' + i);
      if (raw) out.push(JSON.parse(raw));
    }
    return out;
  },

  getPlay(flipId, playId) {
    const raw = storage.get('play:' + String(flipId) + ':' + String(playId || ''));
    return raw ? JSON.parse(raw) : null;
  },

  getAccounting() {
    const tracked = _bi(storage.get('trackedFundsWei'), 'tracked');
    const reserved = _bi(storage.get('reservedPayoutWei'), 'reserved');
    const fees = _bi(storage.get('feesWei'), 'fees');
    return {
      initialized: storage.get('initialized') === 'true',
      trackedFundsWei: String(tracked),
      reservedPayoutWei: String(reserved),
      feesWei: String(fees),
      availableSurplusWei: String(tracked - reserved - fees),
      invariantOk: tracked >= reserved + fees,
      totalPlays: storage.get('totalPlays') || '0',
      totalSettled: storage.get('totalSettled') || '0',
      paused: storage.get('paused') === 'true',
      refundDelayBlocks: storage.get('refundDelayBlocks') || '300',
      autoSettleBlocks: storage.get('autoSettleBlocks') || '0',
      maxGrossPayoutWei: storage.get('maxGrossPayoutWei') || '0',
      hardMaxGrossPayoutWei: String(MAX_GROSS_PAYOUT_WEI),
    };
  },

  getPolicy() {
    return {
      payoutIncludesStake: true,
      outcomeMode: 'auto-settle-block-entropy-testnet',
      feeMode: 'stake-based-every-completed-play',
      maxFeeBps: '2000',
      refundDelayBlocks: storage.get('refundDelayBlocks') || '300',
      autoSettleBlocks: storage.get('autoSettleBlocks') || '0',
      note: 'Auto-settle uses block timestamp/number and is not secure randomness. Every completed win/loss accrues a stake-based fee; refunded plays pay no fee. Testnet only.',
    };
  },
});
