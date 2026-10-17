import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { AsentumClient, AsentumContract, AsentumWallet } from '@asentum/sdk';
import { formatMultiplierHundredths, generateCrashResult } from './lib/crash-result.mjs';
import { asentumAddressToHex, normalizeSdkKeyHex } from './lib/address.mjs';

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(BACKEND_DIR, '.env') });

const RPC_URL = process.env.ASENTUM_RPC_URL || 'https://testnet.asentum.com';
const CONTRACT_ADDRESS = String(process.env.ASEBET_CONTRACT_ADDRESS || '').trim();
const PORT = Number(process.env.PORT || 8787);
const ALLOWED_ORIGINS = new Set(
  String(process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map((item) => item.trim()).filter(Boolean),
);
const DATA_DIR = path.join(BACKEND_DIR, 'data');
const KEYSTORE_PATH = path.join(DATA_DIR, 'resolver-keystore.json');
const LEDGER_PATH = path.join(DATA_DIR, 'resolver-ledger.json');

if (!CONTRACT_ADDRESS) {
  console.error('Missing ASEBET_CONTRACT_ADDRESS in backend/.env. Deploy and initialize the new contract first.');
  process.exit(1);
}

await mkdir(DATA_DIR, { recursive: true });
let keystore;
try {
  // Hosted deployments can supply the keystore as a secret env var instead of a file.
  keystore = process.env.RESOLVER_KEYSTORE_JSON
    ? JSON.parse(process.env.RESOLVER_KEYSTORE_JSON)
    : JSON.parse(await readFile(KEYSTORE_PATH, 'utf8'));
} catch {
  console.error('Missing or unreadable resolver keystore. Set RESOLVER_KEYSTORE_JSON, or run npm run create:resolver for backend/data/resolver-keystore.json.');
  process.exit(1);
}

let ledger = {};
try {
  ledger = JSON.parse(await readFile(LEDGER_PATH, 'utf8'));
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
  await writeFile(LEDGER_PATH, '{}\n', { flag: 'wx', mode: 0o600 });
}

const client = new AsentumClient(RPC_URL);
// The SDK contract client uses internal 0x addresses. The environment/readme uses
// the public ase1 address, so normalize it before constructing the contract wrapper.
const CONTRACT_ADDRESS_HEX = asentumAddressToHex(CONTRACT_ADDRESS);
// @asentum/sdk@0.1.0 expects BOTH 0x-prefixed hex strings: secret key and public key.
// Do not pass Uint8Array here; that does not match the published SDK signature.
const resolverSecretKeyHex = normalizeSdkKeyHex(keystore.secretKeyHex, 'secret key');
const resolverPublicKeyHex = normalizeSdkKeyHex(keystore.publicKeyHex, 'public key');
const resolverWallet = AsentumWallet.fromSecretKey(client, resolverSecretKeyHex, resolverPublicKeyHex);
const readContract = new AsentumContract(client, CONTRACT_ADDRESS_HEX);
const signedContract = readContract.connect(resolverWallet);

// Refuse to operate if the contract is not initialized with this exact resolver.
// The contract stores resolver as 0x hex; asentumAddressToHex accepts either format.
const onChainResolverRaw = String(await readContract.view('getResolver')).trim();
let onChainResolverHex;
try {
  onChainResolverHex = asentumAddressToHex(onChainResolverRaw);
} catch (error) {
  console.error('Contract getResolver() returned an invalid address:', onChainResolverRaw);
  process.exit(1);
}
const localResolverHex = asentumAddressToHex(String(resolverWallet.address));
if (onChainResolverHex !== localResolverHex) {
  console.error('Resolver address mismatch. Contract getResolver() does not match the local resolver keystore.');
  console.error('Contract resolver (raw):', onChainResolverRaw);
  console.error('Contract resolver (hex):', onChainResolverHex);
  console.error('Local resolver (hex):   ', localResolverHex);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let saveQueue = Promise.resolve();
async function persistLedger() {
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    const temporaryPath = `${LEDGER_PATH}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(ledger, null, 2)}\n`, { mode: 0o600 });
    await rename(temporaryPath, LEDGER_PATH);
  });
  return saveQueue;
}

