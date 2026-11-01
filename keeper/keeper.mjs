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
