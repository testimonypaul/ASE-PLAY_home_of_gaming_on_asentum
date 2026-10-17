import test from 'node:test';
import assert from 'node:assert/strict';
import { asentumAddressToHex, normalizeSdkKeyHex } from '../lib/address.mjs';

const VALID_ASE1 = 'ase1c20jzzhf79dudfj4a0wey64fw506ypavyqu47f';

test('accepts normalized 0x addresses and lowercases them', () => {
  assert.equal(asentumAddressToHex(`0x${'AB'.repeat(20)}`), `0x${'ab'.repeat(20)}`);
});

test('converts a valid Asentum ase1 address to 20-byte hex', () => {
  const result = asentumAddressToHex(VALID_ASE1);
  assert.match(result, /^0x[0-9a-f]{40}$/);
  assert.equal(asentumAddressToHex(result), result);
});

test('rejects bad addresses and invalid Bech32 checksums', () => {
  assert.throws(() => asentumAddressToHex('ase1not-a-real-address'));
  assert.throws(() => asentumAddressToHex('0x1234'));
});

test('normalizes SDK secret/public key hex strings with a 0x prefix', () => {
  assert.equal(normalizeSdkKeyHex('0102FF'), '0x0102ff');
  assert.equal(normalizeSdkKeyHex('0xAABB'), '0xaabb');
  assert.throws(() => normalizeSdkKeyHex('not-hex', 'secret key'));
  assert.throws(() => normalizeSdkKeyHex('123', 'public key'));
});
