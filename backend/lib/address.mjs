const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GENERATORS = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values) {
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i += 1) {
      if ((top >>> i) & 1) chk ^= BECH32_GENERATORS[i];
    }
  }
  return chk >>> 0;
}

function expandHrp(hrp) {
  const high = [];
  const low = [];
  for (const char of hrp) {
    const code = char.charCodeAt(0);
    high.push(code >>> 5);
    low.push(code & 31);
  }
  return [...high, 0, ...low];
}

function convertBits(data, fromBits, toBits, pad) {
  let accumulator = 0;
  let bits = 0;
  const result = [];
  const maxValue = (1 << toBits) - 1;
  const maxAccumulator = (1 << (fromBits + toBits - 1)) - 1;

  for (const value of data) {
    if (value < 0 || (value >>> fromBits) !== 0) throw new Error('Invalid Bech32 data value.');
    accumulator = ((accumulator << fromBits) | value) & maxAccumulator;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      result.push((accumulator >>> bits) & maxValue);
    }
  }

  if (pad) {
    if (bits > 0) result.push((accumulator << (toBits - bits)) & maxValue);
  } else {
    if (bits >= fromBits) throw new Error('Invalid Bech32 padding.');
    if (((accumulator << (toBits - bits)) & maxValue) !== 0) throw new Error('Non-zero Bech32 padding.');
  }

  return result;
}

/**
 * Convert an Asentum address to the 0x hex representation used by contract msg.sender.
 * Supports an already-normalized 20-byte 0x address or an `ase1` Bech32 address.
 */
export function asentumAddressToHex(address) {
  const input = String(address || '').trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(input)) return input.toLowerCase();
  if (input !== input.toLowerCase() && input !== input.toUpperCase()) {
    throw new Error('Mixed-case Bech32 address is invalid.');
  }

  const normalized = input.toLowerCase();
  const separator = normalized.lastIndexOf('1');
  if (separator < 1 || normalized.slice(0, separator) !== 'ase') {
    throw new Error('Expected an Asentum ase1 address or a 20-byte 0x address.');
  }

  const encoded = normalized.slice(separator + 1);
  if (encoded.length < 6) throw new Error('Asentum address is too short.');
  const data = [...encoded].map((char) => {
    const value = BECH32_CHARSET.indexOf(char);
    if (value < 0) throw new Error('Invalid character in Asentum address.');
    return value;
  });

  if (polymod([...expandHrp('ase'), ...data]) !== 1) {
    throw new Error('Asentum address checksum is invalid.');
  }

  const payload = convertBits(data.slice(0, -6), 5, 8, false);
  if (payload.length !== 20) throw new Error('Asentum address payload is not 20 bytes.');
  return `0x${payload.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function normalizeSdkKeyHex(value, label = 'key') {
  const hex = String(value || '').replace(/^0x/i, '');
  if (!hex || !/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) {
    throw new Error(`Resolver keystore does not contain a valid hex ${label}.`);
  }
  return `0x${hex.toLowerCase()}`;
}
