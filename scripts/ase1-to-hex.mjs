import { asentumAddressToHex } from '../backend/lib/address.mjs';
const address = process.argv[2];
if (!address) {
  console.error('Usage: node scripts/ase1-to-hex.mjs <ase1-address-or-0x-address>');
  process.exit(1);
}
try {
  console.log(asentumAddressToHex(address));
} catch (error) {
  console.error(error.message || error);
  process.exit(1);
}
