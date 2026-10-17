import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveCrashResult, formatMultiplierHundredths } from '../lib/crash-result.mjs';

const ZERO_256 = '0'.repeat(64);
const NEAR_ONE_256 = 'f'.repeat(64);

test('minimum entropy maps to 0.98x and loses against the minimum target', () => {
  const result = deriveCrashResult(ZERO_256, '105');
  assert.equal(result.rollMultiplierHundredths, '98');
  assert.equal(result.won, false);
});

test('entropy near one produces a capped display result and wins valid targets', () => {
  const result = deriveCrashResult(NEAR_ONE_256, '5000');
  assert.equal(result.rollMultiplierHundredths, '100000');
  assert.equal(result.won, true);
});

test('target range is validated', () => {
  assert.throws(() => deriveCrashResult(ZERO_256, '100'), /outside/);
  assert.throws(() => deriveCrashResult(ZERO_256, '5001'), /outside/);
});

test('multiplier formatting is exact in hundredths', () => {
  assert.equal(formatMultiplierHundredths('105'), '1.05');
  assert.equal(formatMultiplierHundredths('200'), '2.00');
  assert.equal(formatMultiplierHundredths('5000'), '50.00');
});