const playLocks = new Map();
function withPlayLock(key, task) {
  const existing = playLocks.get(key);
  if (existing) return existing;
  const pending = task().finally(() => playLocks.delete(key));
  playLocks.set(key, pending);
  return pending;
}

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function boolValue(value) {
  return value === true || value === 'true' || value === 'win';
}

function formatAse(weiString) {
  const wei = BigInt(String(weiString || '0'));
  const whole = wei / 1000000000000000000n;
  const fraction = String(wei % 1000000000000000000n).padStart(18, '0').slice(0, 4);
  return `${whole}.${fraction}`;
}

// Speed knobs. Block time is the floor; these only avoid adding delay on top of it.
const PLAY_POLL_INTERVAL_MS = 400;
const RECEIPT_POLL_INTERVAL_MS = Math.max(300, Number(process.env.ASEBET_RECEIPT_POLL_MS || 500));
const RECEIPT_TIMEOUT_MS = Math.max(30_000, Number(process.env.ASEBET_RECEIPT_TIMEOUT_MS || 120_000));
const SETTLEMENT_VIEW_TIMEOUT_MS = 20_000;
const SUBMIT_ATTEMPTS = 4;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isoNow = () => new Date().toISOString();

// playId -> in-flight settlement-submission task (single flight per play).
const submissionTasks = new Map();

function logTiming(event, details = {}) {
  console.info(JSON.stringify({
    type: 'asebet_timing',
    event,
    at: isoNow(),
    ...details,
  }));
}

function elapsedBetween(start, end) {
  if (!start || !end) return null;
  const a = Date.parse(start);
  const b = Date.parse(end);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null;
}

function timingSummary(timing = {}) {
  return {
    resolverReadToDecisionMs: elapsedBetween(timing.playObservedAt, timing.resultDecidedAt),
    decisionToSubmitMs: elapsedBetween(timing.resultDecidedAt, timing.settlementSubmittedAt),
    submitToReceiptMs: elapsedBetween(timing.settlementSubmittedAt, timing.settlementReceiptAt),
    receiptToChainStateMs: elapsedBetween(timing.settlementReceiptAt, timing.chainSettledObservedAt),
    resolverTotalMs: elapsedBetween(timing.resolverRequestReceivedAt, timing.chainSettledObservedAt),
    receiptPollIntervalMs: RECEIPT_POLL_INTERVAL_MS,
  };
}

function outputFromPlay(play, decision, settlementTxHash = null) {
  const onChainSettled = String(play.status) === 'settled';
  const onChainRefunded = String(play.status) === 'refunded';
  const hasDecision = typeof decision?.won === 'boolean';
  const won = onChainSettled ? boolValue(play.won) : (hasDecision ? decision.won : null);
  const provisionalPayoutWei = hasDecision && won
    ? String(play.maxPayoutWei || ((BigInt(String(play.stakeWei)) * BigInt(String(play.multiplierHundredths))) / 100n))
    : '0';
  const payoutWei = onChainSettled ? String(play.payoutWei || '0') : provisionalPayoutWei;
  const inFlight = submissionTasks.has(String(play.playId));
  let status = 'pending';
  if (onChainSettled) status = 'settled';
  else if (onChainRefunded) status = 'refunded';
  else if (hasDecision) {
    status = decision.settlementTxHash || inFlight
      || decision.status === 'settling' || decision.status === 'receipt-confirmed'
      ? 'settling'
      : 'decided';
  }

  return {
    playId: String(play.playId),
    status,
    resultStage: onChainSettled ? 'settled' : onChainRefunded ? 'refunded' : hasDecision ? 'provisional' : 'pending',
    won,
    rollMultiplier: decision?.rollMultiplierHundredths
      ? formatMultiplierHundredths(decision.rollMultiplierHundredths)
      : null,
    targetMultiplier: formatMultiplierHundredths(play.multiplierHundredths),
    stakeWei: String(play.stakeWei),
    payoutWei,
    payoutAse: formatAse(payoutWei),
    settlementTxHash: settlementTxHash || decision?.settlementTxHash || null,
    timing: timingSummary(decision?.timing || {}),
    fairness: 'operator-resolved; not provably fair',
  };
}

