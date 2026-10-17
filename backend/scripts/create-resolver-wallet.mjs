import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsentumClient, AsentumWallet } from '@asentum/sdk';
import dotenv from 'dotenv';
import { asentumAddressToHex, normalizeSdkKeyHex } from '../lib/address.mjs';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env') });

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(scriptDir, '..');
const dataDir = path.join(backendDir, 'data');
const keystorePath = path.join(dataDir, 'resolver-keystore.json');
const rpc = process.env.ASENTUM_RPC_URL || 'https://testnet.asentum.com';

await mkdir(dataDir, { recursive: true });

const client = new AsentumClient(rpc);
const wallet = AsentumWallet.create(client);
const walletAddress = String(wallet.address || '');
const addressHex = asentumAddressToHex(walletAddress);
// The published @asentum/sdk@0.1.0 exports both keys as hex strings.
// Persist both because AsentumWallet.fromSecretKey(client, secretKeyHex, publicKeyHex)
// requires both values. Never print either key.
const secretKeyHex = normalizeSdkKeyHex(wallet.secretKeyHex, 'secret key');
const publicKeyHex = normalizeSdkKeyHex(wallet.publicKeyHex, 'public key');

const keystore = {
  walletAddress,
  addressHex,
  secretKeyHex,
  publicKeyHex,
  createdAt: new Date().toISOString(),
};

try {
  await writeFile(keystorePath, `${JSON.stringify(keystore, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
} catch (error) {
  if (error?.code === 'EEXIST') {
    console.error(`Refusing to overwrite existing resolver key: ${keystorePath}`);
    console.error('Back up the existing key securely before considering a replacement.');
    process.exitCode = 1;
  } else {
    throw error;
  }
}

if (!process.exitCode) {
  console.log('Resolver wallet created and saved to backend/data/resolver-keystore.json.');
  console.log('Resolver wallet address:', walletAddress);
  console.log('Resolver 0x address for contract init:', addressHex);
  console.log('Fund this address with a small amount of testnet ASE for settlement gas.');
  console.log('NEVER upload or commit the keystore file. The secret key was not printed.');
}
