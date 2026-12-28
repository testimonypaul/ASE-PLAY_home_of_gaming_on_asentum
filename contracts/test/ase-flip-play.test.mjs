import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const SOURCE_PATH = fileURLToPath(new URL('../ase-flip-play.js', import.meta.url));
const SOURCE = readFileSync(SOURCE_PATH, 'utf8');
const TOKEN = '0x2bda01c4e1d6d61652a1646734c9035fdd5d9783';
const OWNER = '0x' + '11'.repeat(20);
const RESOLVER = '0x' + '33'.repeat(20);
const PLAYER = '0x' + '55'.repeat(20);
const OTHER = '0x' + '77'.repeat(20);
const CONTRACT = '0x' + '44'.repeat(20);
const UNIT = 10n ** 18n;

function makeHarness(chainId = 1423n) {
  const data = new Map();
  const storage = {
    get: (key) => data.get(key),
    set: (key, value) => data.set(key, String(value)),
    has: (key) => data.has(key),
    delete: (key) => data.delete(key),
    keys: (prefix = '') => [...data.keys()].filter((key) => key.startsWith(prefix)).sort(),
  };
  const msg = { sender: OWNER, contractAddress: CONTRACT, value: 0n };
  const chain = { chainId, blockNumber: 1n, blockTimestamp: 1_760_000_000_000n };
  const events = [];
  const balances = new Map();
  const allowances = new Map();
  const allowanceKey = (owner, spender) => owner + ':' + spender;
  const token = {
    decimals: () => 18,
    balanceOf: (address) => (balances.get(address) || 0n).toString(),
    allowance: (owner, spender) => (allowances.get(allowanceKey(owner, spender)) || 0n).toString(),
    transferFrom(from, to, amount) {
      const value = BigInt(amount);
      const allowed = allowances.get(allowanceKey(from, CONTRACT)) || 0n;
      const balance = balances.get(from) || 0n;
      if (allowed < value || balance < value) throw new Error('mock token transferFrom failed');
      allowances.set(allowanceKey(from, CONTRACT), allowed - value);
      balances.set(from, balance - value);
      balances.set(to, (balances.get(to) || 0n) + value);
      return true;
    },
    transfer(to, amount) {
      const value = BigInt(amount);
      const balance = balances.get(CONTRACT) || 0n;
      if (balance < value) throw new Error('mock token transfer failed');
      balances.set(CONTRACT, balance - value);
      balances.set(to, (balances.get(to) || 0n) + value);
      return true;
    },
  };
  let viewContext = false;
  const E = (address) => {
    if (viewContext) throw new Error('E(): cross-contract calls not available in this context');
    if (address !== TOKEN) throw new Error('unexpected token contract address: ' + address);
    return token;
  };
  const vmAssert = (condition, message) => {
    if (!condition) throw new Error(message || 'assertion failed');
  };

  const objectStart = SOURCE.lastIndexOf('\n({');
  assert.notEqual(objectStart, -1, 'contract object expression must exist');
  const objectExpression = SOURCE.slice(objectStart + 1).trim().replace(/;\s*$/, '');
  const wrapped = SOURCE.slice(0, objectStart) +
    '\nreturn { contract: ' + objectExpression + ', sha: _sha256hex };';
  const factory = new Function('storage', 'msg', 'chain', 'emit', 'E', 'assert', wrapped);
  const { contract, sha } = factory(
    storage,
    msg,
    chain,
    (name, payload) => events.push({ name, payload }),
    E,
    vmAssert,
  );

  function call(sender, method, ...args) {
    msg.sender = sender;
    return contract[method](...args);
  }

  function view(sender, method, ...args) {
    const previousViewContext = viewContext;
    viewContext = true;
    msg.sender = sender;
    try {
      return contract[method](...args);
    } finally {
      viewContext = previousViewContext;
    }
  }

  return { storage, msg, chain, events, balances, allowances, contract, sha, call, view };
}