async function pollReceipt(txHash, timeoutMs = RECEIPT_TIMEOUT_MS) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const receipt = await client.getReceipt(txHash);
      if (receipt) return receipt;
    } catch (error) {
      // Temporary RPC errors are not proof of failure. Retry until timeout.
    }
    await sleep(RECEIPT_POLL_INTERVAL_MS);
  }
  throw new Error(`Receipt is still pending for ${txHash}. The existing hash will be reused; do not submit a new wager.`);
}

async function waitForSettledPlay(playId, timeoutMs = SETTLEMENT_VIEW_TIMEOUT_MS) {
  const started = Date.now();
  let latest = null;
  while (Date.now() - started < timeoutMs) {
    latest = await readContract.view('getPlay', [playId]);
    if (latest?.status === 'settled' || latest?.status === 'refunded') return latest;
    await sleep(400);
  }
  return latest;
}

// Waits until the player's stake tx shows up on-chain as a play. Watches the stake
// receipt too, so a reverted stake fails fast instead of timing out.
async function waitForPlay(playId, stakeTxHash, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    let play = null;
    try {
      play = await readContract.view('getPlay', [playId]);
    } catch {
      // Transient RPC error: keep polling.
    }
    if (play) return play;

    if (stakeTxHash) {
      try {
        const receipt = await client.getReceipt(stakeTxHash);
        if (receipt && receipt.success !== true) {
          throw new ApiError(409, 'STAKE_REVERTED', 'The stake transaction reverted. No game result was generated.');
        }
      } catch (error) {
        if (error instanceof ApiError) throw error;
      }
    }
    await sleep(PLAY_POLL_INTERVAL_MS);
  }
  throw new ApiError(504, 'PLAY_NOT_FOUND', 'The stake is not on-chain yet. Retry this same play.');
}

let resolverSubmissionQueue = Promise.resolve();
function sendResolverTransaction(playId, won) {
  // Serialize only the transaction-submission step to reduce concurrent resolver
  // nonce collisions. Receipt waiting happens separately, so different plays can
  // still be observed/settled concurrently after their txs are submitted.
  const task = resolverSubmissionQueue.catch(() => {}).then(() => {
    logTiming('resolver_submission_started', { playId });
    return signedContract.send('settlePlay', [playId, won]);
  });
  resolverSubmissionQueue = task.then(() => undefined, () => undefined);
  return task;
}

