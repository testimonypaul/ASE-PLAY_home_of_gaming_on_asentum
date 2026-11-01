import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsentumClient, AsentumContract, AsentumWallet } from '@asentum/sdk';
import { applyContractEvents } from './lib/event-state.mjs';
import { normalizeSdkKeyHex } from '../backend/lib/address.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RPC_URL = process.env.ASENTUM_RPC_URL || 'https://testnet.asentum.com';
const CONTRACT_ADDRESS = String(process.env.ASEFLIP_CONTRACT_ADDRESS || '').trim();
const KEYSTORE_JSON = String(process.env.ASEFLIP_KEEPER_KEYSTORE_JSON || '').trim();
const START_BLOCK = Number(process.env.ASEFLIP_KEEPER_FROM_BLOCK || '0');
const MAX_LOG_RANGE = Math.min(10_000, Math.max(100, Number(process.env.ASEFLIP_KEEPER_LOG_RANGE || '9000')));
const MAX_PENDING_CHECKS = Math.max(1, Number(process.env.ASEFLIP_KEEPER_MAX_CHECKS || '250'));
const MAX_SETTLEMENTS_PER_RUN = Math.max(1, Number(process.env.ASEFLIP_KEEPER_MAX_SETTLES || '20'));
const STATE_PATH = path.resolve(ROOT, process.env.ASEFLIP_KEEPER_STATE_FILE || '.keeper-state/keeper-state.json');
const CHAIN_ID = 1423n;
const EVENT_NAMES = ['FlipPlayed', 'FlipSettled', 'FlipAutoSettled', 'FlipRefunded'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function required(condition, message) {
  if (!condition) throw new Error(message);
}

function asBigInt(value, name) {
  try { return BigInt(String(value)); }
  catch { throw new Error(`Invalid ${name} returned by the contract or node`); }
}
ogs : (Array.isArray(logs?.logs) ? logs.logs : null);
    required(list, `SDK getEvents(${eventName}) did not return an event array`);
    return list.map((log) => ({ eventName, log }));
  }));
  return groups.flat();
}

async function reconstructPendingEvents(contract, state, finalizedBlock) {
  let fromBlock = Number(state.lastScannedBlock) + 1;
  if (!Number.isSafeInteger(fromBlock) || fromBlock < START_BLOCK) fromBlock = START_BLOCK;

  while (fromBlock <= finalizedBlock) {
    const toBlock = Math.min(finalizedBlock, fromBlock + MAX_LOG_RANGE - 1);
    const logs = await readEventRange(contract, fromBlock, toBlock);
    applyContractEvents(state, logs);
    state.lastScannedBlock = toBlock;
    await saveState(state);
    console.info(JSON.stringify({
      event: 'scan_complete', fromBlock, toBlock, logs: logs.length,
      reconstructedPending: Object.keys(state.pending).length,
    }));
    fromBlock = toBlock + 1;
  }
}

async function main() {
  required(CONTRACT_ADDRESS, 'Missing ASEFLIP_CONTRACT_ADDRESS repository variable.');
  required(KEYSTORE_JSON, 'Missing ASEFLIP_KEEPER_KEYSTORE_JSON repository secret.');
  required(Number.isSafeInteger(START_BLOCK) && START_BLOCK >= 0, 'ASEFLIP_KEEPER_FROM_BLOCK must be a non-negative integer.');

  let keystore;
  try { keystore = JSON.parse(KEYSTORE_JSON); }
  catch { throw new Error('ASEFLIP_KEEPER_KEYSTORE_JSON is not valid JSON.'); }
  required(typeof keystore.secretKeyHex === 'string' && typeof keystore.publicKeyHex === 'string', 'Keeper keystore must contain secretKeyHex and publicKeyHex.');

  const client = new AsentumClient(RPC_URL);
  const actualChainId = await client.getChainId();
  required(BigInt(actualChainId) === CHAIN_ID, `Wrong network: expected Asentum testnet chain ${CHAIN_ID}, got ${actualChainId}. No transactions were sent.`);

  const wallet = AsentumWallet.fromSecretKey(
    client,
    normalizeSdkKeyHex(keystore.secretKeyHex, 'secret key'),
    normalizeSdkKeyHex(keystore.publicKeyHex, 'public key'),
  );
  const contract = new AsentumContract(client, CONTRACT_ADDRESS);
  const signedContract = contract.connect(wallet);

  const [heads, accounting, flips] = await Promise.all([
    client.getHeads(),
    contract.view('getAccounting', [], { blockTag: 'finalized' }),
    contract.view('listFlips', [], { blockTag: 'finalized' }),
  ]);
  required(accounting?.initialized === true, 'Contract is not initialized.');
  required(accounting?.invariantOk === true, 'Contract accounting invariant is not OK. Keeper stopped without sending transactions.');
  const autoSettleBlocks = asBigInt(accounting.autoSettleBlocks, 'autoSettleBlocks');
  required(autoSettleBlocks > 0n, 'Contract auto-settlement is disabled. Keeper will not submit transactions.');
  required(Array.isArray(flips), 'listFlips() did not return an array.');

  const state = await readState();
  const finalizedBlock = Number(heads.finalized);
  const tipBlock = Number(heads.tip);
  required(Number.isSafeInteger(finalizedBlock) && Number.isSafeInteger(tipBlock), 'The node returned invalid chain heights.');