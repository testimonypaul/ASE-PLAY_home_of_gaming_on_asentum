import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const SOURCE_PATH = fileURLToPath(new URL('../ase-flip-play-v3.js', import.meta.url));
const SOURCE = readFileSync(SOURCE_PATH, 'utf8');
const TOKEN = '0x2bda01c4e1d6d61652a1646734c9035fdd5d9783';
const OWNER = '0x' + '11'.repeat(20);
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
  const objectExpression = SOURCE.slice(objectStart + 1).trim().replace(/;\\s*$/, '');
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
    try { return contract[method](...args); }
    finally { viewContext = previousViewContext; }
  }
  return { storage, msg, chain, events, balances, allowances, contract, sha, call, view };
}

function fundedHarness(bankroll = 100_000n * UNIT) {
  const env = makeHarness();
  env.balances.set(OWNER, 200_000n * UNIT);
  env.call(OWNER, 'init');
  env.allowances.set(OWNER + ':' + CONTRACT, bankroll);
  env.call(OWNER, 'fundBankroll', bankroll.toString());
  env.balances.set(PLAYER, 7_000n * UNIT);
  env.allowances.set(PLAYER + ':' + CONTRACT, 100_000n * UNIT);
  return env;
}

function openPlay(env, playId = 'ef'.repeat(32), seed = 'cd'.repeat(32), stake = 500n * UNIT, multiplier = '150') {
  return env.call(PLAYER, 'playPlay', playId, seed, stake.toString(), multiplier);
}

test('initializes only on Asentum testnet and fixes the official 18-decimal PLAY token', () => {
  const wrongNetwork = makeHarness(1n);
  assert.throws(() => wrongNetwork.call(OWNER, 'init'), /chain 1423/);
  const env = makeHarness();
  const initialized = env.call(OWNER, 'init');
  assert.equal(initialized.owner, OWNER);
  assert.equal(initialized.token, 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp');
  assert.equal(initialized.decimals, 18);
  assert.equal(typeof env.contract.commitSeed, 'undefined');
  assert.equal(typeof env.contract.getResolver, 'undefined');
});

test('opens a PLAY round directly from the player wallet without a resolver or seed-commit transaction', () => {
  const env = fundedHarness();
  const before = env.balances.get(PLAYER);
  const opened = openPlay(env);
  assert.equal(opened.status, 'pending');
  assert.equal(opened.stakeBaseUnits, (500n * UNIT).toString());
  assert.equal(env.balances.get(PLAYER), before - 500n * UNIT);
  assert.equal(env.balances.get(CONTRACT), 100_500n * UNIT);
  const stored = env.view(PLAYER, 'getPlay', opened.playId);
  assert.equal(stored.status, 'pending');
  assert.equal(stored.player, PLAYER);
  assert.equal(stored.winChanceBps, '6666');
});

test('enforces minimum wallet balance, ARC-20 allowance and allowed wager terms', () => {
  const env = fundedHarness();
  const id = 'aa'.repeat(32);
  env.allowances.set(PLAYER + ':' + CONTRACT, 0n);
  assert.throws(() => openPlay(env, id), /approve this contract/);
  env.allowances.set(PLAYER + ':' + CONTRACT, 100_000n * UNIT);
  assert.throws(() => env.call(PLAYER, 'playPlay', 'bb'.repeat(32), 'cd'.repeat(32), (750n * UNIT).toString(), '150'), /stake must be 500/);
  env.balances.set(PLAYER, 4_999n * UNIT);
  assert.throws(() => openPlay(env, 'cc'.repeat(32)), /at least 5000 PLAY/);
});

test('settles after the maturity block using the native-ASE AseFlip block-entropy flow', () => {
  const env = fundedHarness();
  const playId = 'ef'.repeat(32);
  const playerSeed = 'cd'.repeat(32);
  const opened = openPlay(env, playId, playerSeed, 500n * UNIT, '150');
  env.chain.blockNumber = BigInt(opened.settleAfterBlock);
  env.chain.blockTimestamp += 7_000n;
  const digest = env.sha('auto|' + String(env.chain.blockTimestamp) + '|' + String(env.chain.blockNumber) + '|' + playId + '|' + playerSeed);
  const roll = parseInt(digest.slice(0, 8), 16) % 10000;
  const expectedWin = BigInt(roll) < 6666n;
  const expectedPayout = expectedWin ? 750n * UNIT : 0n;
  const settled = env.call(OTHER, 'settlePlay', playId);
  assert.equal(settled.status, 'settled');
  assert.equal(settled.roll, String(roll));
  assert.equal(settled.won, expectedWin);
  assert.equal(settled.resultHash, digest);
  assert.equal(settled.payoutBaseUnits, expectedPayout.toString());
  assert.equal(env.view(PLAYER, 'getPlay', playId).status, 'settled');
  assert.equal(env.view(OWNER, 'getAccounting').reservedPayoutBaseUnits, '0');
  assert.equal(env.view(OWNER, 'getAccounting').invariantOk, true);
});

test('rejects early settlement and allows only the player to refund after the refund window', () => {
  const env = fundedHarness();
  const playId = 'cc'.repeat(32);
  const before = env.balances.get(PLAYER);
  const opened = openPlay(env, playId);
  assert.throws(() => env.call(OTHER, 'settlePlay', playId), /not mature yet/);
  assert.throws(() => env.call(OTHER, 'refundPlay', playId), /only the player/);
  env.chain.blockNumber = BigInt(opened.refundAfterBlock);
  const refunded = env.call(PLAYER, 'refundPlay', playId);
  assert.equal(refunded.status, 'refunded');
  assert.equal(env.balances.get(PLAYER), before);
  assert.equal(env.view(OWNER, 'getAccounting').reservedPayoutBaseUnits, '0');
  assert.equal(env.view(OWNER, 'getAccounting').invariantOk, true);
});

test('rejects a wager when the bankroll cannot cover the full gross payout', () => {
  const env = fundedHarness(1_000n * UNIT);
  env.balances.set(PLAYER, 20_000n * UNIT);
  assert.throws(() => openPlay(env, 'dd'.repeat(32), '12'.repeat(32), 10_000n * UNIT, '500'), /cannot cover this maximum payout/);
  assert.equal(env.view(OWNER, 'getAccounting').pendingPlays, '0');
});

test('accounting view stays storage-only and reports the ledger invariant', () => {
  const env = fundedHarness(100_000n * UNIT);
  const accounting = env.view(OWNER, 'getAccounting');
  assert.equal(accounting.initialized, true);
  assert.equal(accounting.actualBalanceBaseUnits, null);
  assert.equal(accounting.trackedBalanceBaseUnits, (100_000n * UNIT).toString());
  assert.equal(accounting.reservedPayoutBaseUnits, '0');
  assert.equal(accounting.availableSurplusBaseUnits, (100_000n * UNIT).toString());
  assert.equal(accounting.invariantOk, true);
  assert.equal(accounting.liveBalanceCheckRequired, true);
});