const settlementMonitors = new Map();
async function monitorSettlement(playId, waitableTx = null) {
  let decision = ledger[playId];
  if (!decision) return;
  const txHash = decision.settlementTxHash || null;
  if (!txHash && !waitableTx) return;

  const monitorStartedAt = Date.now();
  let receipt;
  try {
    receipt = waitableTx && typeof waitableTx.wait === 'function'
      ? await waitableTx.wait()
      : await pollReceipt(txHash);
  } catch (error) {
    logTiming('settlement_receipt_wait_error', { playId, txHash, message: String(error?.message || error) });
    return; // Keep the same hash in the ledger for safe retry/polling.
  }

  decision = ledger[playId] || decision;
  if (!receipt || receipt.success !== true) {
    decision.lastFailedTxHash = txHash || receipt?.txHash || null;
    decision.settlementTxHash = null;
    decision.status = 'decided';
    decision.timing = { ...(decision.timing || {}), settlementRevertedAt: isoNow() };
    ledger[playId] = decision;
    await persistLedger();
    logTiming('settlement_reverted', {
      playId,
      txHash: decision.lastFailedTxHash,
      receiptWaitMs: Date.now() - monitorStartedAt,
    });
    // Same saved result is resubmitted automatically; it is never rerolled.
    ensureSettlementSubmitted(playId);
    return;
  }

  const receiptAt = isoNow();
  decision.status = 'receipt-confirmed';
  decision.settlementTxHash = String(receipt.txHash || txHash || '') || null;
  decision.timing = { ...(decision.timing || {}), settlementReceiptAt: receiptAt };
  ledger[playId] = decision;
  await persistLedger();
  logTiming('settlement_receipt_confirmed', {
    playId,
    txHash: decision.settlementTxHash,
    submitToReceiptMs: elapsedBetween(decision.timing.settlementSubmittedAt, receiptAt),
  });

  let play;
  try {
    play = await waitForSettledPlay(playId);
  } catch (error) {
    logTiming('settlement_state_read_error', { playId, message: String(error?.message || error) });
    return; // Keep the receipt/hash state; a status request can retry the read.
  }

  if (play?.status === 'settled') {
    decision.status = 'settled';
    decision.settlementTxHash = String(receipt.txHash || decision.settlementTxHash || '') || null;
    decision.settledAt = isoNow();
    decision.timing = { ...(decision.timing || {}), chainSettledObservedAt: decision.settledAt };
    ledger[playId] = decision;
    await persistLedger();
    logTiming('settlement_completed', {
      playId,
      txHash: decision.settlementTxHash,
      submitToReceiptMs: elapsedBetween(decision.timing.settlementSubmittedAt, decision.timing.settlementReceiptAt),
      receiptToChainStateMs: elapsedBetween(decision.timing.settlementReceiptAt, decision.timing.chainSettledObservedAt),
      resolverTotalMs: elapsedBetween(decision.timing.resolverRequestReceivedAt, decision.timing.chainSettledObservedAt),
    });
  } else if (play?.status === 'refunded') {
    decision.status = 'refunded';
    decision.timing = { ...(decision.timing || {}), chainRefundObservedAt: isoNow() };
    ledger[playId] = decision;
    await persistLedger();
    logTiming('settlement_observed_refunded', { playId, txHash: decision.settlementTxHash });
  } else {
    // Receipt exists but the read endpoint has not exposed the new contract state yet.
    // Preserve the hash and retry reading the same tx/play; never submit a duplicate.
    logTiming('receipt_confirmed_state_pending', {
      playId,
      txHash: decision.settlementTxHash,
      monitorMs: Date.now() - monitorStartedAt,
    });
  }
}

function startSettlementMonitor(playId, waitableTx = null) {
  if (settlementMonitors.has(playId)) return;
  const task = monitorSettlement(playId, waitableTx)
    .catch((error) => {
      logTiming('settlement_monitor_error', { playId, message: String(error?.message || error) });
    })
    .finally(() => settlementMonitors.delete(playId));
  settlementMonitors.set(playId, task);
}

// One settlement-tx submission attempt for an already-decided play.
async function submitSettlementOnce(playId, decision) {
  const submissionStartedAt = isoNow();
  let tx;
  try {
    tx = await sendResolverTransaction(playId, decision.won);
  } catch (error) {
    decision.status = 'decided';
    decision.timing = { ...(decision.timing || {}), lastSubmissionErrorAt: isoNow() };
    decision.lastSubmissionError = String(error?.message || error).slice(0, 240);
    ledger[playId] = decision;
    await persistLedger();
    logTiming('resolver_submission_error', { playId, message: decision.lastSubmissionError });
    return { ok: false };
  }

  const txHashValue = typeof tx === 'string' ? tx : (tx?.hash || tx?.txHash || null);
  if (txHashValue) {
    decision.status = 'settling';
    decision.settlementTxHash = String(txHashValue);
    decision.timing = {
      ...(decision.timing || {}),
      settlementSubmissionAttemptAt: submissionStartedAt,
      settlementSubmittedAt: isoNow(),
    };
    ledger[playId] = decision;
    await persistLedger();
    logTiming('settlement_submitted', {
      playId,
      txHash: decision.settlementTxHash,
      decisionToSubmitMs: elapsedBetween(decision.timing.resultDecidedAt, decision.timing.settlementSubmittedAt),
    });
    return { ok: true, waitableTx: null };
  }

  // Rare SDK variant: no hash but a wait() handle. Correct, but can't poll by hash.
  if (tx && typeof tx.wait === 'function') {
    decision.status = 'settling';
    decision.timing = { ...(decision.timing || {}), settlementSubmissionAttemptAt: submissionStartedAt };
    ledger[playId] = decision;
    await persistLedger();
    return { ok: true, waitableTx: tx };
  }

  decision.lastSubmissionError = 'Resolver SDK returned no transaction hash or wait handle.';
  ledger[playId] = decision;
  await persistLedger();
  logTiming('resolver_submission_error', { playId, message: decision.lastSubmissionError });
  return { ok: false };
}

