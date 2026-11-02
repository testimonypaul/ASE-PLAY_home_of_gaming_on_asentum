import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsentumClient, AsentumContract, AsentumWallet } from '@asentum/sdk';
import { applyContractEvents } from './lib/event-state.mjs';
import { normalizeSdkKeyHex } from '../backend/lib/address.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RPC = process.env.ASENTUM_RPC_URL || 'https://testnet.asentum.com';
const ADDRESS = String(process.env.ASEFLIP_CONTRACT_ADDRESS || '').trim();
const KEY_JSON = String(process.env.ASEFLIP_KEEPER_KEYSTORE_JSON || '').trim();
const FROM_BLOCK = Number(process.env.ASEFLIP_KEEPER_FROM_BLOCK || '0');
const RANGE = Math.min(2000, Math.max(100, Number(process.env.ASEFLIP_KEEPER_LOG_RANGE || '1000')));
const CHECK_LIMIT = Math.max(1, Number(process.env.ASEFLIP_KEEPER_MAX_CHECKS || '250'));
const SETTLE_LIMIT = Math.max(1, Number(process.env.ASEFLIP_KEEPER_MAX_SETTLES || '20'));
const STATE_FILE = path.resolve(ROOT, process.env.ASEFLIP_KEEPER_STATE_FILE || '.keeper-state/keeper-state.json');
const EVENTS = ['FlipPlayed', 'FlipSettled', 'FlipAutoSettled', 'FlipRefunded'];

function assert(ok, message) { if (!ok) throw new Error(message); }

const RETRYABLE = /\\b(429|500|502|503|504)\\b|ECONNRESET|ETIMEDOUT|ECONNREFUSED|fetch failed|network|operation was aborted/i;
const MIN_EVENT_RANGE = 100;

function isRetryableRpcError(error) {
  return RETRYABLE.test(String(error?.message || error));
}

