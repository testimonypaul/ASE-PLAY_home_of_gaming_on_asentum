import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE = await readFile(path.join(ROOT, 'ase-flip.js'), 'utf8');

const CONTRACT = '0x' + 'aa'.repeat(20);
const OWNER = '0x' + '11'.repeat(20);
const RESOLVER = '0x' + '22'.repeat(20);
const ALICE = '0x' + '33'.repeat(20);
const BOB = '0x' + '44'.repeat(20);
const UNIT = 10n ** 18n;
const MAX_ASE_PAYOUT = 1000n * UNIT;

const storageMap = new Map();
const events = [];
const transfers = [];
const msg = { sender: OWNER, value: 0n, contractAddress: CONTRACT };
const chain = { blockNumber: 100n, blockTimestamp: 1_800_000_000_000n, chainId: 1423n };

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
  transfer(to, amount) { transfers.push({ to: String(to).toLowerCase(), amount: BigInt(amount) }); },
  emit(name, data) { events.push({ name, data }); },
};
const contract = vm.runInNewContext(SOURCE, context, { filename: 'ase-flip.js' });

function as(sender, method, args = [], value = 0n) {
  msg.sender = String(sender).toLowerCase();
  msg.value = BigInt(value);
  return contract[method](...args);
}

assert.equal(as(OWNER, 'init', [RESOLVER]), 'initialized');

const initialConfig = as(OWNER, 'getCustomConfig');
assert.equal(BigInt(initialConfig.maxGrossPayoutWei), MAX_ASE_PAYOUT);

const initialAccounting = as(OWNER, 'getAccounting');
assert.equal(BigInt(initialAccounting.maxGrossPayoutWei), MAX_ASE_PAYOUT);
assert.equal(BigInt(initialAccounting.hardMaxGrossPayoutWei), MAX_ASE_PAYOUT);

assert.throws(
  () => as(OWNER, 'setMaxGrossPayout', [(MAX_ASE_PAYOUT + UNIT).toString()]),
  /max gross payout must be between 1 wei and 1,000 ASE/
);
assert.throws(
  () => as(ALICE, 'setMaxGrossPayout', [MAX_ASE_PAYOUT.toString()]),
  /owner only/
);
assert.equal(as(OWNER, 'setMaxGrossPayout', [MAX_ASE_PAYOUT.toString()]), MAX_ASE_PAYOUT.toString());

// Fund the mock bankroll so a maximum-size payout can be safely reserved.
as(OWNER, 'fundBankroll', [], 2_000n * UNIT);

// Preset configuration must respect the cap on both creation and update.
const presetId = as(OWNER, 'createFlip', [
  'Maximum payout test',
  (20n * UNIT).toString(),
  '5000',
  '200',
  '100',
  'a'.repeat(64),
]);
assert.ok(presetId);
assert.throws(
  () => as(OWNER, 'createFlip', [
    'Over-cap preset',
    (20n * UNIT).toString(),
    '5005',
    '200',
    '100',
    'b'.repeat(64),
  ]),
  /stake\*multiplier exceeds max gross payout/
);
assert.equal(
  as(OWNER, 'updateFlip', [presetId, (20n * UNIT).toString(), '5000', '200', '100']).multiplierHundredths,
  '5000'
);
assert.throws(
  () => as(OWNER, 'updateFlip', [presetId, (20n * UNIT).toString(), '5005', '200', '100']),
  /stake\*multiplier exceeds max gross payout/
);

// Expand only the custom multiplier range to prove the payout ceiling is
// independently enforced by _openPlay, not merely by the current UI range.
as(OWNER, 'setCustomConfig', [
  (2_500_000_000_000_000_000n).toString(),
  (200n * UNIT).toString(),
  '101',
  '10000',
  '200',
  '100',
]);

const overCapId = 'c'.repeat(32);
assert.throws(
  () => as(ALICE, 'playCustom', [
    overCapId,
    'player-seed-over-cap',
    '5010',
    '195',
  ], 20n * UNIT),
  /payout exceeds the max gross payout/
);

// Exactly 1,000 ASE remains allowed.
const maxCapId = 'd'.repeat(32);
const opened = as(ALICE, 'playCustom', [
  maxCapId,
  'player-seed-at-cap',
  '5000',
  '196',
], 20n * UNIT);
assert.equal(opened.status, 'pending');
const pending = as(BOB, 'getPlay', ['1', maxCapId]);
assert.equal(BigInt(pending.maxPayoutWei), MAX_ASE_PAYOUT);
assert.equal(BigInt(as(OWNER, 'getAccounting').reservedPayoutWei), MAX_ASE_PAYOUT);

// The cap remains visible to clients and is emitted when it is changed.
assert.ok(events.some((event) => event.name === 'MaxGrossPayoutChanged'));
assert.equal(transfers.length, 0);

console.log('PASS: 1,000 ASE default gross payout cap, owner setter ceiling, preset creation/update limits, custom wager cap and exact-cap acceptance.');