// Single-flight, auto-retrying settlement submission. Never rejects.
// Safe to call from any endpoint, any number of times.
function ensureSettlementSubmitted(playId) {
  const existingTask = submissionTasks.get(playId);
  if (existingTask) return existingTask;

  const first = ledger[playId];
  if (!first) return Promise.resolve();
  if (first.settlementTxHash) {
    startSettlementMonitor(playId);
    return Promise.resolve();
  }

  const task = (async () => {
    for (let attempt = 1; attempt <= SUBMIT_ATTEMPTS; attempt += 1) {
      const decision = ledger[playId];
      if (!decision || decision.settlementTxHash || decision.status === 'settled') return;

      let play = null;
      try {
        play = await readContract.view('getPlay', [playId]);
      } catch {
        // fall through and try to submit anyway; the contract rejects non-pending plays
      }
      if (play && play.status !== 'pending') return;

      const outcome = await submitSettlementOnce(playId, decision);
      if (outcome.ok) {
        startSettlementMonitor(playId, outcome.waitableTx);
        return;
      }
      await sleep(1500 * attempt);
    }
  })()
    .catch((error) => {
      logTiming('settlement_submit_task_error', { playId, message: String(error?.message || error) });
    })
    .finally(() => submissionTasks.delete(playId));
  submissionTasks.set(playId, task);
  return task;
}

async function resumePendingSettlements() {
  for (const [playId, decision] of Object.entries(ledger)) {
    if (!decision || decision.status === 'settled' || decision.status === 'refunded') continue;
    try {
      const play = await readContract.view('getPlay', [playId]);
      if (play && play.status === 'pending') {
        logTiming('resuming_saved_play', { playId });
        ensureSettlementSubmitted(playId);
      }
    } catch (error) {
      logTiming('resume_check_error', { playId, message: String(error?.message || error) });
    }
  }
}

// ---------------------------------------------------------------------------
// HTTP API
// ---------------------------------------------------------------------------

const app = express();
app.disable('x-powered-by');
// Behind a hosting proxy (Render, etc.) set TRUST_PROXY=1 so rate limits use the real client IP.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use(cors({
  origin(origin, callback) {
    if (!origin || ALLOWED_ORIGINS.has(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS configuration'));
  },
}));
app.use(express.json({ limit: '16kb' }));

// Separate limits for the transaction-triggering endpoints and lightweight status polls.
const requestCounts = new Map();
function makeRateLimiter(scope, maximumPerMinute) {
  return (req, res, next) => {
    const now = Date.now();
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const key = `${scope}:${ip}`;
    const current = requestCounts.get(key);
    if (!current || now - current.start > 60_000) {
      requestCounts.set(key, { start: now, count: 1 });
      return next();
    }
    current.count += 1;
    if (current.count > maximumPerMinute) {
      return res.status(429).json({ error: 'Too many requests; wait briefly and retry the same play.' });
    }
    return next();
  };
}
const limitSettlementTrigger = makeRateLimiter('settle', 30);
const limitStatusPolling = makeRateLimiter('status', 240);

function validPlayId(playId) {
  return /^[a-f0-9]{32,64}$/.test(playId);
}

function cleanClientTiming(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const allowed = ['playClickedAt', 'stakeSubmittedAt', 'stakeConfirmedAt'];
  const result = {};
  for (const key of allowed) {
    const number = Number(value[key]);
    if (Number.isFinite(number) && number > 0) result[key] = number;
  }
  return Object.keys(result).length ? result : null;
}

// Creates the one result for a play. No await between the caller's ledger check and
// this assignment, so two concurrent requests can't both create (and reroll) a result.
function makeDecision(playId, play, requestReceivedAt, clientTiming) {
  const now = isoNow();
  const decision = {
    status: 'decided',
    ...generateCrashResult(String(play.multiplierHundredths)),
    decidedAt: now,
    settlementTxHash: null,
    timing: {
      resolverRequestReceivedAt: requestReceivedAt,
      playObservedAt: now,
      resultDecidedAt: now,
      clientTiming,
    },
  };
  ledger[playId] = decision;
  return decision;
}

