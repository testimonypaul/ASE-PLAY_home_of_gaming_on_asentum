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

export function usePlayFlipV3({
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
  const configured = Boolean(gameAddress && gameAddressHex && gameContract?.view && gameContract?.call);
  const storageKey = `aseplay:playflip-v3:pending:${walletHex || 'unconnected'}`;

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Connect your wallet to play.');
  const [messageTone, setMessageTone] = useState('info');
  const [tokenBalance, setTokenBalance] = useState('0');
  const [allowance, setAllowance] = useState('0');
  const [accounting, setAccounting] = useState(null);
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
    if (walletConnected && walletHex) {
      const reads = await Promise.allSettled([
        tokenContract.view('balanceOf', [walletHex]),
        configured ? tokenContract.view('allowance', [walletHex, gameAddressHex]) : Promise.resolve('0'),
      ]);
      if (reads[0].status === 'fulfilled') setTokenBalance(String(reads[0].value || '0'));
      if (reads[1].status === 'fulfilled') setAllowance(String(reads[1].value || '0'));
    }
    if (!configured) return;
    const reads = await Promise.allSettled([
      gameContract.view('getAccounting', []),
      gameContract.view('getBlock', []),
      tokenContract.view('balanceOf', [gameAddressHex]),
    ]);
    if (reads[0].status === 'fulfilled') setAccounting(parseResult(reads[0].value));
    if (reads[1].status === 'fulfilled') setBlock(parseResult(reads[1].value));
    if (reads[2].status === 'fulfilled') setContractTokenBalance(String(reads[2].value || '0'));
  }, [walletConnected, walletHex, tokenContract, configured, gameAddressHex, gameContract]);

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
      try {
        const [raw, blockRaw] = await Promise.all([
          gameContract.view('getPlay', [pending.id]),
          gameContract.view('getBlock', []),
        ]);
        if (stopped) return;
        const play = parseResult(raw);
        const current = parseResult(blockRaw);
        setPendingPlay(play);
        setBlock(current);
        if (play && play.status === 'settled') {
          setLastRound({ ...play, id: play.playId || pending.id, stake: play.stakeBaseUnits, payout: play.payoutBaseUnits });
          setPending(null);
          setMessage(play.won ? 'PLAY WON · PAYOUT CONFIRMED' : 'ROUND COMPLETE · TRY AGAIN');
          setMessageTone(play.won ? 'success' : 'info');
          refresh().catch(() => {});
        } else if (play && play.status === 'refunded') {
          setLastRound({ ...play, id: play.playId || pending.id, stake: play.stakeBaseUnits, payout: play.payoutBaseUnits });
          setPending(null);
          setMessage('PLAY STAKE REFUNDED');
          setMessageTone('info');
          refresh().catch(() => {});
        } else if (play?.status === 'pending') {
          const currentBlock = asBigInt(current?.blockNumber);
          const settleAt = asBigInt(play.settleAfterBlock);
          setMessage(currentBlock >= settleAt ? 'ROUND READY · SETTLE YOUR RESULT' : 'WAGER CONFIRMED · WAITING FOR BLOCK MATURITY');
          setMessageTone('info');
        }
      } catch { /* keep the round recoverable while RPC catches up */ }
    };
    check();
    const timer = window.setInterval(check, 2500);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [enabled, pending?.id, configured, gameContract, refresh]);

  const selectedAmount = useMemo(() => { try { return parseAmount(stakeInput); } catch { return 0n; } }, [stakeInput]);
  const multiplierHundredths = BigInt(Math.round(Number(multiplier) * 100));
  const maxPayout = selectedAmount * multiplierHundredths / 100n;
  const approvalReady = configured && selectedAmount > 0n && asBigInt(allowance) >= selectedAmount;
  const walletPlayBalance = asBigInt(tokenBalance);
  const tracked = asBigInt(accounting?.trackedBalanceBaseUnits);
  const reserved = asBigInt(accounting?.reservedPayoutBaseUnits);
  const actual = asBigInt(contractTokenBalance);
  const ledgerReady = Boolean(accounting?.ledgerInvariantOk === true && tracked >= reserved && actual >= tracked);
  const bankrollReady = ledgerReady && tracked + selectedAmount >= reserved + maxPayout;
  const eligibleByHolding = walletPlayBalance >= MIN_HOLDING;
  const stakeAllowed = ALLOWED_STAKES.has(String(stakeInput).trim());
  const multiplierAllowed = ALLOWED_MULTIPLIERS.has(multiplierHundredths.toString());
  const currentBlock = asBigInt(block?.blockNumber);
  const settleAfterBlock = asBigInt(pendingPlay?.settleAfterBlock || pending?.settleAfterBlock);
  const refundAfterBlock = asBigInt(pendingPlay?.refundAfterBlock || pending?.refundAfterBlock);
  const readyToSettle = Boolean(pending && pendingPlay?.status === 'pending' && currentBlock >= settleAfterBlock && settleAfterBlock > 0n);
  const refundReady = Boolean(pending && pendingPlay?.status === 'pending' && currentBlock >= refundAfterBlock && refundAfterBlock > 0n);
  const canBet = configured && walletConnected && enabled && !busy && !pending
    && accounting && !accounting.paused && bankrollReady
    && stakeAllowed && selectedAmount >= MIN_STAKE && selectedAmount <= MAX_STAKE
    && multiplierAllowed && maxPayout > 0n && maxPayout <= MAX_GROSS_PAYOUT
    && eligibleByHolding && walletPlayBalance >= selectedAmount && approvalReady;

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
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error('PLAY wager transaction was not confirmed.');
      setPending({ id, txHash, stake: amount.toString(), multiplier: multiplierHundredths.toString(), submittedAt: Date.now() });
      setPendingPlay({ status: 'pending' });
      setLastRound(null);
      setMessage('Wager confirmed. Waiting for the same three-block result window as ASE Flip.'); setMessageTone('success');
      await refresh();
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
      if (!play || play.status !== 'settled') throw new Error('Settlement sent; waiting for the confirmed result to appear.');
      setLastRound({ ...play, id: play.playId || pending.id, stake: play.stakeBaseUnits, payout: play.payoutBaseUnits });
      setPending(null); setPendingPlay(null);
      setMessage(play.won ? 'PLAY WON · PAYOUT CONFIRMED' : 'ROUND COMPLETE · TRY AGAIN');
      setMessageTone(play.won ? 'success' : 'info');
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
      setLastRound({ ...play, id: play?.playId || pending.id, stake: play?.stakeBaseUnits, payout: play?.payoutBaseUnits });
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
    configured, busy, message, messageTone, tokenBalance, allowance, accounting,
    contractTokenBalance, block, pending, pendingPlay, lastRound,
    approvalReady, canBet, eligibleByHolding, bankrollReady, readyToSettle, refundReady,
    // Keep the leaderboard collection render-safe until the volume-board reader is wired in.
    leaderboard: [],
    readiness, refresh, approveGame, play, settlePending, refundPending,
  };
}
