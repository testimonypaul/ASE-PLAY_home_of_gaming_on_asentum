import { useCallback, useEffect, useMemo, useState } from 'react';
import { ase1ToHex } from '@asentum/connect';

const UNIT = 10n ** 18n;
const MIN_STAKE = 500n * UNIT;
const MAX_STAKE = 10000n * UNIT;
const MIN_HOLDING = 5000n * UNIT;
const MAX_GROSS_PAYOUT = 50000n * UNIT;
const MAX_APPROVAL = MAX_STAKE;
const ALLOWED_STAKES = new Set(['500', '1000', '2000', '5000', '10000']);
const ALLOWED_MULTIPLIERS = new Set(['150', '200', '250', '300', '450', '500']);

function parseAmount(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,16})?$/.test(raw)) throw new Error('Enter a valid PLAY amount (up to 16 decimal places).');
  const [whole, fraction = ''] = raw.split('.');
  return BigInt(whole) * UNIT + BigInt((fraction + '0'.repeat(18)).slice(0, 18));
}
function parseResult(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') { try { return JSON.parse(value); } catch { return value; } }
  return value;
}
function asBigInt(value) { try { return BigInt(String(value ?? '0')); } catch { return 0n; } }

const ASENTUM_RPC_URL = String(import.meta.env.VITE_ASENTUM_RPC_URL || 'https://testnet.asentum.com').trim().replace(/\/+$/, '');

async function readCurrentBlockNumber() {
  const response = await fetch(ASENTUM_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
  });
  if (!response.ok) throw new Error(`Asentum RPC returned HTTP ${response.status}`);
  const payload = await response.json();
  if (payload?.error) throw new Error(payload.error.message || 'Could not read the Asentum block height.');
  if (payload?.result === undefined || payload?.result === null) throw new Error('Asentum RPC returned no block height.');
  return BigInt(payload.result);
}

function roundStatus(round) {
  return String(round?.status ?? round?.state ?? '').toLowerCase();
}

function roundIsSettled(round) {
  return ['settled', 'won', 'lost', 'win', 'loss', 'forced', 'complete', 'completed'].includes(roundStatus(round));
}

function roundIsRefunded(round) {
  return ['refunded', 'refund'].includes(roundStatus(round));
}

function normalizeRound(round, id) {
  return {
    ...round,
    id: round?.playId || round?.id || id,
    stake: round?.stakeBaseUnits ?? round?.stake ?? '0',
    payout: round?.payoutBaseUnits ?? round?.grossPayoutBaseUnits ?? round?.payout ?? '0',
  };
}