async function getOrCreateDecision(playId, play, requestReceivedAt, clientTiming) {
  if (!ledger[playId]) {
    const decision = makeDecision(playId, play, requestReceivedAt, clientTiming);
    await persistLedger();
    logTiming('result_decided', {
      playId,
      won: decision.won,
      rollMultiplierHundredths: decision.rollMultiplierHundredths,
      resultDecisionMs: elapsedBetween(decision.timing.resolverRequestReceivedAt, decision.timing.resultDecidedAt),
    });
    return decision;
  }
  await saveQueue.catch(() => {}); // make sure the existing result is on disk before reuse
  return ledger[playId];
}

app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    network: 'Asentum testnet',
    contract: CONTRACT_ADDRESS,
    receiptPollIntervalMs: RECEIPT_POLL_INTERVAL_MS,
    playPollIntervalMs: PLAY_POLL_INTERVAL_MS,
    mode: 'trusted resolver; not provably fair',
  });
});

// FAST PATH. The browser calls this right after the wallet returns the stake tx hash.
// The backend watches the chain for the stake (no browser-side receipt wait), decides the
// result the moment it appears, returns it, and submits the payout tx in the background.
app.post('/api/plays/:playId/reveal', limitSettlementTrigger, async (req, res) => {
  const playId = String(req.params.playId || '');
  if (!validPlayId(playId)) return res.status(400).json({ error: 'Invalid play ID.', code: 'BAD_PLAY_ID' });
  const stakeTxHash = String(req.body?.stakeTxHash || '').trim();
  if (stakeTxHash && !/^(0x)?[a-fA-F0-9]{16,128}$/.test(stakeTxHash)) {
    return res.status(400).json({ error: 'Invalid stake transaction hash.', code: 'BAD_TX_HASH' });
  }
  const requestReceivedAt = isoNow();
  const clientTiming = cleanClientTiming(req.body?.clientTiming);
  logTiming('reveal_request_received', { playId, clientTiming });

  try {
    const body = await withPlayLock(`reveal:${playId}`, async () => {
      const play = await waitForPlay(playId, stakeTxHash);
      logTiming('play_observed_on_chain', {
        playId,
        onChainStatus: play.status,
        requestToObservationMs: elapsedBetween(requestReceivedAt, isoNow()),
      });

      if (play.status === 'refunded') {
        return { ...outputFromPlay(play, ledger[playId] || null), status: 'refunded', resultStage: 'refunded' };
      }
      if (play.status === 'settled') return outputFromPlay(play, ledger[playId] || null);
      if (play.status !== 'pending') {
        throw new ApiError(409, 'BAD_STATUS', `Play cannot be revealed from status ${String(play.status)}.`);
      }

      const decision = await getOrCreateDecision(playId, play, requestReceivedAt, clientTiming);
      ensureSettlementSubmitted(playId); // background; not awaited
      return outputFromPlay(play, decision);
    });
    res.set('Cache-Control', 'no-store');
    return res.json(body);
  } catch (error) {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    logTiming('reveal_request_error', { playId, message: String(error?.message || error) });
    console.error('Reveal failed:', error?.message || error);
    return res.status(502).json({
      error: 'Could not reveal this play yet. Retry the same play; do not submit another wager.',
      code: 'RESOLVER_ERROR',
    });
  }
});

