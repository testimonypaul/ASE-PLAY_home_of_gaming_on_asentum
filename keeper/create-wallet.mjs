import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsentumClient, AsentumWallet } from '@asentum/sdk';
import { normalizeSdkKeyHex } from '../backend/lib/address.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(DIR, 'data');
const KEYSTORE_PATH = path.join(DATA_DIR, 'keeper-keystore.json');
const RPC_URL = process.env.ASENTUM_RPC_URL || 'https://testnet.asentum.com';

await mkdir(DATA_DIR, { recursive: true });
const client = new AsentumClient(RPC_URL);
const wallet = AsentumWallet.create(client);
const keystore = {
  walletAddress: String(wallet.address),
  secretKeyHex: normalizeSdkKeyHex(wallet.secretKeyHex, 'secret key'),
  publicKeyHex: normalizeSdkKeyHex(wallet.publicKeyHex, 'public key'),
  createdAt: new Date().toISOString(),
};

await writeFile(KEYSTORE_PATH, `${JSON.stringify(keystore, null, 2)}\n`, {
  flag: 'wx',
  mode: 0o600,
});

console.log('Keeper wallet created.');
console.log('Wallet address:', keystore.walletAddress);
console.log('Keystore saved locally to:', KEYSTORE_PATH);
console.log('The private key was not printed. Keep the JSON file private and never commit it.');
