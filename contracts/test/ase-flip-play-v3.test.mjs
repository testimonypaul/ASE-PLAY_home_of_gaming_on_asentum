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

// Initialise and fund a 2,000,000 PLAY test bankroll.
balances.set(OWNER, 2_100_000n * PLAY);
approve(OWNER, 2_000_000n * PLAY);
assert.equal(as(OWNER, 'init', [HOUSE]), 'initialized');
assert.throws(() => as(OWNER, 'setHouse', [CONTRACT]), /game contract/);
assert.throws(() => as(OWNER, 'setHouse', ['0x' + '00'.repeat(20)]), /zero address/);
as(OWNER, 'fundBankroll', [(2_000_000n * PLAY).toString()]);
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).bank), 2_000_000n * PLAY);
const playConfig = JSON.parse(as(OWNER, 'getConfig'));
assert.equal(BigInt(playConfig.minimumHolding), 5_000n * PLAY);
assert.equal(BigInt(playConfig.minStake), 500n * PLAY);
assert.equal(BigInt(playConfig.maxStake), 10_000n * PLAY);
assert.equal(BigInt(playConfig.maxGrossPayout), 50_000n * PLAY);
assert.deepEqual(Array.from(playConfig.allowedMultipliersHundredths), ['150', '200', '250', '300', '450', '500']);

// The 5,000 PLAY holding requirement is checked on-chain before the wager transfer.
balances.set(BOB, 4_999n * PLAY);
approve(BOB, 10_000n * PLAY);
assert.throws(() => as(BOB, 'betToken', ['9'.repeat(32), 'a'.repeat(32), '200', (500n * PLAY).toString()]), /at least 5,000 PLAY/);
balances.set(ALICE, 20_000n * PLAY);
approve(ALICE, 20_000n * PLAY);

// Validate the amount and exact multiplier allow-list before consuming a seed.
assert.throws(() => as(ALICE, 'betToken', ['8'.repeat(32), 'a'.repeat(32), '200', (499n * PLAY).toString()]), /between 500 and 10,000 PLAY/);
assert.throws(() => as(ALICE, 'betToken', ['7'.repeat(32), 'a'.repeat(32), '200', (10_001n * PLAY).toString()]), /between 500 and 10,000 PLAY/);
assert.throws(() => as(ALICE, 'betToken', ['6'.repeat(32), 'a'.repeat(32), '350', (500n * PLAY).toString()]), /one of 1.5x, 2x, 2.5x, 3x, 4.5x or 5x/);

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
assert.throws(() => as(ALICE, 'betToken', [winId, winClientSeed, '200', (500n * PLAY).toString()]), /not mature/);
chain.blockNumber += 10n;
const openedWin = as(ALICE, 'betToken', [winId, winClientSeed, '200', (500n * PLAY).toString()]);
assert.equal(openedWin.status, 'pending');
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).reserved), 1000n * PLAY);
assert.equal(storageMap.get('commit:0'), undefined);
assert.equal(storageMap.get('commitBlock:0'), undefined);
const settledWin = as(BOB, 'settle', [winId, winSeed]);
assert.equal(settledWin.status, 'won');
assert.equal(BigInt(settledWin.payout), 1000n * PLAY);
assert.equal(balances.get(ALICE), 20_500n * PLAY);
assert.equal(BigInt(as(OWNER, 'getPeriodVolume', ['0', ALICE])), 500n * PLAY);

// Wager 2: losing result; no fee is charged and the whole stake remains in bankroll.
const lossId = 'c'.repeat(32);
const lossClientSeed = 'd'.repeat(32);
const lossSeed = findSeed(lossClientSeed, lossId, 200, false);
as(HOUSE, 'commitSeedHashes', [[commitFor(lossSeed)]]);
chain.blockNumber += 10n;
approve(ALICE, 20_000n * PLAY);
as(ALICE, 'betToken', [lossId, lossClientSeed, '200', (500n * PLAY).toString()]);
const settledLoss = as(BOB, 'settle', [lossId, lossSeed]);
assert.equal(settledLoss.status, 'lost');
assert.equal(BigInt(settledLoss.payout), 0n);
assert.equal(BigInt(as(OWNER, 'getPeriodVolume', ['0', ALICE])), 1000n * PLAY);

