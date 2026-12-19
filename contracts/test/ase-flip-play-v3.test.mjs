import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = await readFile(path.join(ROOT, 'ase-flip-play-v3.js'), 'utf8');
const TOKEN = '0x2bda01c4e1d6d61652a1646734c9035fdd5d9783';
const CONTRACT = '0x' + 'ab'.repeat(20);
const OWNER = '0x' + '11'.repeat(20);
const HOUSE = '0x' + '22'.repeat(20);
const ALICE = '0x' + '33'.repeat(20);
const BOB = '0x' + '44'.repeat(20);
const PLAY = 10n ** 18n;

const sha256 = (value) => createHash('sha256').update(value, 'ascii').digest('hex');
const storageMap = new Map();
const balances = new Map();
const allowances = new Map();
const events = [];
const transfers = [];
const msg = { sender: OWNER, value: 0n, contractAddress: CONTRACT };
const chain = { blockNumber: 1n, blockTimestamp: 1_800_000_000_000n, chainId: 1423n };

const token = {
  balanceOf(address) { return (balances.get(String(address).toLowerCase()) || 0n).toString(); },
  transferFrom(from, to, amountText) {
    const f = String(from).toLowerCase();
    const t = String(to).toLowerCase();
    const amount = BigInt(amountText);
    const key = `${f}:${CONTRACT}`;
    assert.ok((allowances.get(key) || 0n) >= amount, 'allowance exceeded');
    assert.ok((balances.get(f) || 0n) >= amount, 'insufficient PLAY balance');
    allowances.set(key, (allowances.get(key) || 0n) - amount);
    balances.set(f, (balances.get(f) || 0n) - amount);
    balances.set(t, (balances.get(t) || 0n) + amount);
    return true;
  },
  transfer(to, amountText) {
    const from = CONTRACT;
    const dest = String(to).toLowerCase();
    const amount = BigInt(amountText);
    assert.ok((balances.get(from) || 0n) >= amount, 'token balance too low');
    balances.set(from, (balances.get(from) || 0n) - amount);
    balances.set(dest, (balances.get(dest) || 0n) + amount);
    return true;
  },
};

const context = {
  storage: {
    get(key) { return storageMap.get(String(key)); },
    set(key, value) { storageMap.set(String(key), String(value)); },
    delete(key) { storageMap.delete(String(key)); },
    has(key) { return storageMap.has(String(key)); },
    keys(prefix = '') { return [...storageMap.keys()].filter((key) => key.startsWith(String(prefix))); },
  },
  msg,
  chain,
  E(address) {
    assert.equal(String(address).toLowerCase(), TOKEN);
    return token;
  },
  transfer(to, amount) { transfers.push({ to: String(to).toLowerCase(), amount: BigInt(amount) }); },
  emit(name, data) { events.push({ name, data }); },
  assert(condition, message) { if (!condition) throw new Error(message || 'assertion failed'); },
};
const contract = vm.runInNewContext(SOURCE, context, { filename: 'ase-flip-play-v3.js' });

function as(sender, method, args = [], value = 0n) {
  msg.sender = String(sender).toLowerCase();
  msg.value = BigInt(value);
  return contract[method](...args);
}
function approve(account, amount) {
  allowances.set(`${String(account).toLowerCase()}:${CONTRACT}`, BigInt(amount));
}
function commitFor(seed) {
  return sha256(seed);
}
function findSeed(playerSeed, playId, multiplier, wantWin) {
  for (let i = 0; i < 100_000; i++) {
    const seed = i.toString(16).padStart(64, '0');
    const roll = BigInt('0x' + sha256(`${seed}|${playerSeed}|${playId}|0`)) % BigInt(multiplier);
    if ((roll < 100n) === wantWin) return seed;
  }
  throw new Error('could not find deterministic fixture seed');
}

