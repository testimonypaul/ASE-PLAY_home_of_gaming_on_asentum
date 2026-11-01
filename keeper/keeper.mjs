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
  required(Number.isSafeInteger(finalizedBlock) && Number.isSafeInteger(tipBlock), 'The node returned invalid chain heights.');izedBlock) && Number.isSafeInteger(tipBlock), 'The node returned invalid chain heights.');

  await reconstructPendingEvents(contract, state, finalizedBlock);

  const onChainPending = flips.reduce((sum, flip) => sum + asBigInt(flip?.pendingCount ?? 0, 'flip.pendingCount'), 0n);
  const reconstructedPending = BigInt(Object.keys(state.pending).length);
  console.info(JSON.stringify({
    event: 'backlog_check', chain: 'Asentum testnet', chainId: String(actualChainId),
    contract: CONTRACT_ADDRESS, keeper: wallet.address,
    tipBlock, finalizedBlock, autoSettleBlocks: String(autoSettleBlocks),
    onChainPending: String(onChainPending), reconstructedPending: String(reconstructedPending),
    reserveWei: String(accounting.reservedPayoutWei),
    totalPlays: String(accounting.totalPlays), totalSettled: String(accounting.totalSettled),
  }));

  if (onChainPending !== reconstructedPending) {
    // Preserve the reconstructed map and all in-flight transaction hashes.
    // An operator must inspect the scan start/event decoding before resuming.
    throw new Error(`Safety stop: event history reconstructed ${reconstructedPending} pending plays, but listFlips() reports ${onChainPending}. Check ASEFLIP_KEEPER_FROM_BLOCK and SDK event decoding. State and transaction hashes were preserved; no settlements were submitted.`);
  }

  const allKeys = Object.keys(state.pending).sort();
  let orderedKeys = allKeys;
  if (state.pendingCursor && allKeys.length) {
    const nextIndex = allKeys.findIndex((key) => key > state.pendingCursor);
    const splitAt = nextIndex < 0 ? 0 : nextIndex;
    orderedKeys = allKeys.slice(splitAt).concat(allKeys.slice(0, splitAt));
  }

  let checks = 0;
  let submitted = 0;
  let confirmed = 0;
  for (const key of orderedKeys.slice(0, MAX_PENDING_CHECKS)) {
    const item = state.pending[key];
    if (!item) continue;
    checks += 1;
    state.pendingCursor = key;
    await saveState(state);

    let play;
    try {
      play = await contract.view('getPlay', [item.flipId, item.playId]);
    } catch (error) {
      console.warn(JSON.stringify({ event: 'play_read_error', key, message: String(error?.message || error).slice(0, 180) }));
      continue;
    }

    if (!play || play.status === 'settled' || play.status === 'refunded') {
      delete state.pending[key];
      await saveState(state);
      continue;
    }
    if (play.status !== 'pending') {
      console.warn(JSON.stringify({ event: 'unexpected_play_status', key, status: String(play.status) }));
      continue;
    }

    const autoAt = asBigInt(play.autoSettleAtBlock ?? item.autoSettleAtBlock, 'autoSettleAtBlock');
    if (autoAt <= 0n || BigInt(tipBlock) < autoAt) continue;

    if (item.txHash) {
      let receipt;
      try { receipt = await client.getReceipt(item.txHash); }
      catch (error) {
        console.warn(JSON.stringify({ event: 'in_flight_receipt_read_error', key, message: String(error?.message || error).slice(0, 180) }));
        continue;
      }
      if (!receipt) continue; // Do not submit a second transaction while the first hash is unresolved.
      if (receipt.success !== true) {
        console.warn(JSON.stringify({ event: 'previous_settlement_failed', key, txHash: item.txHash, error: receipt.error || null }));
        item.txHash = null;
        item.submittedAt = null;
        await saveState(state);
        continue;
      }
      // The receipt succeeded, but preserve the lock until the view confirms the contract state.
      try {
        const afterReceipt = await contract.view('getPlay', [item.flipId, item.playId]);
        if (afterReceipt?.status === 'settled' || afterReceipt?.status === 'refunded') {
          delete state.pending[key];
          confirmed += 1;
          await saveState(state);
        }
      } catch (error) {
        console.warn(JSON.stringify({ event: 'post_receipt_read_error', key, message: String(error?.message || error).slice(0, 180) }));
      }
      continue;
    }

    if (submitted >= MAX_SETTLEMENTS_PER_RUN) break;

    try {
      const tx = await signedContract.send('settleAuto', [item.flipId, item.playId]);
      required(typeof tx?.hash === 'string' && tx.hash.length > 0, 'SDK returned no settlement transaction hash.');
      item.txHash = tx.hash;
      item.submittedAt = new Date().toISOString();
      await saveState(state); // Persist the hash before waiting; retries must never blindly duplicate it.
      submitted += 1;
      console.info(JSON.stringify({ event: 'settlement_submitted', key, txHash: tx.hash }));

      const receiptôÝ¥ÐÑà¹Ý¥Ð¡ìÕ¹Ñ¥°è¥¹°°Ñ¥µ½ÕÑ5ÌèäÁ|ÀÀÀ°Ñ¡É½Ý=¹¥±ÕÉèÑÉÕô¤ì(¥¡É¥ÁÐü¹ÍÕÍÌôôÑÉÕ¤Ñ¡É½Ü¹ÜÉÉ½È¡É¥ÁÐü¹ÉÉ½ÈñðMÑÑ±µ¹ÐÉ¥ÁÐÝÌ¹½ÐÍÕÍÍÕ°¸¤ì((½¹ÍÐÑÉI¥ÁÐôÝ¥Ð½¹ÑÉÐ¹Ù¥Ü ÑA±ä°m¥Ñ´¹±¥Á%°¥Ñ´¹Á±å%t¤ì(¥¡ÑÉI¥ÁÐü¹ÍÑÑÕÌôôôÍÑÑ±ñðÑÉI¥ÁÐü¹ÍÑÑÕÌôôôÉÕ¹¤ì(±ÑÍÑÑ¹Á¹¥¹m­åtì(½¹¥Éµ¬ôÄì(½¹Í½±¹¥¹¼¡)M=8¹ÍÑÉ¥¹¥ä¡ìÙ¹ÐèÍÑÑ±µ¹Ñ}½¹¥Éµ°­ä°Ñá!Í èÑà¹¡Í °ÍÑÑÕÌèÑÉI¥ÁÐ¹ÍÑÑÕÌô¤¤ì(ô±Íì(½¹Í½±¹ÝÉ¸¡)M=8¹ÍÑÉ¥¹¥ä¡ìÙ¹ÐèÉ¥ÁÑ}¥¹±}ÕÑ}Á±å}ÍÑ¥±±}Á¹¥¹°­ä°Ñá!Í èÑà¹¡Í ô¤¤ì(ô(Ý¥ÐÍÙMÑÑ¡ÍÑÑ¤ì(ôÑ ¡ÉÉ½È¤ì(¼¼-ÀÉÑÕÉ¹Ñà¡Í ±½­¥¸ÍÑÑ¸%ÍÕµ¥ÍÍ¥½¸¥±½É¡Í á¥ÍÑ°(¼¼Ñ¡¹áÐÍ¡Õ±ÉÕ¸¸Í±äÉÑÉäÑÈÉµÉ¥¹Ñ¡Á±ä¸(½¹Í½±¹ÝÉ¸¡)M=8¹ÍÑÉ¥¹¥ä¡ìÙ¹ÐèÍÑÑ±µ¹Ñ}ÑÑµÁÑ}ÉÉ½È°­ä°Ñá!Í è¥Ñ´¹Ñá!Í ñð¹Õ±°°µÍÍèMÑÉ¥¹¡ÉÉ½Èü¹µÍÍñðÉÉ½È¤¹Í±¥ À°ÈÐÀ¤ô¤¤ì(Ý¥ÐÍÙMÑÑ¡ÍÑÑ¤ì(ô((Ý¥ÐÍ±À ÄÔÀ¤ì(ô((½¹Í½±¹¥¹¼¡)M=8¹ÍÑÉ¥¹¥ä¡ì(Ù¹Ðè­ÁÉ}ÉÕ¹}½µÁ±Ñ°¡­Ì°ÍÕµ¥ÑÑ°½¹¥Éµ°(Á¹¥¹MÑ¥±±QÉ­è=©Ð¹­åÌ¡ÍÑÑ¹Á¹¥¹¤¹±¹Ñ °(ÍÑÑ¥±èÁÑ ¹É±Ñ¥Ù¡I==P°MQQ}AQ ¤°(ô¤¤ì)ô()µ¥¸ ¤¹Ñ  ¡ÉÉ½È¤ôøì(½¹Í½±¹ÉÉ½È M±¥ÀÍÑÑ±µ¹Ð­ÁÈÍÑ½ÁÁè°ÉÉ½Èü¹µÍÍñðÉÉ½È¤ì(ÁÉ½ÍÌ¹á¥Ñ½ôÄì)ô¤ì(sh is unresolved.
      if (receipt.success !== true) {
        console.warn(JSON.stringify({ event: 'previous_settlement_failed', key, txHash: item.txHash, error: receipt.error || null }));
        item.txHash = null;
        item.submittedAt = null;
        await saveState(state);
        continue;
      }
      // The receipt succeeded, but preserve the lock until the view confirms the contract state.
      try {
        const afterReceipt = await contract.view('getPlay', [item.flipId, item.playId]);
        if (afterReceipt?.status === 'settled' || afterReceipt?.status === 'refunded') {
          delete state.pending[key];
          confirmed += 1;
          await saveState(state);
        }
      } catch (error) {
        console.warn(JSON.stringify({ event: 'post_receipt_read_error', key, message: String(error?.message || error).slice(0, 180) }));
      }
      continue;
    }

    if (submitted >= MAX_SETTLEMENTS_PER_RUN) break;

    try {
      const tx = await signedContract.send('settleAuto', [item.flipId, item.playId]);
      required(typeof tx?.hash === 'string' && tx.hash.length > 0, 'SDK returned no settlement transaction hash.');
      item.txHash = tx.hash;
      item.submittedAt = new Date().toISOString();
      await saveState(state); // Persist the hash before waiting; retries must never blindly duplicate it.
      submitted += 1;
      console.info(JSON.stringify({ event: 'settlement_submitted', key, txHash: tx.hash }));

      const receipt = await tx.wait({ until: 'final', timeoutMs: 90_000, throwOnFailure: true });
      if (receipt?.success !== true) throw new Error(receipt?.error || 'Settlement receipt was not successful.');

      const afterReceipt = await contract.view('getPlay', [item.flipId, item.playId]);
      if (afterReceipt?.status === 'settled' || afterReceipt?.status === 'refunded') {
        delete state.pending[key];
        confirmed += 1;
        console.info(JSON.stringify({ event: 'settlement_confirmed', key, txHash: tx.hash, status: afterReceipt.status }));
      } else {
        console.warn(JSON.stringify({ event: 'receipt_final_but_play_still_pending', key, txHash: tx.hash }));
      }
      await saveState(state);
    } catch (error) {
      // Keep a returned tx hash locked in state. If submission failed before a hash existed,
      // the next scheduled run can safely retry after re-reading the play.
      console.warn(JSON.stringify({ event: 'settlement_attempt_error', key, txHash: item.txHash || null, message: String(error?.message || error).slice(0, 240) }));
      await saveState(state);
    }

    await sleep(150);
  }

  console.info(JSON.stringify({
    event: 'keeper_run_complete', checks, submitted, confirmed,
    pendingStillTracked: Object.keys(state.pending).length,
    stateFile: path.relative(ROOT, STATE_PATH),
  }));
}

main().catch((error) => {
  console.error('ASEFlip settlement keeper stopped:', error?.message || error);
  process.exitCode = 1;
});
or?.message || error);
  process.exitCode = 1;
});