// Compatibility / recovery endpoint. Decides (if needed), submits settlement, and
// returns once the settlement tx has been SUBMITTED (not confirmed). Poll /status after.
app.post('/api/plays/:playId/settle', limitSettlementTrigger, async (req, res) => {
  const playId = String(req.params.playId || '');
  if (!validPlayId(playId)) {
    return res.status(400).json({ error: 'Invalid play ID.' });
  }
  const requestReceivedAt = isoNow();
  const clientTiming = cleanClientTiming(req.body?.clientTiming);
  logTiming('resolver_request_received', { playId, clientTiming });

  try {
    const result = await withPlayLock(playId, async () => {
      const play = await readContract.view('getPlay', [playId]);
      logTiming('play_observed_on_chain', {
        playId,
        onChainStatus: play?.status || 'not-found',
        requestToObservationMs: elapsedBetween(requestReceivedAt, isoNow()),
      });
      if (!play) return { httpStatus: 404, body: { error: 'Play not found on-chain.' } };

      if (play.status === 'refunded') {
        return {
          httpStatus: 200,
          body: { ...outputFromPlay(play, ledger[playId] || null), status: 'refunded', resultStage: 'refunded' },
        };
      }

      if (play.status === 'settled') {
        const saved = ledger[playId] || null;
        if (saved) {
          saved.status = 'settled';
          saved.settlementTxHash ||= null;
          ledger[playId] = saved;
          await persistLedger();
        }
        return { httpStatus: 200, body: outputFromPlay(play, saved) };
      }

      if (play.status !== 'pending') {
        return { httpStatus: 409, body: { error: `Play cannot be settled from status ${String(play.status)}.` } };
      }

      const decision = await getOrCreateDecision(playId, play, requestReceivedAt, clientTiming);
      await ensureSettlementSubmitted(playId);

      const fresh = ledger[playId] || decision;
      if (fresh.settlementTxHash || fresh.status === 'settling' || fresh.status === 'receipt-confirmed') {
        return { httpStatus: 202, body: outputFromPlay(play, fresh) };
      }
      return {
        httpStatus: 502,
        body: {
          ...outputFromPlay(play, fresh),
          error: 'The result is saved, but the settlement transaction could not be submitted. Retry this same play; it will not be rerolled.',
        },
      };
    });

    res.set('Cache-Control', 'no-store');
    return res.status(result.httpStatus).json(result.body);
  } catch (error) {
    logTiming('resolver_request_error', { playId, message: String(error?.message || error) });
    console.error('Resolver request failed:', error?.message || error);
    return res.status(502).json({
      status: 'pending',
      error: 'Settlement status is still being checked. Retry the same play; do not submit another wager.',
    });
  }
});

// Lightweight status poll. Also heals a stalled play: if a result is saved but no
// settlement tx is in flight, this kicks submission/monitoring again.
app.get('/api/plays/:playId/status', limitStatusPolling, async (req, res) => {
  const playId = String(req.params.playId || '');
  if (!validPlayId(playId)) {
    return res.status(400).json({ error: 'Invalid play ID.' });
  }

  try {
    const play = await readContract.view('getPlay', [playId]);
    res.set('Cache-Control', 'no-store');
    if (!play) return res.status(404).json({ error: 'Play not found on-chain.', code: 'NOT_FOUND' });

    const decision = ledger[playId] || null;
    if (play.status === 'settled' && decision) {
      decision.status = 'settled';
      decision.settlementTxHash ||= null;
      decision.timing ||= {};
      decision.timing.chainSettledObservedAt ||= isoNow();
      decision.settledAt ||= decision.timing.chainSettledObservedAt;
      ledger[playId] = decision;
      await persistLedger();
    }
    if (play.status === 'pending' && decision) ensureSettlementSubmitted(playId);

    return res.json(outputFromPlay(play, decision));
  } catch (error) {
    logTiming('status_read_error', { playId, message: String(error?.message || error) });
    return res.status(502).json({ error: 'Could not read play status yet; retry shortly.' });
  }
});

app.use((error, _req, res, _next) => {
  console.error('API error:', error?.message || error);
  res.status(500).json({ error: 'Resolver service error.' });
});

app.listen(PORT, () => {
  console.log(`ASEBET resolver listening on http://localhost:${PORT}`);
  console.log('Contract:', CONTRACT_ADDRESS);
  console.log('Resolver:', String(resolverWallet.address));
  console.log('Mode: trusted resolver; outcomes are not independently verifiable on-chain.');
  console.log(`Receipt poll interval: ${RECEIPT_POLL_INTERVAL_MS} ms · stake poll interval: ${PLAY_POLL_INTERVAL_MS} ms`);
  console.log('Timing logs: JSON lines with type=asebet_timing');
  resumePendingSettlements();
});
