import { useCallback, useEffect, useMemo, useState } from 'react';
import { ase1ToHex } from '@asentum/connect';

const UNIT = 10n ** 18n;
const MIN_STAKE = 500n * UNIT;
const MAX_STAKE = 10000n * UNIT;
const MIN_HOLDING = 5000n * UNIT;
const MAX_GROSS_PAYOUT = 50000n * UNIT;
const MAX_APPROVAL = MAX_STAKE;
const ALLOWED_MULTIPLIERS = new Set(['150', '200', '250', '300', '450', '500']);

function parsePlayAmount(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,18})?$/.test(raw)) throw new Error('Enter a PLAY amount with up to 18 decimal places.');
  const [whole, fraction = ''] = raw.split('.');
  const amount = BigInt(whole) * UNIT + BigInt((fraction + '0'.repeat(18)).slice(0, 18));
  if (amount % 100n !== 0n) throw new Error('PLAY amount must be divisible by 100 base units (up to 16 decimal places).');
  return amount;
}

function parseResult(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return value; }
  }
  return value;
}

function randomHex(bytes = 32) {
  if (!window.crypto?.getRandomValues) throw new Error('Secure browser randomness is unavailable.');
  const buffer = new Uint8Array(bytes);
  window.crypto.getRandomValues(buffer);
  return Array.from(buffer, (value) => value.toString(16).padStart(2, '0')).join('');
}

/**
 * Headless $PLAY wager controller. The ASE Flip screen owns all visuals and
 * passes its existing stake/multiplier inputs into this hook.
 */