function fundedHarness(bankroll = 100_000n * UNIT) {
  const env = makeHarness();
  env.balances.set(OWNER, 200_000n * UNIT);
  env.call(OWNER, 'init', RESOLVER);
  env.allowances.set(OWNER + ':' + CONTRACT, bankroll);
  env.call(OWNER, 'fundBankroll', bankroll.toString());
  env.balances.set(PLAYER, 7_000n * UNIT);
  env.allowances.set(PLAYER + ':' + CONTRACT, 20_000n * UNIT);
  return env;
}

function commitFor(env, playId, houseSeed, player = PLAYER) {
  const seedHash = env.sha('ASEFLIP-PLAY-SEED-V1|' + houseSeed);
  env.call(RESOLVER, 'commitSeed', player, playId, seedHash);
  return seedHash;
}

test('SHA-256 helper matches the standard abc test vector', () => {
  const env = makeHarness();
  assert.equal(
    env.sha('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('initializes only on Asentum testnet and verifies 18 token decimals', () => {
  const wrongNetwork = makeHarness(1n);
  assert.throws(() => wrongNetwork.call(OWNER, 'init', RESOLVER), /chain 1423/);
  const env = makeHarness();
  assert.deepEqual(env.call(OWNER, 'init', RESOLVER), {
    owner: OWNER,
    resolver: RESOLVER,
    token: 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp',
    decimals: 18,
  });
  assert.throws(() => env.call(OTHER, 'init', RESOLVER), /already initialized/);
});

test('getAccounting is view-safe and reports tracked ledger separately from live ARC-20 balance', () => {
  const env = fundedHarness(100_000n * UNIT);
  const accounting = env.view(OWNER, 'getAccounting');

  assert.equal(accounting.initialized, true);
  assert.equal(accounting.actualBalanceBaseUnits, null);
  assert.equal(accounting.trackedBalanceBaseUnits, (100_000n * UNIT).toString());
  assert.equal(accounting.reservedPayoutBaseUnits, '0');
  assert.equal(accounting.availableSurplusBaseUnits, (100_000n * UNIT).toString());
  assert.equal(accounting.untrackedDonationsBaseUnits, null);
  assert.equal(accounting.ledgerInvariantOk, true);
  assert.equal(accounting.invariantOk, true);
  assert.equal(accounting.liveBalanceCheckRequired, true);

  // The real ARC-20 balance remains directly readable from the token contract;
  // it is deliberately not queried from inside getAccounting().
  assert.equal(env.balances.get(CONTRACT), 100_000n * UNIT);
});

test('getAccounting reports a broken tracked-reserve ledger without returning negative surplus', () => {
  const env = fundedHarness(100_000n * UNIT);
  env.storage.set('reservedPlay', (100_001n * UNIT).toString());

  const accounting = env.view(OWNER, 'getAccounting');
  assert.equal(accounting.invariantOk, false);
  assert.equal(accounting.ledgerInvariantOk, false);
  assert.equal(accounting.availableSurplusBaseUnits, '0');
});

test('collects a PLAY wager, settles it from the committed secret and preserves accounting', () => {
  const env = fundedHarness();
  const playId = 'ef'.repeat(32);
  const houseSeed = 'ab'.repeat(32);
  const playerSeed = 'cd'.repeat(32);
  commitFor(env, playId, houseSeed);
  const balanceBefore = env.balances.get(PLAYER);
  env.chain.blockNumber = 10n;
  const opened = env.call(
    PLAYER,
    'playPlay',
    playId,
    playerSeed,
    (500n * UNIT).toString(),
    '150',
  );
  assert.equal(opened.status, 'pending');
  assert.equal(env.balances.get(PLAYER), balanceBefore - 500n * UNIT);
  assert.equal(env.balances.get(CONTRACT), 100_000n * UNIT + 500n * UNIT);

  env.chain.blockNumber = BigInt(opened.settleAfterBlock);
  const digest = env.sha('ASEFLIP-PLAY-RESULT-V1|' + houseSeed + '|' + playId + '|' + playerSeed);
  const expectedWin = BigInt('0x' + digest) < ((1n << 256n) * 100n) / 150n;
  const settled = env.call(OTHER, 'settlePlay', playId, houseSeed);
  const grossPayout = expectedWin ? 750n * UNIT : 0n;
  assert.equal(settled.status, 'settled');
  assert.equal(settled.won, expectedWin);
  assert.equal(settled.resultHash, digest);
  assert.equal(settled.payoutBaseUnits, grossPayout.toString());
  assert.equal(settled.feeBaseUnits, '0');
  assert.equal(env.balances.get(PLAYER), balanceBefore - 500n * UNIT + grossPayout);
  assert.equal(env.contract.getAccounting().reservedPayoutBaseUnits, '0');
  assert.equal(env.contract.getAccounting().invariantOk, true);
});

test('enforces minimum wallet balance and the exact stake menu before collecting tokens', () => {
  const env = fundedHarness();
  const playId = 'aa'.repeat(32);
  commitFor(env, playId, 'bc'.repeat(32));
  const balanceBefore = env.balances.get(PLAYER);
  assert.throws(
    () => env.call(PLAYER, 'playPlay', playId, 'cd'.repeat(32), (750n * UNIT).toString(), '150'),
    /stake must be 500/,
  );
  assert.equal(env.balances.get(PLAYER), balanceBefore);

  env.balances.set(PLAYER, 4_999n * UNIT);
  assert.throws(
    () => env.call(PLAYER, 'playPlay', playId, 'cd'.repeat(32), (500n * UNIT).toString(), '150'),
    /at least 5000 PLAY/,
  );
  assert.equal(env.balances.get(PLAYER), 4_999n * UNIT);
});

test('rejects a wager when the bankroll cannot reserve the full gross payout', () => {
  const env = fundedHarness(1_000n * UNIT);
  env.balances.set(PLAYER, 20_000n * UNIT);
  const playId = 'bb'.repeat(32);
  commitFor(env, playId, 'de'.repeat(32));
  const balanceBefore = env.balances.get(PLAYER);
  assert.throws(
    () => env.call(PLAYER, 'playPlay', playId, 'cd'.repeat(32), (10_000n * UNIT).toString(), '500'),
    /cannot cover this maximum payout/,
  );
  assert.equal(env.balances.get(PLAYER), balanceBefore);
  assert.equal(env.contract.getAccounting().pendingPlays, '0');
});

test('only the player can refund an unresolved play, and only after 60 blocks', () => {
  const env = fundedHarness();
  const playId = 'cc'.repeat(32);
  commitFor(env, playId, '12'.repeat(32));
  const balanceBefore = env.balances.get(PLAYER);
  const opened = env.call(PLAYER, 'playPlay', playId, '34'.repeat(32), (500n * UNIT).toString(), '200');
  assert.throws(() => env.call(PLAYER, 'refundPlay', playId), /not available yet/);
  env.chain.blockNumber = BigInt(opened.refundAfterBlock);
  assert.throws(() => env.call(OTHER, 'refundPlay', playId), /only the player/);
  const refunded = env.call(PLAYER, 'refundPlay', playId);
  assert.equal(refunded.status, 'refunded');
  assert.equal(env.balances.get(PLAYER), balanceBefore);
  assert.equal(env.contract.getAccounting().reservedPayoutBaseUnits, '0');
  assert.equal(env.contract.getAccounting().invariantOk, true);
});

test('invalid seed reveals fail and pause blocks new commitments without blocking existing refunds', () => {
  const env = fundedHarness();
  const playId = 'dd'.repeat(32);
  commitFor(env, playId, '56'.repeat(32));
  const opened = env.call(PLAYER, 'playPlay', playId, '78'.repeat(32), (500n * UNIT).toString(), '200');
  env.chain.blockNumber = BigInt(opened.settleAfterBlock);
  assert.throws(() => env.call(OTHER, 'settlePlay', playId, '99'.repeat(32)), /does not match/);
  env.call(OWNER, 'setPaused', true);
  assert.throws(() => env.call(RESOLVER, 'commitSeed', PLAYER, 'aa'.repeat(32), '11'.repeat(32)), /paused/);
  env.chain.blockNumber = BigInt(opened.refundAfterBlock);
  assert.equal(env.call(PLAYER, 'refundPlay', playId).status, 'refunded');
});