// Wager 3: non-reveal fallback pays the fully reserved maximum after the deadline.
const forcedId = 'e'.repeat(32);
const forcedClientSeed = 'f'.repeat(32);
const forcedSeed = '9'.repeat(64);
as(HOUSE, 'commitSeedHashes', [[commitFor(forcedSeed)]]);
chain.blockNumber += 10n;
approve(ALICE, 20_000n * PLAY);
const openedForced = as(ALICE, 'betToken', [forcedId, forcedClientSeed, '300', (500n * PLAY).toString()]);
assert.throws(() => as(BOB, 'forceSettle', [forcedId]), /deadline has not passed/);
chain.blockTimestamp = BigInt(openedForced.revealDeadline) + 1n;
const forced = as(BOB, 'forceSettle', [forcedId]);
assert.equal(forced.status, 'forced');
assert.equal(BigInt(forced.payout), 1500n * PLAY);

// Wager 4: emergency recovery pauses entries and recovers all PLAY above pending reserves, including stray transfers.
const pendingId = '1'.repeat(32);
const pendingClientSeed = '2'.repeat(32);
const pendingSeed = '8'.repeat(64);
as(HOUSE, 'commitSeedHashes', [[commitFor(pendingSeed)]]);
chain.blockNumber += 10n;
approve(BOB, 20_000n * PLAY);
balances.set(BOB, 20_000n * PLAY);
const openedPending = as(BOB, 'betToken', [pendingId, pendingClientSeed, '500', (500n * PLAY).toString()]);
const accountingBefore = JSON.parse(as(OWNER, 'getAccounting'));
// Simulate 7 PLAY sent directly to the contract, outside the tracked bankroll.
const balanceBeforeRecovery = BigInt(token.balanceOf(CONTRACT)) + 7n * PLAY;
balances.set(CONTRACT, balanceBeforeRecovery);
const donationAccounting = JSON.parse(as(ALICE, 'getAccounting'));
assert.equal(BigInt(donationAccounting.actualBalance), balanceBeforeRecovery);
assert.equal(BigInt(donationAccounting.trackedBank), BigInt(accountingBefore.trackedBank));
assert.equal(as(BOB, 'syncBankroll'), balanceBeforeRecovery.toString());
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).trackedBank), balanceBeforeRecovery);
const expectedRecovery = balanceBeforeRecovery - 2500n * PLAY;
const ownerBalanceBeforeRecovery = BigInt(token.balanceOf(OWNER));
const recovered = as(OWNER, 'emergencyRecover', [OWNER, PLAY.toString()]);
assert.equal(recovered.paused, true);
assert.equal(BigInt(recovered.reserved), 2500n * PLAY);
assert.equal(BigInt(recovered.playRecovered), expectedRecovery);
assert.equal(BigInt(token.balanceOf(CONTRACT)), 2500n * PLAY);
assert.equal(BigInt(token.balanceOf(OWNER)), ownerBalanceBeforeRecovery + expectedRecovery);
assert.equal(transfers.at(-1).to, OWNER);
assert.equal(transfers.at(-1).amount, PLAY);
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).reserved), 2500n * PLAY);
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).bank), 2500n * PLAY);
assert.equal(as(OWNER, 'getPaused'), true);
assert.throws(() => as(ALICE, 'betToken', ['3'.repeat(32), '4'.repeat(32), '200', PLAY.toString()]), /paused/);
// Existing pending liabilities remain settleable while the contract is paused.
chain.blockTimestamp = BigInt(openedPending.revealDeadline) + 1n;
const emergencyForce = as(ALICE, 'forceSettle', [pendingId]);
assert.equal(emergencyForce.status, 'forced');
assert.equal(BigInt(emergencyForce.payout), 2500n * PLAY);
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).reserved), 0n);
assert.equal(BigInt(token.balanceOf(CONTRACT)), 0n);

const leaderboard = JSON.parse(as(OWNER, 'leaderboard', ['0', '0', '10']));
assert.equal(leaderboard.period, '0');
assert.equal(leaderboard.rows[0].player, ALICE);
assert.equal(BigInt(leaderboard.rows[0].volume), 1500n * PLAY);