async function withRetry(fn, { stage = 'rpc', tries = 6, baseMs = 1000 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= tries || !isRetryableRpcError(error)) throw error;
      const wait = baseMs * (2 ** (attempt - 1)) + Math.floor(Math.random() * 500);
      console.warn(JSON.stringify({
        event: 'rpc_retry', stage, attempt, wait,
        message: String(error?.message || error).slice(0, 160),
      }));
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

function big(value, label) {
  try { return BigInt(String(value)); }
  catch { throw new Error('Invalid ' + label + ' returned by chain'); }
}
async function readState() {
  await mkdir(path.dirname(STATE_FILE), { recursive: true });
  try {
    const state = JSON.parse(await readFile(STATE_FILE, 'utf8'));
    assert(state.version === 1 && state.pending && typeof state.pending === 'object', 'Keeper state format is invalid; inspect and back it up.');
    assert(state.contractAddress === ADDRESS, 'Keeper state belongs to a different contract. No transactions sent.');
    return state;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { version: 1, contractAddress: ADDRESS, lastScannedBlock: FROM_BLOCK - 1, pending: {}, cursor: '' };
  }
}
async function saveState(state) {
  const temp = STATE_FILE + '.' + process.pid + '.tmp';
  await writeFile(temp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  await rename(temp, STATE_FILE);
}
async function scanRange(contract, fromBlock, toBlock) {
  const events = [];
  // Query one event type at a time. If a gateway repeatedly rejects a range,
  // split it and retry the smaller ranges without advancing the checkpoint.
  for (const name of EVENTS) {
    console.info(JSON.stringify({ event: 'event_scan_start', name, fromBlock, toBlock }));
    try {
      const result = await withRetry(
        () => contract.getEvents(name, { fromBlock, toBlock }),
        { stage: 'getEvents:' + name },
      );
      const logs = Array.isArray(result) ? result : result && Array.isArray(result.logs) ? result.logs : null;
      assert(logs, 'SDK did not return an event array for ' + name);
      events.push(...logs.map((log) => ({ eventName: name, log })));
      console.info(JSON.stringify({ event: 'event_scan_ok', name, fromBlock, toBlock, count: logs.length }));
    } catch (error) {
      console.error(JSON.stringify({
        event: 'event_scan_failed', name, fromBlock, toBlock,
        message: String(error?.message || error).slice(0, 300),
      }));
      if (isRetryableRpcError(error) && toBlock - fromBlock + 1 > MIN_EVENT_RANGE) {
        const mid = Math.floor((fromBlock + toBlock) / 2);
        console.warn(JSON.stringify({ event: 'event_scan_split', name, fromBlock, toBlock, mid }));
        const left = await scanSingleEventRange(contract, name, fromBlock, mid);
        const right = await scanSingleEventRange(contract, name, mid + 1, toBlock);
        events.push(...left, ...right);
        continue;
      }
      throw error;
    }
  }
  return events;
}

async function scanSingleEventRange(contract, name, fromBlock, toBlock) {
  try {
    const result = await withRetry(
      () => contract.getEvents(name, { fromBlock, toBlock }),
      { stage: 'getEvents:' + name },
    );
    const logs = Array.isArray(result) ? result : result && Array.isArray(result.logs) ? result.logs : null;
    assert(logs, 'SDK did not return an event array for ' + name);
    console.info(JSON.stringify({ event: 'event_scan_ok', name, fromBlock, toBlock, count: logs.length }));
    return logs.map((log) => ({ eventName: name, log }));
  } catch (error) {
    if (isRetryableRpcError(error) && toBlock - fromBlock + 1 > MIN_EVENT_RANGE) {
      const mid = Math.floor((fromBlock + toBlock) / 2);
      console.warn(JSON.stringify({ event: 'event_scan_split', name, fromBlock, toBlock, mid }));
      return [
        ...await scanSingleEventRange(contract, name, fromBlock, mid),
        ...await scanSingleEventRange(contract, name, mid + 1, toBlock),
      ];
    }
    throw error;
  }
}
async function scanHistory(contract, state, finalized) {
  let from = Number(state.lastScannedBlock) + 1;
  if (!Number.isSafeInteger(from) || from < FROM_BLOCK) from = FROM_BLOCK;
  while (from <= finalized) {
    const to = Math.min(finalized, from + RANGE - 1);
    let events;
    try {
      events = await scanRange(contract, from, to);
    } catch (error) {
      if (!isRetryableRpcError(error)) throw error;
      await saveState(state);
      console.warn(JSON.stringify({
        event: 'temporary_rpc_outage_deferred',
        from, to, lastScannedBlock: state.lastScannedBlock,
        message: String(error?.message || error).slice(0, 200),
      }));
      return false;
    }
    applyContractEvents(state, events);
    state.lastScannedBlock = to;
    await saveState(state);
    console.info(JSON.stringify({ event: 'scan', from, to, eventCount: events.length, pending: Object.keys(state.pending).length }));
    from = to + 1;
  }
  return true;
}
async function main() {
  assert(ADDRESS, 'Missing ASEFLIP_CONTRACT_ADDRESS repository variable.');
  assert(KEY_JSON, 'Missing ASEFLIP_KEEPER_KEYSTORE_JSON repository secret.');
  assert(Number.isSafeInteger(FROM_BLOCK) && FROM_BLOCK >= 0, 'ASEFLIP_KEEPER_FROM_BLOCK must be a non-negative integer.');
  let keys;
  try { keys = JSON.parse(KEY_JSON); } catch { throw new Error('Keeper keystore secret is not valid JSON.'); }
  assert(typeof keys.secretKeyHex === 'string' && typeof keys.publicKeyHex === 'string', 'Keeper keystore needs secretKeyHex and publicKeyHex.');

  // GitHub-hosted runners can see transient RPC/network blips. The SDK supports
  // built-in retries for network errors, 429s and 5xx responses.
  const client = new AsentumClient(RPC, { retries: 5, requestTimeoutMs: 60000 });
  console.info(JSON.stringify({ event: 'rpc_connect_start', rpc: RPC, requestTimeoutMs: 60000, retries: 5 }));
  let chainId;
  try {
    chainId = await client.getChainId();
    console.info(JSON.stringify({ event: 'rpc_chain_connected', chainId: String(chainId) }));
  } catch (error) {
    console.error(JSON.stringify({
      event: 'rpc_connection_failed',
      stage: 'getChainId',
      name: error?.name || 'Error',
      code: error?.code || null,
      message: String(error?.message || error).slice(0, 300),
    }));
    throw error;
  }
  assert(BigInt(chainId) === 1423n, 'Wrong network: expected Asentum testnet chain 1423; no transactions sent.');
  const wallet = AsentumWallet.fromSecretKey(
    client,
    normalizeSdkKeyHex(keys.secretKeyHex, 'secret key'),
    normalizeSdkKeyHex(keys.publicKeyHex, 'public key'),
  );
  const contract = new AsentumContract(client, ADDRESS);
  const signed = contract.connect(wallet);
  // Keep finalized-state reads sequential: sending three RPC requests at once
  // can overload a gateway that is already returning intermittent 502s.
  async function readRpcStage(stage, request) {
    console.info(JSON.stringify({ event: 'rpc_read_start', stage }));
    try {
      const value = await withRetry(request, { stage });
      console.info(JSON.stringify({ event: 'rpc_read_ok', stage }));
      return value;
    } catch (error) {
      console.error(JSON.stringify({
        event: 'rpc_read_failed',
        stage,
        name: error?.name || 'Error',
        code: error?.code || null,
        message: String(error?.message || error).slice(0, 300),
      }));
      throw error;
    }
  }
  const heads = await readRpcStage('getHeads', () => client.getHeads());
  const accounting = await readRpcStage('getAccounting', () =>
    contract.view('getAccounting', [], { blockTag: 'finalized' }));
  const flips = await readRpcStage('listFlips', () =>
    contract.view('listFlips', [], { blockTag: 'finalized' }));
  assert(accounting && accounting.initialized === true, 'Contract is not initialized.');
  assert(accounting.invariantOk === true, 'Accounting invariant is not OK; keeper stopped without sending.');
  assert(big(accounting.autoSettleBlocks, 'autoSettleBlocks') > 0n, 'Auto-settlement is disabled in the contract.');
  assert(Array.isArray(flips), 'listFlips() did not return an array.');
  const finalized = Number(heads.finalized);
  assert(Number.isSafeInteger(finalized), 'Invalid finalized block height.');
  const state = await readState();
  const historyComplete = await scanHistory(contract, state, finalized);
  if (!historyComplete) {
    console.warn(JSON.stringify({ event: 'keeper_deferred', reason: 'temporary_rpc_outage', dryRun: process.env.ASEFLIP_KEEPER_DRY_RUN !== 'false' }));
    return;
  }

  const chainPending = flips.reduce((sum, flip) => sum + big(flip.pendingCount || 0, 'pendingCount'), 0n);
  const eventPending = BigInt(Object.keys(state.pending).length);
  console.info(JSON.stringify({
    event: 'backlog_check', chainId: String(chainId), contract: ADDRESS, keeper: wallet.address,
    finalizedBlock: finalized, chainPending: String(chainPending), eventPending: String(eventPending),
    reservedPayoutWei: String(accounting.reservedPayoutWei),
  }));
  assert(chainPending === eventPending,
    'Safety stop: event scan reconstructed ' + eventPending + ' pending plays but listFlips() reports ' + chainPending + '. Check FROM_BLOCK/event decoding. No settlements sent.');

  const keysInOrder = Object.keys(state.pending).sort();
  let ordered = keysInOrder;
  if (state.cursor && ordered.length) {
    const i = ordered.findIndex((key) => key > state.cursor);
    const split = i < 0 ? 0 : i;
    ordered = ordered.slice(split).concat(ordered.slice(0, split));
  }
  let checked = 0;
  let submitted = 0;
  let confirmed = 0;
  for (const key of ordered.slice(0, CHECK_LIMIT)) {
    const item = state.pending[key];
    if (!item) continue;
    checked += 1;
    state.cursor = key;
    await saveState(state);
    const play = await withRetry(() => contract.view('getPlay', [item.flipId, item.playId]), { stage: 'getPlay:' + key });
    if (!play || play.status === 'settled' || play.status === 'refunded') {
      delete state.pending[key];
      await saveState(state);
      continue;
    }
    if (play.status !== 'pending') continue;
    const eligibleAt = big(play.autoSettleAtBlock || item.autoSettleAtBlock, 'autoSettleAtBlock');
    if (eligibleAt <= 0n || BigInt(finalized) < eligibleAt) continue;

    if (process.env.ASEFLIP_KEEPER_DRY_RUN !== 'false') {
      console.info(JSON.stringify({ event: 'dry_run_eligible', key, autoSettleAtBlock: String(eligibleAt) }));
      continue;
    }
    if (item.txHash) {
      const receipt = await withRetry(() => client.getReceipt(item.txHash, { finalizedOnly: true }), { stage: 'getReceipt:' + key });
      if (!receipt) continue;
      if (receipt.success !== true) {
        console.warn(JSON.stringify({ event: 'prior_settlement_failed', key, txHash: item.txHash }));
        item.txHash = null;
        item.submittedAt = null;
        await saveState(state);
        continue;
      }
      const after = await withRetry(() => contract.view('getPlay', [item.flipId, item.playId]), { stage: 'getPlayAfter:' + key });
      if (after && (after.status === 'settled' || after.status === 'refunded')) {
        delete state.pending[key];
        confirmed += 1;
        await saveState(state);
      }
      continue;
    }
    if (submitted >= SETTLE_LIMIT) break;
    try {
      const tx = await signed.send('settleAuto', [item.flipId, item.playId]);
      assert(tx && typeof tx.hash === 'string' && tx.hash.length > 0, 'SDK returned no settlement transaction hash.');
      item.txHash = tx.hash;
      item.submittedAt = new Date().toISOString();
      await saveState(state);
      submitted += 1;
      console.info(JSON.stringify({ event: 'settlement_submitted', key, txHash: tx.hash }));
      const receipt = await tx.wait({ until: 'final', timeoutMs: 90000, throwOnFailure: true });
      assert(receipt && receipt.success === true, 'Settlement receipt was not successful.');
      const after = await contract.view('getPlay', [item.flipId, item.playId]);
      if (after && (after.status === 'settled' || after.status === 'refunded')) {
        delete state.pending[key];
        confirmed += 1;
        console.info(JSON.stringify({ event: 'settlement_confirmed', key, txHash: tx.hash, status: after.status }));
      } else {
        console.warn(JSON.stringify({ event: 'receipt_final_but_still_pending', key, txHash: tx.hash }));
      }
      await saveState(state);
    } catch (error) {
      console.warn(JSON.stringify({ event: 'settlement_error', key, txHash: item.txHash || null, message: String(error.message || error).slice(0, 200) }));
      await saveState(state);
    }
  }
  console.info(JSON.stringify({
    event: 'keeper_complete', checked, submitted, confirmed,
    stillTracked: Object.keys(state.pending).length,
  }));
}
main().catch((error) => {
  console.error('ASEFlip keeper stopped:', error.message || error);
  process.exitCode = 1;
});