export function usePlayFlipV3({
  client,
  gameContract,
  tokenContract,
  contractAddress = '',
  relayerReady = false,
  walletConnected = false,
  walletAddress = '',
  stakeInput = '1',
  multiplier = 2,
  enabled = false,
  openConnect = () => {},
  waitForReceipt,
  refreshNativeBalance = () => {},
}) {
  const gameAddress = String(contractAddress || '').trim();
  const gameAddressHex = useMemo(() => {
    if (!gameAddress) return '';
    try { return gameAddress.toLowerCase().startsWith('ase1') ? ase1ToHex(gameAddress).toLowerCase() : gameAddress.toLowerCase(); }
    catch { return ''; }
  }, [gameAddress]);
  const walletHex = String(walletAddress || '').toLowerCase();
  const configured = Boolean(gameAddress && gameContract?.view && gameContract?.call);
  const storageKey = `aseplay:playflip-v3:pending:${walletHex || 'unconnected'}`;

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('PLAY wagering is locked until the game contract and house reveal service are configured.');
  const [messageTone, setMessageTone] = useState('info');
  const [tokenBalance, setTokenBalance] = useState('0');
  const [allowance, setAllowance] = useState('0');
  const [config, setConfig] = useState(null);
  const [accounting, setAccounting] = useState(null);
  const [queue, setQueue] = useState(null);
  const [period, setPeriod] = useState('0');
  const [leaderboard, setLeaderboard] = useState([]);
  const [myVolume, setMyVolume] = useState('0');
  const [owner, setOwner] = useState('');
  const [pending, setPending] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem(storageKey) || 'null'); }
    catch { return null; }
  });
  const [pendingStorageKey, setPendingStorageKey] = useState(storageKey);
  const [lastRound, setLastRound] = useState(null);

  useEffect(() => {
    try { setPending(JSON.parse(window.localStorage.getItem(storageKey) || 'null')); }
    catch { setPending(null); }
    setPendingStorageKey(storageKey);
  }, [storageKey]);

  useEffect(() => {
    // Don't write the previous wallet's pending round into a newly selected
    // wallet's storage slot while the key-change read is still being applied.
    if (pendingStorageKey !== storageKey) return;
    try {
      if (pending) window.localStorage.setItem(storageKey, JSON.stringify(pending));
      else window.localStorage.removeItem(storageKey);
    } catch { /* local storage is only a recovery convenience */ }
  }, [pending, pendingStorageKey, storageKey]);

  const refresh = useCallback(async () => {
    if (walletConnected && walletHex) {
      const tokenReads = await Promise.allSettled([
        tokenContract.view('balanceOf', [walletHex]),
        configured ? tokenContract.view('allowance', [walletHex, gameAddressHex]) : Promise.resolve('0'),
      ]);
      if (tokenReads[0].status === 'fulfilled') setTokenBalance(String(tokenReads[0].value || '0'));
      if (tokenReads[1].status === 'fulfilled') setAllowance(String(tokenReads[1].value || '0'));
    }
    if (!configured) return;

    const reads = await Promise.allSettled([
      gameContract.view('getConfig', []),
      gameContract.view('getAccounting', []),
      gameContract.view('getCommitQueue', []),
      gameContract.view('getCurrentPeriod', []),
      gameContract.view('getOwner', []),
    ]);
    if (reads[0].status === 'fulfilled') setConfig(parseResult(reads[0].value));
    if (reads[1].status === 'fulfilled') setAccounting(parseResult(reads[1].value));
    if (reads[2].status === 'fulfilled') setQueue(parseResult(reads[2].value));
    if (reads[3].status === 'fulfilled') setPeriod(String(reads[3].value || '0'));
    if (reads[4].status === 'fulfilled') setOwner(String(reads[4].value || ''));

    const currentPeriod = reads[3].status === 'fulfilled' ? String(reads[3].value || '0') : period;
    const boardCalls = [gameContract.view('leaderboard', [currentPeriod, '0', '10'])];
    if (walletConnected && walletHex) boardCalls.push(gameContract.view('getPeriodVolume', [currentPeriod, walletHex]));
    const boardReads = await Promise.allSettled(boardCalls);
    if (boardReads[0].status === 'fulfilled') {
      const board = parseResult(boardReads[0].value);
      setLeaderboard(Array.isArray(board?.rows) ? board.rows : []);
    }
    if (boardReads[1]?.status === 'fulfilled') setMyVolume(String(boardReads[1].value || '0'));
  }, [walletConnected, walletHex, tokenContract, configured, gameAddressHex, gameContract, period]);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh().catch((error) => {
      setMessage(String(error?.message || error));
      setMessageTone('error');
    });
    const interval = window.setInterval(() => refresh().catch(() => {}), 12000);
    return () => window.clearInterval(interval);
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !pending?.id || !configured) return undefined;
    let stopped = false;
    const check = async () => {
      try {
        const raw = await gameContract.view('getPlay', [pending.id]);
        const round = parseResult(raw);
        if (!round || stopped) return;
        if (round.status && round.status !== 'pending') {
          setLastRound(round);
          setPending(null);
          setMessage(`Round ${String(round.status).toUpperCase()} · payout ${round.payout || '0'} base units · period ${round.period || '—'}`);
          setMessageTone(round.status === 'won' || round.status === 'forced' ? 'success' : 'info');
          refresh().catch(() => {});
        }
      } catch { /* keep the pending round recoverable while RPC reads catch up */ }
    };
    check();
    const interval = window.setInterval(check, 3500);
    return () => { stopped = true; window.clearInterval(interval); };
  }, [enabled, pending?.id, configured, gameContract, refresh]);

  const selectedAmount = useMemo(() => {
    try { return parsePlayAmount(stakeInput); } catch { return 0n; }
  }, [stakeInput]);
  const multiplierHundredths = BigInt(Math.round(Number(multiplier) * 100));
  const maxPayout = selectedAmount * multiplierHundredths / 100n;
  const approvalReady = configured && selectedAmount > 0n && BigInt(allowance || '0') >= selectedAmount;
  const queueReady = Boolean(queue
    && BigInt(queue.queued || '0') > 0n
    && BigInt(queue.currentBlock || '0') >= BigInt(queue.nextMatureAtBlock || '0'));
  const isOwner = Boolean(walletHex && owner && owner.toLowerCase() === walletHex);
  const walletPlayBalance = BigInt(tokenBalance || '0');
  const eligibleByHolding = walletPlayBalance >= MIN_HOLDING;
  const multiplierAllowed = ALLOWED_MULTIPLIERS.has(multiplierHundredths.toString());
  const canBet = configured && relayerReady && walletConnected && enabled && !busy && !pending
    && !accounting?.paused && queueReady
    && selectedAmount >= MIN_STAKE && selectedAmount <= MAX_STAKE
    && multiplierAllowed
    && maxPayout > 0n && maxPayout <= MAX_GROSS_PAYOUT
    && eligibleByHolding && walletPlayBalance >= selectedAmount
    && approvalReady
    && accounting?.accountingInvariantOk === true;

  async function approveGame() {
    if (!walletConnected) { openConnect(); return false; }
    if (!configured) {
      setMessage('The $PLAY ASE Flip contract is not deployed/configured in this preview yet.');
      setMessageTone('warning');
      return false;
    }
    setBusy(true);
    setMessage('Confirm the one-time PLAY allowance in your wallet…');
    setMessageTone('info');
    try {
      const txHash = await tokenContract.call('approve', [gameAddressHex, MAX_APPROVAL.toString()], '0');
      if (!txHash) throw new Error('The wallet did not return an approval transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error(`PLAY approval did not confirm: ${receipt?.error || txHash}`);
      await refresh();
      setMessage('PLAY approval confirmed. The same ASE Flip controls are ready to use.');
      setMessageTone('success');
      return true;
    } catch (error) {
      setMessage(String(error?.message || error));
      setMessageTone('error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function play() {
    if (!walletConnected) { openConnect(); return false; }
    if (!configured) {
      setMessage('The $PLAY ASE Flip contract is not deployed/configured in this preview yet. No wager was sent.');
      setMessageTone('warning');
      return false;
    }
    if (!relayerReady) {
      setMessage('The PLAY house reveal relayer is not configured yet. Wagers are disabled to protect pending rounds.');
      setMessageTone('warning');
      return false;
    }
    if (pending) {
      setMessage('Your previous PLAY round is still pending. Wait for it to settle before starting another.');
      setMessageTone('warning');
      return false;
    }
    let amount;
    try { amount = parsePlayAmount(stakeInput); }
    catch (error) { setMessage(String(error?.message || error)); setMessageTone('warning'); return false; }
    if (amount < MIN_STAKE || amount > MAX_STAKE) {
      setMessage('PLAY stakes must be between 500 and 10,000 PLAY.');
      setMessageTone('warning');
      return false;
    }
    if (BigInt(tokenBalance || '0') < MIN_HOLDING) {
      setMessage('You must hold at least 5,000 PLAY in your wallet to wager with PLAY.');
      setMessageTone('warning');
      return false;
    }
    if (amount > BigInt(tokenBalance || '0')) {
      setMessage('Your PLAY balance is too low for this wager.');
      setMessageTone('warning');
      return false;
    }
    if (!ALLOWED_MULTIPLIERS.has(multiplierHundredths.toString())) {
      setMessage('Choose one of the available multipliers: 1.5x, 2x, 2.5x, 3x, 4.5x or 5x.');
      setMessageTone('warning');
      return false;
    }
    if (maxPayout > MAX_GROSS_PAYOUT) {
      setMessage('The maximum PLAY payout is 50,000 PLAY.');
      setMessageTone('warning');
      return false;
    }
    if (!approvalReady) {
      setMessage('Approve a PLAY allowance for ASE Flip. Wagers use one wallet transaction until the allowance is spent.');
      setMessageTone('warning');
      return false;
    }
    if (accounting?.paused) {
      setMessage('PLAY wagering is paused by the game contract.');
      setMessageTone('warning');
      return false;
    }
    if (!queue || BigInt(queue.queued || '0') < 1n) {
      setMessage('The house seed queue is empty. No wager was sent.');
      setMessageTone('warning');
      return false;
    }
    if (BigInt(queue.currentBlock || '0') < BigInt(queue.nextMatureAtBlock || '0')) {
      setMessage(`The next committed seed matures at block ${queue.nextMatureAtBlock}. No wager was sent.`);
      setMessageTone('warning');
      return false;
    }
    if (accounting?.accountingInvariantOk !== true) {
      setMessage('The PLAY bankroll cannot currently cover reserved payouts. No wager was sent.');
      setMessageTone('warning');
      return false;
    }
    setBusy(true);
    setMessage('Confirm your PLAY wager in the wallet…');
    setMessageTone('info');
    try {
      const playId = randomHex(16);
      const playerSeed = randomHex(32);
      const multHundredths = String(Math.round(Number(multiplier) * 100));
      const txHash = await gameContract.call('betToken', [playId, playerSeed, multHundredths, amount.toString()], '0');
      if (!txHash) throw new Error('The wallet did not return a wager transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error(`PLAY wager did not confirm: ${receipt?.error || txHash}`);
      setPending({ id: playId, txHash, stake: amount.toString(), multiplier: multHundredths, submittedAt: Date.now() });
      setLastRound(null);
      setMessage('Wager confirmed. Waiting for a house relayer to submit the reveal; you do not need to sign a second settlement transaction.');
      setMessageTone('success');
      await refresh();
      return true;
    } catch (error) {
      setMessage(String(error?.message || error));
      setMessageTone('error');
      return false;
    } finally {
      setBusy(false);
      refreshNativeBalance();
    }
  }

  async function emergencyRecover() {
    if (!isOwner || !configured || busy) return false;
    const confirmed = window.confirm('Emergency action: pause new PLAY wagers and recover only unreserved PLAY plus native ASE held by this game contract. Pending player payout reserves remain protected. Continue?');
    if (!confirmed) return false;
    setBusy(true);
    setMessage('Preparing emergency pause and recovery…');
    setMessageTone('warning');
    try {
      const aseWei = await client.balanceOf(gameAddress);
      const txHash = await gameContract.call('emergencyRecover', [walletHex, String(aseWei || '0')], '0');
      if (!txHash) throw new Error('The wallet did not return an emergency transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error(`Emergency action did not confirm: ${receipt?.error || txHash}`);
      await refresh();
      refreshNativeBalance();
      setMessage('Emergency action confirmed. New PLAY wagers are paused; outstanding player reserves remain protected.');
      setMessageTone('success');
      return true;
    } catch (error) {
      setMessage(String(error?.message || error));
      setMessageTone('error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const readiness = !configured ? 'CONTRACT NOT CONFIGURED'
    : accounting?.paused ? 'WAGERING PAUSED'
      : !queue || BigInt(queue.queued || '0') === 0n ? 'SEED QUEUE EMPTY'
        : BigInt(queue.currentBlock || '0') < BigInt(queue.nextMatureAtBlock || '0') ? 'WAITING FOR SEED'
          : 'TESTNET READY';

  return {
    configured, relayerReady, busy, message, messageTone, tokenBalance, allowance, config,
    accounting, queue, period, leaderboard, myVolume, owner, pending, lastRound,
    isOwner, approvalReady, queueReady, canBet, eligibleByHolding,
    minimumHolding: MIN_HOLDING.toString(), readiness,
    refresh, approveGame, play, emergencyRecover,
  };
}