// Events prove wagers are recorded by settled volume, and no fee event/path exists.
assert.ok(events.some((event) => event.name === 'WagerVolumeRecorded'));
assert.equal(events.filter((event) => /Fee/i.test(event.name)).length, 0);
assert.equal(accountingBefore.feeBps, '0');
assert.equal(accountingBefore.houseEdgeBps, '0');

// Even with a simulated token deficit, the emergency action must still pause
// and must not attempt to remove the outstanding player liability.
as(OWNER, 'setPaused', [false]);
approve(OWNER, 2500n * PLAY);
as(OWNER, 'fundBankroll', [(2500n * PLAY).toString()]);
const deficitId = '5'.repeat(32);
const deficitSeed = '6'.repeat(32);
as(HOUSE, 'commitSeedHashes', [[commitFor('7'.repeat(64))]]);
chain.blockNumber += 10n;
approve(BOB, 10_000n * PLAY);
balances.set(BOB, 10_000n * PLAY);
const openedDeficit = as(BOB, 'betToken', [deficitId, deficitSeed, '500', (500n * PLAY).toString()]);

// A balance that is below the stale tracked value but still covers current
// reserves must not be treated as enough to accept a new maximum payout.
balances.set(CONTRACT, 2600n * PLAY);
const mismatch = JSON.parse(as(OWNER, 'getAccounting'));
assert.equal(BigInt(mismatch.actualBalance), 2600n * PLAY);
assert.equal(BigInt(mismatch.trackedBank), 3000n * PLAY);
assert.equal(as(ALICE, 'syncBankroll'), (2600n * PLAY).toString());
assert.equal(BigInt(JSON.parse(as(OWNER, 'getAccounting')).trackedBank), 2600n * PLAY);
as(HOUSE, 'commitSeedHashes', [[commitFor('e'.repeat(64))]]);
chain.blockNumber += 10n;
approve(ALICE, 500n * PLAY);
const aliceBeforeRejectedBet = BigInt(token.balanceOf(ALICE));
assert.throws(() => as(ALICE, 'betToken', ['9'.repeat(32), 'a'.repeat(32), '150', (500n * PLAY).toString()]), /PLAY bankroll cannot cover this maximum payout/);
assert.equal(BigInt(token.balanceOf(ALICE)), aliceBeforeRejectedBet);

const mismatchRecovery = as(OWNER, 'emergencyRecover', [OWNER, '0']);
assert.equal(mismatchRecovery.paused, true);
assert.equal(BigInt(mismatchRecovery.playRecovered), 100n * PLAY);
assert.equal(BigInt(token.balanceOf(CONTRACT)), 2500n * PLAY);

// Even with a one-base-unit deficit against the pending reserve, recovery
// cannot sweep anything and accounting cannot be synced until recapitalized.
balances.set(CONTRACT, 2499n * PLAY);
assert.throws(() => as(BOB, 'syncBankroll'), /below outstanding player reserves/);
const deficitEmergency = as(OWNER, 'emergencyRecover', [OWNER, '0']);
assert.equal(deficitEmergency.paused, true);
assert.equal(deficitEmergency.playRecovered, '0');
assert.equal(BigInt(deficitEmergency.reserved), 2500n * PLAY);
assert.equal(as(OWNER, 'getPaused'), true);
assert.equal(JSON.parse(as(OWNER, 'getAccounting')).accountingInvariantOk, false);

// A one-PLAY top-up repairs the backing shortfall; the pending player can
// then claim the full protected maximum through force settlement.
approve(OWNER, PLAY);
as(OWNER, 'fundBankroll', [PLAY.toString()]);
assert.equal(JSON.parse(as(OWNER, 'getAccounting')).accountingInvariantOk, true);
chain.blockTimestamp = BigInt(openedDeficit.revealDeadline) + 1n;
const repairedSettlement = as(ALICE, 'forceSettle', [deficitId]);
assert.equal(repairedSettlement.status, 'forced');
assert.equal(BigInt(repairedSettlement.payout), 2500n * PLAY);
assert.equal(BigInt(token.balanceOf(CONTRACT)), 0n);

console.log('PASS: SHA-256, 5,000 PLAY wallet-hold gate, 500..10,000 PLAY stake bounds, exact multiplier allow-list, 50,000 PLAY payout cap, commit maturity, token transferFrom, fair no-fee settlement, 14-day volume leaderboard, force settlement, emergency pause/recovery and pending-liability protection.');