export function usePlayFlipV5({
  gameContract, tokenContract, contractAddress = '',
  walletConnected = false, walletAddress = '', stakeInput = '500',
  multiplier = 2, enabled = false, openConnect = () => {},
  waitForReceipt, refreshNativeBalance = () => {},
}) {
  const gameAddress = String(contractAddress || '').trim();
  const gameAddressHex = useMemo(() => {
    if (!gameAddress) return '';
    try { return gameAddress.toLowerCase().startsWith('ase1') ? ase1ToHex(gameAddress).toLowerCase() : gameAddress.toLowerCase(); }
    catch { return ''; }
  }, [gameAddress]);
  const walletHex = useMemo(() => {
    const raw = String(walletAddress || '').trim();
    if (!raw) return '';
    try { return raw.toLowerCase().startsWith('ase1') ? ase1ToHex(raw).toLowerCase() : raw.toLowerCase(); }
    catch { return ''; }
  }, [walletAddress]);
  const ownerHex = useMemo(() => {
    const raw = String(contractOwner || '').trim();
    if (!raw) return '';
    try { return raw.toLowerCase().startsWith('ase1') ? ase1ToHex(raw).toLowerCase() : raw.toLowerCase(); }
    catch { return ''; }
  }, [contractOwner]);
  const configured = Boolean(gameAddress && gameAddressHex && gameContract?.view && gameContract?.call);
  const storageKey = `aseplay:playflip-v3:pending:${walletHex || 'unconnected'}`;

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Connect your wallet to play.');
  const [messageTone, setMessageTone] = useState('info');
  const [tokenBalance, setTokenBalance] = useState('0');
  const [allowance, setAllowance] = useState('0');
  const [accounting, setAccounting] = useState(null);
  const [contractOwner, setContractOwner] = useState('');
  const [contractConfig, setContractConfig] = useState(null);
  const [readError, setReadError] = useState('');
  const [contractTokenBalance, setContractTokenBalance] = useState('0');
  const [block, setBlock] = useState(null);
  const [pending, setPending] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem(storageKey) || 'null'); } catch { return null; }
  });
  const [pendingPlay, setPendingPlay] = useState(null);
  const [lastRound, setLastRound] = useState(null);

  useEffect(() => {
    try { setPending(JSON.parse(window.localStorage.getItem(storageKey) || 'null')); }
    catch { setPending(null); }
  }, [storageKey]);
  useEffect(() => {
    try {
      if (pending) window.localStorage.setItem(storageKey, JSON.stringify(pending));
      else window.localStorage.removeItem(storageKey);
    } catch { /* local storage is recovery-only */ }
  }, [pending, storageKey]);

  const refresh = useCallback(async () => {
    if (!configured) {
      const error = 'PLAY V5 contract address is missing or invalid in this preview deployment.';
      setReadError(error);
      setAccounting(null);
      setMessage(error);
      setMessageTone('warning');
      return { accounting: null, error };
    }

    const walletReads = walletConnected && walletHex
      ? await Promise.allSettled([
          tokenContract.view('balanceOf', [walletHex]),
          tokenContract.view('allowance', [walletHex, gameAddressHex]),
        ])
      : [];

    if (walletReads[0]?.status === 'fulfilled') setTokenBalance(String(walletReads[0].value || '0'));
    if (walletReads[1]?.status === 'fulfilled') setAllowance(String(walletReads[1].value || '0'));

    const reads = await Promise.allSettled([
      gameContract.view('getAccounting', []),
      readCurrentBlockNumber(),
      tokenContract.view('balanceOf', [gameAddressHex]),
      gameContract.view('getOwner', []),
      gameContract.view('getConfig', []),
    ]);

    const accountingValue = reads[0].status === 'fulfilled' ? parseResult(reads[0].value) : null;
    const ownerValue = reads[3].status === 'fulfilled' ? String(reads[3].value || '') : '';

    const configValue = reads[4].status === 'fulfilled' ? parseResult(reads[4].value) : null;

    if (accountingValue && typeof accountingValue === 'object') {
      setAccounting(accountingValue);
    } else {
      setAccounting(null);
    }
    if (reads[1].status === 'fulfilled') setBlock({ blockNumber: reads[1].value.toString() });
    if (reads[2].status === 'fulfilled') setContractTokenBalance(String(reads[2].value || '0'));
    if (reads[3].status === 'fulfilled') setContractOwner(ownerValue);
    if (reads[4].status === 'fulfilled') setContractConfig(configValue);

    let error = '';
    if (reads[3].status === 'fulfilled' && !ownerValue) {
      error = 'PLAY V5 is deployed but not initialized. Open AseDex, call init() once with no arguments, then refresh this game.';
    } else if (reads[0].status === 'rejected') {
      error = 'PLAY V5 getAccounting() failed: ' + String(reads[0].reason?.message || reads[0].reason);
    } else if (reads[0].status === 'fulfilled' && (!accountingValue || typeof accountingValue !== 'object')) {
      error = 'PLAY V5 getAccounting() returned no readable accounting object. Confirm that the configured address is the V5 contract.';
    } else if (reads[3].status === 'rejected') {
      error = 'PLAY V5 getOwner() failed: ' + String(reads[3].reason?.message || reads[3].reason);
    } else if (reads[4].status === 'rejected') {
      error = 'PLAY V5 getConfig() failed: ' + String(reads[4].reason?.message || reads[4].reason);
    }

    if (!error && configValue && typeof configValue === 'object') {
      const tokenAddress = String(configValue.tokenAddress || configValue.token || '').toLowerCase();
      const expectedToken = 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
      if (tokenAddress && tokenAddress !== expectedToken) {
        error = 'The configured PLAY Flip contract points to a different token contract. Check the preview V5 address.';
      }
    }

    setReadError(error);
    if (error) {
      setMessage(error);
      setMessageTone('warning');
    } else if (/^PLAY V5 /.test(message)) {
      setMessage('PLAY V5 contract state loaded.');
      setMessageTone('success');
    }

    return { accounting: accountingValue, owner: ownerValue, config: configValue, error };
  }, [walletConnected, walletHex, tokenContract, configured, gameAddressHex, gameContract, message]);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh().catch((error) => { setMessage(String(error?.message || error)); setMessageTone('warning'); });
    const timer = window.setInterval(() => refresh().catch(() => {}), 7000);
    return () => window.clearInterval(timer);
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !pending?.id || !configured) return undefined;
    let stopped = false;

    const check = async () => {
      // Read the round and chain head independently. A missing optional
      // contract getter must never block recovery of an already-submitted wager.
      const [roundRead, headRead] = await Promise.allSettled([
        gameContract.view('getPlay', [pending.id]),
        readCurrentBlockNumber(),
      ]);
      if (stopped) return;

      if (roundRead.status === 'rejected') {
        setMessage('WAGER SENT · RECONNECTING TO ROUND DATA…');
        setMessageTone('info');
        return;
      }

      const play = parseResult(roundRead.value);
      if (!play) {
        setMessage('WAGER SENT · WAITING FOR THE ROUND RECORD…');
        setMessageTone('info');
        return;
      }

      setPendingPlay(play);
      if (headRead.status === 'fulfilled') {
        setBlock({ blockNumber: headRead.value.toString() });
      }

      const status = roundStatus(play);
      if (roundIsSettled(play)) {
        const finalRound = normalizeRound(play, pending.id);
        setLastRound(finalRound);
        setPending(null);
        setPendingPlay(null);
        setMessage(play.won === true || status === 'won' ? 'PLAY WON · PAYOUT CONFIRMED'
          : play.won === false || status === 'lost' ? 'ROUND COMPLETE · TRY AGAIN'
            : 'PLAY ROUND COMPLETE · RESULT CONFIRMED');
        setMessageTone(play.won === true || status === 'won' ? 'success' : 'info');
        refresh().catch(() => {});
        return;
      }

      if (roundIsRefunded(play)) {
        setLastRound(normalizeRound(play, pending.id));
        setPending(null);
        setPendingPlay(null);
        setMessage('PLAY STAKE REFUNDED');
        setMessageTone('success');
        refresh().catch(() => {});
        return;
      }

      const settleAt = asBigInt(play.settleAfterBlock ?? play.settle_after_block);
      const refundAt = asBigInt(play.refundAfterBlock ?? play.refund_after_block);
      const current = headRead.status === 'fulfilled' ? headRead.value : 0n;

      // Keep the submitted transaction and round metadata attached to the
      // pending record so a refresh never loses the recovery path.
      setPending((previous) => previous?.id === pending.id ? {
        ...previous,
        confirmed: true,
        settleAfterBlock: settleAt > 0n ? settleAt.toString() : previous.settleAfterBlock,
        refundAfterBlock: refundAt > 0n ? refundAt.toString() : previous.refundAfterBlock,
      } : previous);

      if (headRead.status === 'rejected') {
        setMessage('WAGER CONFIRMED · CHECKING BLOCK MATURITY…');
        setMessageTone('info');
      } else if (settleAt > 0n && current >= settleAt) {
        setMessage('ROUND READY · SETTLE YOUR RESULT');
        setMessageTone('success');
      } else if (settleAt > 0n) {
        setMessage('WAGER CONFIRMED · WAITING FOR BLOCK MATURITY');
        setMessageTone('info');
      } else {
        setMessage('WAGER CONFIRMED · ROUND IS PENDING');
        setMessageTone('info');
      }
    };

    check();
    const timer = window.setInterval(check, 1800);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [enabled, pending?.id, configured, gameContract, refresh]);

  const selectedAmount = useMemo(() => { try { return parseAmount(stakeInput); } catch { return 0n; } }, [stakeInput]);
  const multiplierHundredths = BigInt(Math.round(Number(multiplier) * 100));
  const maxPayout = selectedAmount * multiplierHundredths / 100n;
  const approvalReady = configured && selectedAmount > 0n && asBigInt(allowance) >= selectedAmount;
  const walletPlayBalance = asBigInt(tokenBalance);
  const tracked = asBigInt(accounting?.trackedBalanceBaseUnits ?? accounting?.trackedBank ?? accounting?.bank ?? accounting?.actualBalance);
  const reserved = asBigInt(accounting?.reservedPayoutBaseUnits ?? accounting?.reserved);
  const actual = asBigInt(accounting?.actualBalance ?? contractTokenBalance);
  const invariantReported = accounting?.ledgerInvariantOk === true || accounting?.accountingInvariantOk === true;
  const ledgerReady = Boolean(accounting && (invariantReported || actual >= reserved) && tracked >= reserved && actual >= tracked);
  const bankrollReady = ledgerReady && tracked + selectedAmount >= reserved + maxPayout;
  const eligibleByHolding = walletPlayBalance >= MIN_HOLDING;
  const stakeAllowed = ALLOWED_STAKES.has(String(stakeInput).trim());
  const multiplierAllowed = ALLOWED_MULTIPLIERS.has(multiplierHundredths.toString());
  const currentBlock = asBigInt(block?.blockNumber);
  const settleAfterBlock = asBigInt(pendingPlay?.settleAfterBlock ?? pendingPlay?.settle_after_block ?? pending?.settleAfterBlock);
  const refundAfterBlock = asBigInt(pendingPlay?.refundAfterBlock ?? pendingPlay?.refund_after_block ?? pending?.refundAfterBlock);
  const activeRound = Boolean(pending && pendingPlay && !roundIsSettled(pendingPlay) && !roundIsRefunded(pendingPlay));
  const readyToSettle = Boolean(activeRound && currentBlock >= settleAfterBlock && settleAfterBlock > 0n);
  const refundReady = Boolean(activeRound && currentBlock >= refundAfterBlock && refundAfterBlock > 0n);
  const canBet = configured && walletConnected && enabled && !busy && !pending
    && accounting && !accounting.paused && bankrollReady
    && stakeAllowed && selectedAmount >= MIN_STAKE && selectedAmount <= MAX_STAKE
    && multiplierAllowed && maxPayout > 0n && maxPayout <= MAX_GROSS_PAYOUT
    && eligibleByHolding && walletPlayBalance >= selectedAmount && approvalReady;

  const isOwner = Boolean(walletHex && ownerHex && walletHex === ownerHex);

  async function fundBankroll(amountInput) {
    if (!walletConnected) { openConnect(); return false; }
    if (!isOwner) { setMessage('Only the V5 contract owner can fund the bankroll.'); setMessageTone('warning'); return false; }
    if (!configured) { setMessage('PLAY V5 contract is not configured on this preview.'); setMessageTone('warning'); return false; }
    let amount;
    try { amount = parseAmount(amountInput); } catch (error) { setMessage(error.message); setMessageTone('warning'); return false; }
    if (amount <= 0n) { setMessage('Enter a positive PLAY funding amount.'); setMessageTone('warning'); return false; }
    setBusy(true); setMessage('Confirm the direct PLAY transfer in your wallet…'); setMessageTone('info');
    try {
      // Direct ARC-20 transfer from the connected owner wallet: one signature,
      // no allowance and no call to the V5 game contract.
      const txHash = await tokenContract.call('transfer', [gameAddressHex, amount.toString()], '0');
      if (!txHash) throw new Error('Wallet did not return a PLAY funding transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error('Direct PLAY bankroll transfer was not confirmed.');
      await refresh();
      setMessage('PLAY BANKROLL FUNDED · DIRECT TRANSFER CONFIRMED'); setMessageTone('success');
      return true;
    } catch (error) { setMessage(String(error?.message || error)); setMessageTone('warning'); return false; }
    finally { setBusy(false); refreshNativeBalance(); }
  }

  async function approveGame() {
    if (!walletConnected) { openConnect(); return false; }
    if (!configured) { setMessage('PLAY game contract is not configured on this preview.'); setMessageTone('warning'); return false; }
    setBusy(true); setMessage('Approve the PLAY allowance in your wallet…'); setMessageTone('info');
    try {
      const txHash = await tokenContract.call('approve', [gameAddressHex, MAX_APPROVAL.toString()], '0');
      if (!txHash) throw new Error('Wallet did not return an approval transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error('PLAY approval was not confirmed.');
      setAllowance(MAX_APPROVAL.toString());
      await refresh();
      setMessage('PLAY approved. Your AseFlip controls are ready.'); setMessageTone('success');
      return true;
    } catch (error) { setMessage(String(error?.message || error)); setMessageTone('warning'); return false; }
    finally { setBusy(false); }
  }

  async function play({ approvalConfirmed = false } = {}) {
    if (!walletConnected) { openConnect(); return false; }
    if (!configured || !accounting) { setMessage('Loading the PLAY game contract…'); setMessageTone('warning'); return false; }
    if (pending) { setMessage('Finish your previous PLAY round first.'); setMessageTone('warning'); return false; }
    const amount = selectedAmount;
    if (!ALLOWED_STAKES.has(String(stakeInput).trim()) || amount < MIN_STAKE || amount > MAX_STAKE) { setMessage('Choose a supported PLAY stake: 500, 1,000, 2,000, 5,000 or 10,000.'); setMessageTone('warning'); return false; }
    if (walletPlayBalance < MIN_HOLDING) { setMessage('Your wallet must hold at least 5,000 PLAY.'); setMessageTone('warning'); return false; }
    if (walletPlayBalance < amount) { setMessage('Your PLAY balance is lower than this wager.'); setMessageTone('warning'); return false; }
    if (!multiplierAllowed || maxPayout > MAX_GROSS_PAYOUT) { setMessage('Choose a supported multiplier and keep the gross payout at or below 50,000 PLAY.'); setMessageTone('warning'); return false; }
    if (!approvalReady && !approvalConfirmed) { setMessage('PLAY allowance approval is required before the first wager.'); setMessageTone('warning'); return false; }
    if (accounting.paused || !ledgerReady || !bankrollReady) { setMessage('PLAY bankroll cannot cover this payout right now.'); setMessageTone('warning'); return false; }
    setBusy(true); setMessage('Confirm your PLAY wager in your wallet…'); setMessageTone('info');
    try {
      const id = Array.from(window.crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      const seed = Array.from(window.crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
      const txHash = await gameContract.call('playPlay', [id, seed, amount.toString(), multiplierHundredths.toString()], '0');
      if (!txHash) throw new Error('Wallet did not return a wager transaction hash.');
      // Match native ASE Flip: persist the submitted transaction immediately and
      // let the pending-round watcher detect on-chain confirmation in parallel.
      setPending({ id, txHash, stake: amount.toString(), multiplier: multiplierHundredths.toString(), submittedAt: Date.now(), confirmed: false });
      setPendingPlay(null);
      setLastRound(null);
      setMessage('PLAY WAGER SUBMITTED · CONFIRMING ON-CHAIN…'); setMessageTone('info');
      refresh().catch(() => {});
      return true;
    } catch (error) { setMessage(String(error?.message || error)); setMessageTone('warning'); return false; }
    finally { setBusy(false); refreshNativeBalance(); }
  }

  async function settlePending() {
    if (!pending?.id || !readyToSettle || busy) return false;
    if (!walletConnected) { openConnect(); return false; }
    setBusy(true); setMessage('Confirm settlement in your wallet…'); setMessageTone('info');
    try {
      const txHash = await gameContract.call('settlePlay', [pending.id], '0');
      if (!txHash) throw new Error('Wallet did not return a settlement transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error('PLAY settlement was not confirmed.');
      const play = parseResult(await gameContract.view('getPlay', [pending.id]));
      if (!play || !roundIsSettled(play)) throw new Error('Settlement sent; waiting for the confirmed result to appear.');
      setLastRound(normalizeRound(play, pending.id));
      setPending(null); setPendingPlay(null);
      const won = play.won === true || ['won', 'win'].includes(roundStatus(play));
      setMessage(won ? 'PLAY WON · PAYOUT CONFIRMED' : 'ROUND COMPLETE · TRY AGAIN');
      setMessageTone(won ? 'success' : 'info');
      await refresh();
      return true;
    } catch (error) { setMessage(String(error?.message || error)); setMessageTone('warning'); return false; }
    finally { setBusy(false); refreshNativeBalance(); }
  }

  async function refundPending() {
    if (!pending?.id || !refundReady || busy) return false;
    if (!walletConnected) { openConnect(); return false; }
    setBusy(true); setMessage('Confirm the full-stake refund in your wallet…'); setMessageTone('info');
    try {
      const txHash = await gameContract.call('refundPlay', [pending.id], '0');
      if (!txHash) throw new Error('Wallet did not return a refund transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error('PLAY refund was not confirmed.');
      const play = parseResult(await gameContract.view('getPlay', [pending.id]));
      setLastRound(normalizeRound(play || {}, pending.id));
      setPending(null); setPendingPlay(null);
      setMessage('Full PLAY stake refunded.'); setMessageTone('success');
      await refresh();
      return true;
    } catch (error) { setMessage(String(error?.message || error)); setMessageTone('warning'); return false; }
    finally { setBusy(false); refreshNativeBalance(); }
  }

  const readiness = !configured ? 'CONTRACT NOT CONFIGURED'
    : !accounting ? 'LOADING GAME'
      : accounting.paused ? 'WAGERING PAUSED'
        : !ledgerReady ? 'BANKROLL CHECK'
          : 'TESTNET READY';

  return {
    configured, busy, message, messageTone, readError, contractOwner, contractConfig, isOwner, fundBankroll, tokenBalance, allowance, accounting,
    contractTokenBalance, block, pending, pendingPlay, lastRound,
    approvalReady, canBet, eligibleByHolding, bankrollReady, readyToSettle, refundReady,
    // Keep the leaderboard collection render-safe until the volume-board reader is wired in.
    leaderboard: [],
    readiness, refresh, approveGame, play, settlePending, refundPending,
  };
}