// Standard SHA-256 test vector.
assert.equal(as(OWNER, 'sha256', ['abc']), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

// Initialise and fund a healthy test bankroll.
balances.set(OWNER, 20_000n * PLAY);
approve(OWNER, 20_000n * PLAY);
assert.equal(as(OWNER, 'init', [HOUSE]), 'initialized');
as(OWNER, 'fundBankroll', [(10_000n * PLAY).toString()]);
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).bank), 10_000n * PLAY);

// Wager 1: winning commit/reveal. The committed seed must mature before use.
const winId = 'a'.repeat(32);
const winClientSeed = 'b'.repeat(32);
const winSeed = findSeed(winClientSeed, winId, 200, true);
as(HOUSE, 'commitSeedHashes', [[commitFor(winSeed)]]);
const initialQueue = as(OWNER, 'getCommitQueue');
assert.equal(initialQueue.head, '0');
assert.equal(initialQueue.tail, '1');
assert.equal(initialQueue.queued, '1');
assert.equal(initialQueue.currentBlock, '1');
assert.equal(initialQueue.nextMatureAtBlock, '11');
assert.throws(() => as(BOB, 'commitSeedHashes', [[commitFor('8'.repeat(64))]]), /house only/);
assert.throws(() => as(ALICE, 'betToken', [winId, winClientSeed, '200', (10n * PLAY).toString()]), /not mature/);
chain.blockNumber += 10n;
balances.set(ALICE, 100n * PLAY);
approve(ALICE, 100n * PLAY);
const openedWin = as(ALICE, 'betToken', [winId, winClientSeed, '200', (10n * PLAY).toString()]);
assert.equal(openedWin.status, 'pending');
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).reserved), 20n * PLAY);
const settledWin = as(BOB, 'settle', [winId, winSeed]);
assert.equal(settledWin.status, 'won');
assert.equal(BigInt(settledWin.payout), 20n * PLAY);
assert.equal(balances.get(ALICE), 110n * PLAY);
assert.equal(BigInt(as(OWNER, 'getPeriodVolume', ['0', ALICE])), 10n * PLAY);

// Wager 2: losing result; no fee is charged and the whole stake remains in bankroll.
const lossId = 'c'.repeat(32);
const lossClientSeed = 'd'.repeat(32);
const lossSeed = findSeed(lossClientSeed, lossId, 200, false);
as(HOUSE, 'commitSeedHashes', [[commitFor(lossSeed)]]);
chain.blockNumber += 10n;
approve(ALICE, 100n * PLAY);
as(ALICE, 'betToken', [lossId, lossClientSeed, '200', (10n * PLAY).toString()]);
const settledLoss = as(BOB, 'settle', [lossId, lossSeed]);
assert.equal(settledLoss.status, 'lost');
assert.equal(BigInt(settledLoss.payout), 0n);
assert.equal(BigInt(as(OWNER, 'getPeriodVolume', ['0', ALICE])), 20n * PLAY);

// Wager 3: non-reveal fallback pays the fully reserved maximum after the deadline.
const forcedId = 'e'.repeat(32);
const forcedClientSeed = 'f'.repeat(32);
const forcedSeed = '9'.repeat(64);
as(HOUSE, 'commitSeedHashes', [[commitFor(forcedSeed)]]);
chain.blockNumber += 10n;
approve(ALICE, 100n * PLAY);
const openedForced = as(ALICE, 'betToken', [forcedId, forcedClientSeed, '300', (5n * PLAY).toString()]);
assert.throws(() => as(BOB, 'forceSettle', [forcedId]), /deadline has not passed/);
chain.blockTimestamp = BigInt(openedForced.revealDeadline) + 1n;
const forced = as(BOB, 'forceSettle', [forcedId]);
assert.equal(forced.status, 'forced');
assert.equal(BigInt(forced.payout), 15n * PLAY);

// Wager 4: emergency recovery pauses entries and recovers all PLAY above pending reserves, including stray transfers.
const pendingId = '1'.repeat(32);
const pendingClientSeed = '2'.repeat(32);
const pendingSeed = '8'.repeat(64);
as(HOUSE, 'commitSeedHashes', [[commitFor(pendingSeed)]]);
chain.blockNumber += 10n;
approve(BOB, 100n * PLAY);
balances.set(BOB, 100n * PLAY);
const openedPending = as(BOB, 'betToken', [pendingId, pendingClientSeed, '5000', (1n * PLAY).toString()]);
const accountingBefore = JSON.parse(as(OWNER, 'getAccounting'));
// Simulate 7 PLAY sent directly to the contract, outside the tracked bankroll.
const balanceBeforeRecovery = BigInt(token.balanceOf(CONTRACT)) + 7n * PLAY;
balances.set(CONTRACT, balanceBeforeRecovery);
const expectedRecovery = balanceBeforeRecovery - 50n * PLAY;
const ownerBalanceBeforeRecovery = BigInt(token.balanceOf(OWNER));
const recovered = as(OWNER, 'emergencyRecover', [OWNER, PLAY.toString()]);
assert.equal(recovered.paused, true);
assert.equal(BigInt(recovered.reserved), 50n * PLAY);
assert.equal(BigInt(recovered.playRecovered), expectedRecovery);
assert.equal(BigInt(token.balanceOf(CONTRACT)), 50n * PLAY);
assert.equal(BigInt(token.balanceOf(OWNER)), ownerBalanceBeforeRecovery + expectedRecovery);
assert.equal(transfers.at(-1).to, OWNER);
assert.equal(transfers.at(-1).amount, PLAY);
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).reserved), 50n * PLAY);
assert.equal(as(OWNER, 'getPaused'), true);
assert.throws(() => as(ALICE, 'betToken', ['3'.repeat(32), '4'.repeat(32), '200', PLAY.toString()]), /paused/);
// Existing pending liabilities remain settleable while the contract is paused.
chain.blockTimestamp = BigInt(openedPending.revealDeadline) + 1n;
const emergencyForce = as(ALICE, 'forceSettle', [pendingId]);
assert.equal(emergencyForce.status, 'forced');
assert.equal(BigInt(emergencyForce.payout), 50n * PLAY);
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).reserved), 0n);
assert.equal(BigInt(token.balanceOf(CONTRACT)), 0n);

const leaderboard = JSON.parse(as(OWNER, 'leaderboard', ['0', '0', '10']));
assert.equal(leaderboard.period, '0');
assert.equal(leaderboard.rows[0].player, ALICE);
assert.equal(BigInt(leaderboard.rows[0].volume), 25n * PLAY);

// Events prove wagers are recorded by settled volume, and no fee event/path exists.
assert.ok(events.some((event) => event.name === 'WagerVolumeRecorded'));
assert.equal(events.filter((event) => /Fee/i.test(event.name)).length, 0);
assert.equal(accountingBefore.feeBps, '0');
assert.equal(accountingBefore.houseEdgeBps, '0');

// Even with a simulated token deficit, the emergency action must still pause
// and must not attempt to remove the outstanding player liability.
as(OWNER, 'setPaused', [false]);
as(OWNER, 'fundBankroll', [(100n * PLAY).toString()]);
const deficitId = '5'.repeat(32);
const deficitSeed = '6'.repeat(32);
as(HOUSE, 'commitSeedHashes', [[commitFor('7'.repeat(64))]]);
chain.blockNumber += 10n;
approve(BOB, 10n * PLAY);
balances.set(BOB, 10n * PLAY);
as(BOB, 'betToken', [deficitId, deficitSeed, '5000', (1n * PLAY).toString()]);
balances.set(CONTRACT, 49n * PLAY); // below the outstanding 50 PLAY reserve
const deficitEmergency = as(OWNER, 'emergencyRecover', [OWNER, '0']);
assert.equal(deficitEmergency.paused, true);
assert.equal(deficitEmergency.playRecovered, '0');
assert.equal(BigInt(deficitEmergency.reserved), 50n * PLAY);
assert.equal(as(OWNER, 'getPaused'), true);

console.log('PASS: SHA-256, commit maturity, PLAY transferFrom, exact payout reservation, win/loss settlement, 14-day wager volume, forced settlement, emergency pause/recovery, pending-liability protection, and insolvency pause.');