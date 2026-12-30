import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAsentum } from '@asentum/connect';

const PLAY_TOKEN_ADDRESS = 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
const UNIT = 10n ** 18n;
const MIN_BALANCE = 5000n * UNIT;
const STAKES = [500n, 1000n, 2000n, 5000n, 10000n].map((n) => n * UNIT);
const MULTIPLIERS = ['150', '200', '250', '300', '450', '500'];

function randomHex(bytes) {
  if (!window.crypto || !window.crypto.getRandomValues) throw new Error('Secure browser randomness is unavailable.');
  const data = new Uint8Array(bytes);
  window.crypto.getRandomValues(data);
  return Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value) {
  if (!window.crypto || !window.crypto.subtle) throw new Error('Secure SHA-256 is unavailable in this browser.');
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function amountToBaseUnits(value) {
  const input = String(value || '').trim();
  if (!/^\d+(?:\.\d{1,18})?$/.test(input)) throw new Error('Enter a PLAY amount with up to 18 decimal places.');
  const parts = input.split('.');
  return BigInt(parts[0]) * UNIT + BigInt(((parts[1] || '') + '0'.repeat(18)).slice(0, 18) || '0');
}

function formatPlay(value, decimals = 2) {
  try {
    const amount = BigInt(String(value || '0'));
    const whole = amount / UNIT;
    const fraction = String(amount % UNIT).padStart(18, '0').slice(0, decimals);
    return decimals ? String(whole) + '.' + fraction.padEnd(decimals, '0') : String(whole);
  } catch {
    return decimals ? '0.' + '0'.repeat(decimals) : '0';
  }
}

function loadSavedRound(wallet) {
  if (!wallet) return null;
  try {
    const raw = window.localStorage.getItem('aseflip:play:pending:' + wallet.toLowerCase());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveRound(wallet, round) {
  if (!wallet) return;
  try {
    const key = 'aseflip:play:pending:' + wallet.toLowerCase();
    if (round) window.localStorage.setItem(key, JSON.stringify(round));
    else window.localStorage.removeItem(key);
  } catch {
    // The active tab can still finish a round without persistent storage.
  }
}

function Chip({ active = false, onClick, children, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`aseflip-chip px-2.5 py-1 rounded-lg text-[11px] font-extrabold font-mono border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${active ? 'is-active bg-indigo-500/20 border-indigo-400/60 text-indigo-200' : 'bg-[#050711] border-slate-800 text-slate-400 hover:border-indigo-500/40 hover:text-slate-200'}`}
    >{children}</button>
  );
}

const ROUND_STEPS = ['Stake', 'Wait', 'Reveal', 'Result'];
const PHASE_PROGRESS = { idle: -1, approve: 0, wait: 1, reveal: 2, done: 3 };

function PlayRoundSteps({ phase, outcome }) {
  const progress = PHASE_PROGRESS[phase] ?? -1;
  if (progress < 0) return null;
  return (
    <div className={`aseflip-round-steps ${phase === 'done' ? 'is-finished' : ''}`} role="group" aria-label="Round progress">
      {ROUND_STEPS.map((label, index) => {
        const isResult = phase === 'done' && index === 3;
        const complete = index < progress || isResult;
        const active = index === progress && phase !== 'done';
        const resultClass = isResult ? (outcome === true ? 'is-win' : outcome === false ? 'is-loss' : 'is-neutral') : '';
        return (
          <React.Fragment key={label}>
            <div className={`aseflip-round-step ${complete ? 'is-complete' : ''} ${active ? 'is-active' : ''} ${isResult ? 'is-result' : ''} ${resultClass}`} aria-current={active ? 'step' : undefined}>
              <span className="aseflip-round-step-marker" aria-hidden="true"><span>{complete ? '✓' : index + 1}</span></span>
              <span className="aseflip-round-step-label">{label}</span>
            </div>
            {index < ROUND_STEPS.length - 1 ? <span className={`aseflip-round-connector ${index < progress ? 'is-complete' : ''}`} aria-hidden="true"><span /></span> : null}
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default function AseFlipPlay({
  contractAddress = '',
  connected = false,
  walletAddress = '',
  openConnect,
  vaultActive = false,
  vaultCall,
  waitForReceipt,
  onRoundSettled,
}) {
  const client = useAsentum();
  const clientRef = useRef(client);
  clientRef.current = client;
  const [stakeInput, setStakeInput] = useState('500');
  const [multiplier, setMultiplier] = useState('200');
  const [walletBalance, setWalletBalance] = useState('0');
  const [policy, setPolicy] = useState(null);
  const [accounting, setAccounting] = useState(null);
  const [resolver, setResolver] = useState('');
  const [paused, setPaused] = useState(false);
  const [currentBlock, setCurrentBlock] = useState(null);
  const [pending, setPending] = useState(() => loadSavedRound(walletAddress));
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('READY TO FLIP');
  const [error, setError] = useState('');
  const [phase, setPhase] = useState('idle');
  const [recent, setRecent] = useState([]);
  const [manualResumeRequired, setManualResumeRequired] = useState(false);
  const [autoResumeTick, setAutoResumeTick] = useState(0);
  const autoResumeAttemptedRef = useRef('');

  const stakeValid = /^\d+(?:\.\d{1,18})?$/.test(String(stakeInput || ''));
  const stakeValue = useMemo(() => { try { return amountToBaseUnits(stakeInput || '0'); } catch { return 0n; } }, [stakeInput]);
  const multiplierValue = useMemo(() => BigInt(multiplier), [multiplier]);
  const grossPayout = useMemo(() => stakeValue * multiplierValue / 100n, [stakeValue, multiplierValue]);
  const winChance = 10000 / Number(multiplier);
  const walletKey = String(walletAddress || '').toLowerCase();
  const isResolver = Boolean(walletKey && resolver && walletKey === String(resolver).toLowerCase());
  const tokenMatches = !policy || String(policy.tokenAddress || PLAY_TOKEN_ADDRESS).toLowerCase() === PLAY_TOKEN_ADDRESS.toLowerCase();
  const configReady = Boolean(contractAddress && policy && accounting && accounting.initialized === true && tokenMatches);
  const walletHasMinimum = BigInt(walletBalance || '0') >= MIN_BALANCE;
  const bankrollReady = Boolean(accounting && BigInt(accounting.trackedBalanceBaseUnits || '0') + stakeValue >= BigInt(accounting.reservedPayoutBaseUnits || '0') + grossPayout);
  const payoutCap = policy && policy.maximumGrossPayout != null ? BigInt(policy.maximumGrossPayout) : 50000n * UNIT;
  const stakeWithinWallet = stakeValue <= BigInt(walletBalance || '0');
  const payoutWithinCap = grossPayout <= payoutCap;
  const refundReady = Boolean(pending && currentBlock !== null && Number(pending.refundAfterBlock || 0) > 0 && currentBlock >= Number(pending.refundAfterBlock));

  useEffect(() => {
    setPending(loadSavedRound(walletAddress));
    setResult(null);
    setManualResumeRequired(false);
    autoResumeAttemptedRef.current = '';
  }, [walletAddress]);

  const readView = useCallback((method, args = []) => clientRef.current.view(contractAddress, method, args), [contractAddress]);
  const readToken = useCallback((method, args = []) => clientRef.current.view(PLAY_TOKEN_ADDRESS, method, args), []);

  const writeCall = useCallback((target, method, args = []) => {
    if (!connected) throw new Error('Connect your Asentum wallet first.');
    if (vaultActive) {
      if (typeof vaultCall !== 'function') throw new Error('AseVault transaction bridge is unavailable.');
      return vaultCall(target, method, args, '0');
    }
    return clientRef.current.call(target, method, args, '0');
  }, [connected, vaultActive, vaultCall]);

  const sendAndConfirm = useCallback(async (target, method, args, label) => {
    setStatus(label + ' — CONFIRM IN YOUR WALLET');
    const txHash = await writeCall(target, method, args);
    if (typeof txHash !== 'string' || !txHash) throw new Error(label + ' did not return a transaction hash.');
    setStatus(label + ' — WAITING FOR FINALITY');
    const receipt = await waitForReceipt(txHash, 120000);
    if (!receipt || receipt.success !== true) throw new Error(label + ' transaction did not finalize successfully.');
    return txHash;
  }, [writeCall, waitForReceipt]);

  const refresh = useCallback(async () => {
    if (!contractAddress) {
      setAccounting(null);
      setPolicy(null);
      setError('Add VITE_ASEFLIP_PLAY_CONTRACT_ADDRESS to Cloudflare Pages Preview variables, then redeploy this preview.');
      return;
    }
    const reads = await Promise.allSettled([
      readView('getPolicy'), readView('getAccounting'), readView('getResolver'),
      readView('getPaused'), readView('getBlock'), readView('getTokenAddress'),
    ]);
    const value = (index) => reads[index].status === 'fulfilled' ? reads[index].value : null;
    setPolicy(value(0));
    setAccounting(value(1));
    setResolver(String(value(2) || '').toLowerCase());
    setPaused(value(3) === true);
    const height = Number(value(4) && value(4).blockNumber);
    setCurrentBlock(Number.isFinite(height) ? height : null);
    const deployedToken = String(value(5) || '').toLowerCase();
    if (deployedToken && deployedToken !== PLAY_TOKEN_ADDRESS.toLowerCase()) {
      setError('This contract reports a different token address. Do not approve it.');
    } else if (reads[1].status === 'rejected') {
      setError(String(reads[1].reason && reads[1].reason.message || 'Could not read contract accounting. Confirm that init succeeded.'));
    } else {
      setError('');
    }
    if (connected && walletAddress) {
      const tokenBalance = await readToken('balanceOf', [walletAddress]).catch(() => '0');
      setWalletBalance(String(tokenBalance || '0'));
    } else {
      setWalletBalance('0');
    }
  }, [contractAddress, connected, walletAddress, readView, readToken]);

  // Wait for a confirmed write to become visible to RPC reads instead of
  // stopping the round and asking the player to press Continue.
  async function waitForView(method, args, predicate, timeoutMs = 20000, pollMs = 500) {
    const deadline = Date.now() + timeoutMs;
    let latest = null;
    while (Date.now() <= deadline) {
      try {
        latest = await readView(method, args);
        if (predicate(latest)) return latest;
      } catch {
        // RPC indexing can briefly lag behind a successful transaction receipt.
      }
      await new Promise((resolve) => window.setTimeout(resolve, pollMs));
    }
    return latest;
  }

  // A transaction hash is persisted before receipt polling. If RPC finality or
  // indexing lags, recovery checks that same hash instead of submitting a
  // second approval, commitment, wager, or settlement.
  async function sendRoundStep(round, step, target, method, args, label) {
    const hashKey = step + 'TxHash';
    const confirmedKey = step + 'Confirmed';
    if (round[confirmedKey]) return round[hashKey] || null;

    let txHash = round[hashKey];
    if (!txHash) {
      setStatus(label + ' — CONFIRM IN YOUR WALLET');
      txHash = await writeCall(target, method, args);
      if (typeof txHash !== 'string' || !txHash) throw new Error(label + ' did not return a transaction hash.');
      round[hashKey] = txHash;
      setPending({ ...round });
      saveRound(walletAddress, round);
    }

    setStatus(label + ' — CHECKING TRANSACTION FINALITY');
    const receipt = await waitForReceipt(txHash, 120000);
    if (!receipt) {
      throw new Error(label + ' transaction is still pending. The game will check this same transaction automatically.');
    }
    if (receipt.success !== true) {
      delete round[hashKey];
      delete round[confirmedKey];
      setPending({ ...round });
      saveRound(walletAddress, round);
      throw new Error(label + ' transaction failed on-chain. No duplicate transaction was sent.');
    }

    round[confirmedKey] = true;
    setPending({ ...round });
    saveRound(walletAddress, round);
    return txHash;
  }

  useEffect(() => {
    refresh().catch((cause) => setError(String(cause && cause.message || cause)));
    const timer = window.setInterval(() => refresh().catch(() => {}), 12000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function approveIfNeeded(amount, round) {
    const current = BigInt(await readToken('allowance', [walletAddress, contractAddress]) || '0');
    if (current >= amount) return;
    await sendRoundStep(round, 'approval', PLAY_TOKEN_ADDRESS, 'approve', [contractAddress, amount.toString()], 'APPROVE PLAY');
    const deadline = Date.now() + 20000;
    let next = 0n;
    while (Date.now() <= deadline) {
      next = BigInt(await readToken('allowance', [walletAddress, contractAddress]).catch(() => '0') || '0');
      if (next >= amount) return;
      await new Promise((resolve) => window.setTimeout(resolve, 500));
    }
    throw new Error('PLAY approval is still syncing. The saved round will keep checking automatically.');
  }

  async function finishIfSettled(round, play) {
    if (!play || play.status !== 'settled') return false;
    const won = play.won === true;
    setPhase('done');
    setResult({
      won,
      payout: String(play.payoutBaseUnits || '0'),
      resultHash: String(play.resultHash || ''),
      playId: round.playId,
    });
    setRecent((previous) => [{ id: round.playId, label: won ? 'WIN' : 'LOSS', won }, ...previous.filter((item) => item.id !== round.playId)].slice(0, 6));
    if (typeof onRoundSettled === 'function') onRoundSettled(won);
    setPending(null);
    saveRound(walletAddress, null);
    setManualResumeRequired(false);
    autoResumeAttemptedRef.current = '';
    setStatus(won ? 'YOU WON • PAID ' + formatPlay(play.payoutBaseUnits, 2) + ' PLAY' : 'ROUND LOST • ZERO PLAY FEE');
    await refresh();
    return true;
  }

  async function runOrResumeRound(roundInput) {
    if (busy) return;
    if (!connected || !walletAddress) throw new Error('Connect your Asentum wallet first.');
    if (!configReady) throw new Error('The PLAY contract is not configured or initialized yet.');
    if (!isResolver) throw new Error('For this preview test, connect the resolver wallet that initialized the PLAY contract.');
    if (paused) throw new Error('PLAY wagering is paused in this contract.');
    setBusy(true);
    setError('');
    setResult(null);
    const round = { ...roundInput };
    try {
      setPending(round);
      setManualResumeRequired(false);
      setPhase('approve');
      saveRound(walletAddress, round);
      let play = await readView('getPlay', [round.playId]);
      if (play && play.status === 'settled') {
        await finishIfSettled(round, play);
        return;
      }
      if (play && play.status === 'refunded') {
        setPending(null);
        saveRound(walletAddress, null);
        setStatus('THIS PLAY ROUND WAS REFUNDED');
        await refresh();
        return;
      }
      if (!play) {
        // If a wager hash is already saved, only check that transaction. Never
        // recreate the commitment or send the stake twice while RPC catches up.
        if (round.wagerTxHash) {
          await sendRoundStep(round, 'wager', contractAddress, 'playPlay', [round.playId, round.playerSeed, round.stakeBaseUnits, round.multiplierHundredths], 'PLACE PLAY WAGER');
          play = await waitForView(
            'getPlay',
            [round.playId],
            (value) => Boolean(value && value.status),
            20000
          );
        } else {
          let commit = await readView('getCommit', [round.playId]);
          if (commit && commit.status !== 'available') throw new Error('This round seed commitment is not available. Check the saved transaction before starting another.');
          await approveIfNeeded(BigInt(round.stakeBaseUnits), round);
          if (!commit) {
            if (!round.seedHash) {
              round.seedHash = await sha256Hex('ASEFLIP-PLAY-SEED-V1|' + round.houseSeed);
              setPending({ ...round });
              saveRound(walletAddress, round);
            }
            await sendRoundStep(round, 'commit', contractAddress, 'commitSeed', [walletAddress, round.playId, round.seedHash], 'COMMIT ROUND SEED');
            commit = await waitForView(
              'getCommit',
              [round.playId],
              (value) => Boolean(value && value.status === 'available'),
              20000
            );
          }
          if (!commit || commit.status !== 'available') throw new Error('The seed commitment is not available yet. The saved round will keep checking automatically.');
          await sendRoundStep(round, 'wager', contractAddress, 'playPlay', [round.playId, round.playerSeed, round.stakeBaseUnits, round.multiplierHundredths], 'PLACE PLAY WAGER');
          play = await waitForView(
            'getPlay',
            [round.playId],
            (value) => Boolean(value && value.status),
            20000
          );
        }
      }
      if (!play || play.status !== 'pending') {
        if (play && play.status === 'settled') {
          await finishIfSettled(round, play);
          return;
        }
        throw new Error('The wager is not visible on-chain yet. Keep this round saved and press Continue.');
      }
      round.refundAfterBlock = String(play.refundAfterBlock || round.refundAfterBlock || '');
      round.settleAfterBlock = String(play.settleAfterBlock || round.settleAfterBlock || '');
      setPending(round);
      saveRound(walletAddress, round);
      const settleAt = Number(round.settleAfterBlock);
      if (!Number.isFinite(settleAt) || settleAt <= 0) throw new Error('Could not read the settlement block for this round.');
      setPhase('wait');
      setStatus('PLAY WAGER CONFIRMED — WAITING FOR BLOCK ' + settleAt);
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        const block = await readView('getBlock');
        const height = Number(block && block.blockNumber);
        if (Number.isFinite(height)) {
          setCurrentBlock(height);
          if (height >= settleAt) break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 500));
      }
      const afterWait = await readView('getBlock').catch(() => null);
      if (Number(afterWait && afterWait.blockNumber) < settleAt) {
        throw new Error('The settlement block has not arrived yet. Your saved PLAY round will keep checking automatically.');
      }
      setPhase('reveal');
      setStatus('REVEALING THE COMMITTED SEED — CONFIRM SETTLEMENT');
      try {
        await sendRoundStep(round, 'settlement', contractAddress, 'settlePlay', [round.playId, round.houseSeed], 'SETTLE PLAY ROUND');
      } catch (settlementError) {
        const afterError = await readView('getPlay', [round.playId]).catch(() => null);
        if (!afterError || afterError.status !== 'settled') throw settlementError;
      }
      const settled = await waitForView(
        'getPlay',
        [round.playId],
        (value) => Boolean(value && (value.status === 'settled' || value.status === 'refunded')),
        45000,
        650
      );
      if (settled && settled.status === 'refunded') {
        setPending(null);
        saveRound(walletAddress, null);
        setManualResumeRequired(false);
        setPhase('idle');
        setStatus('THIS PLAY ROUND WAS REFUNDED');
        await refresh();
        return;
      }
      if (!await finishIfSettled(round, settled)) {
        throw new Error('Settlement is still syncing to the game. Your saved PLAY round will keep checking automatically.');
      }
    } catch (cause) {
      const message = String(cause && cause.message || cause);
      if (/rejected|denied|cancel|dismiss/i.test(message)) setManualResumeRequired(true);
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function startRound() {
    if (!connected) {
      if (openConnect) openConnect();
      return;
    }
    if (!configReady) throw new Error('The PLAY contract is not configured or initialized.');
    if (!stakeValid || stakeValue < STAKES[0] || stakeValue > STAKES[STAKES.length - 1]) throw new Error('Choose a PLAY wager between 500 and 10,000 PLAY.');
    if (!stakeWithinWallet) throw new Error('Your PLAY balance is lower than this wager.');
    if (!payoutWithinCap) throw new Error('This payout exceeds the contract maximum.');
    if (!isResolver) throw new Error('For this preview test, connect the resolver wallet that initialized the PLAY contract.');
    if (paused) throw new Error('PLAY wagering is paused in this contract.');
    if (!walletHasMinimum) throw new Error('You need at least 5,000 PLAY in your wallet before wagering.');
    if (!bankrollReady) throw new Error('The house bankroll cannot cover this payout yet.');
    const round = {
      playId: randomHex(16),
      playerSeed: randomHex(32),
      houseSeed: randomHex(32),
      seedHash: '',
      stakeBaseUnits: stakeValue.toString(),
      multiplierHundredths: multiplier,
      settleAfterBlock: '',
      refundAfterBlock: '',
    };
    await runOrResumeRound(round);
  }

  async function resumeRound() {
    if (!pending) return;
    setManualResumeRequired(false);
    autoResumeAttemptedRef.current = '';
    try { await runOrResumeRound(pending); }
    catch (cause) {
      setError(String(cause && cause.message || cause));
      setStatus('ROUND PAUSED — SAVED ROUND NOT CLEARED');
    }
  }

  // Recover saved rounds in the background. Only transient RPC/indexing/block
  // delays are retried automatically; a rejected wallet signature is left for
  // the player to approve manually, so the wallet is never spammed with popups.
  useEffect(() => {
    if (!pending || !pending.playId || !connected || !configReady || !isResolver || paused || busy || manualResumeRequired) return undefined;
    const playId = String(pending.playId);
    if (autoResumeAttemptedRef.current === playId) return undefined;
    const timer = window.setTimeout(async () => {
      if (autoResumeAttemptedRef.current === playId) return;
      autoResumeAttemptedRef.current = playId;
      try {
        await runOrResumeRound(pending);
      } catch (cause) {
        const message = String(cause && cause.message || cause);
        setError(message);
        const walletRejected = /rejected|denied|cancel|dismiss/i.test(message);
        const transient = /not visible|not available yet|not arrived|waiting|pending|sync|temporar|network|rpc|block|timeout|timed out|failed to fetch|gateway|429|stale|could not read/i.test(message);
        if (walletRejected || !transient) {
          setManualResumeRequired(true);
          setStatus('SAVED ROUND NEEDS YOUR ATTENTION — USE CONTINUE TO RESUME');
        } else {
          setStatus('ROUND RECOVERING AUTOMATICALLY…');
          window.setTimeout(() => {
            if (autoResumeAttemptedRef.current === playId) autoResumeAttemptedRef.current = '';
            setAutoResumeTick((value) => value + 1);
          }, 1500);
        }
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [pending && pending.playId, connected, configReady, isResolver, paused, busy, manualResumeRequired, autoResumeTick]);

  async function refundRound() {
    if (!pending || busy) return;
    try {
      setBusy(true);
      setError('');
      await sendAndConfirm(contractAddress, 'refundPlay', [pending.playId], 'REFUND PLAY WAGER');
      const play = await readView('getPlay', [pending.playId]);
      if (!play || play.status !== 'refunded') throw new Error('Refund is not visible on-chain yet. Keep this round and check again.');
      setPending(null);
      saveRound(walletAddress, null);
      setPhase('idle');
      setStatus('FULL REFUND • ' + formatPlay(play.payoutBaseUnits, 2) + ' PLAY RETURNED');
      await refresh();
    } catch (cause) {
      setError(String(cause && cause.message || cause));
    } finally {
      setBusy(false);
    }
  }

  const stakeLabels = ['500', '1K', '2K', '5K', '10K'];
  const multiplierLabels = ['1.5x', '2x', '2.5x', '3x', '4.5x', '5x'];
  const multiplierIndex = Math.max(0, MULTIPLIERS.indexOf(multiplier));
  const maxStakeForMultiplier = (() => {
    const byPayout = payoutCap * 100n / multiplierValue;
    const byBalance = BigInt(walletBalance || '0');
    const hardCap = STAKES[STAKES.length - 1];
    const values = [byPayout, byBalance, hardCap];
    return values.reduce((smallest, value) => value < smallest ? value : smallest, hardCap);
  })();
  const customProblem = !stakeValid || stakeValue < STAKES[0]
    ? 'Minimum wager is 500 PLAY.'
    : stakeValue > STAKES[STAKES.length - 1]
      ? 'Maximum wager is 10,000 PLAY.'
      : !stakeWithinWallet
        ? 'Your wallet balance is lower than this wager.'
        : !payoutWithinCap
          ? 'This wager exceeds the contract payout cap.'
          : !bankrollReady
            ? 'House bankroll is too low for this payout.'
            : '';

  return (
    <>
      {!contractAddress ? (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          PLAY contract not configured. Set <code>VITE_ASEFLIP_PLAY_CONTRACT_ADDRESS</code> in Cloudflare Pages Preview variables.
        </div>
      ) : null}
      {contractAddress && accounting && accounting.initialized !== true ? (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">PLAY contract is configured, but initialization has not been confirmed.</div>
      ) : null}
      {error ? <div role="alert" className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">{error}</div> : null}
      {pending ? (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <span className="flex-1">Saved PLAY round ({formatPlay(pending.stakeBaseUnits, 0)} PLAY · {Number(pending.multiplierHundredths) / 100}x). {manualResumeRequired ? 'A wallet confirmation or network action needs your attention.' : 'The game is checking and settling this round automatically.'} {refundReady ? 'The refund deadline has passed; you may claim the full stake.' : pending.refundAfterBlock ? 'Refund eligibility starts at block ' + pending.refundAfterBlock + '.' : ''}</span>
          <div className="flex items-center gap-3">
            {refundReady ? <button type="button" onClick={refundRound} disabled={busy} className="underline font-extrabold cursor-pointer hover:text-white disabled:opacity-50 whitespace-nowrap">Refund PLAY</button> : null}
            {manualResumeRequired ? <button type="button" onClick={resumeRound} disabled={busy} className="underline font-extrabold cursor-pointer hover:text-white disabled:opacity-50 whitespace-nowrap">Continue</button> : <span className="font-black tracking-wider text-[10px] text-cyan-200 whitespace-nowrap">AUTO-SETTLING</span>}
          </div>
        </div>
      ) : null}

      <main className="aseflip-game-main relative z-10 max-w-4xl mx-auto px-4 py-8 w-full flex-1 flex items-center justify-center">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 w-full items-stretch">
          <div className="aseflip-control-card md:col-span-5 bg-[#0b0e1d]/90 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-6 flex flex-col justify-between shadow-2xl transition-all duration-300 hover:border-indigo-500/30">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-[11px] font-black uppercase tracking-widest text-indigo-400">Your Flip</h2>
                {paused ? <span className="rounded-lg bg-rose-500/15 px-2 py-1 text-[9px] font-black text-rose-300">PAUSED</span> : null}
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <label htmlFor="aseflip-play-stake" className="text-slate-400 font-medium">Wager Amount</label>
                  <button type="button" onClick={() => setStakeInput(formatPlay(maxStakeForMultiplier, 0))} disabled={busy || maxStakeForMultiplier <= 0n} className="text-cyan-400 hover:text-cyan-300 font-extrabold cursor-pointer text-[11px] disabled:opacity-40">MAX</button>
                </div>
                <div className="relative">
                  <input
                    id="aseflip-play-stake"
                    type="number"
                    value={stakeInput}
                    onChange={(event) => setStakeInput(event.target.value)}
                    min="500"
                    max="10000"
                    step="1"
                    inputMode="decimal"
                    disabled={busy}
                    aria-label="Wager amount in PLAY"
                    className="w-full bg-[#050711] border border-slate-800/90 rounded-xl px-4 py-3 text-white font-mono text-sm font-bold focus:outline-none focus:border-indigo-500 transition shadow-inner disabled:opacity-60"
                  />
                  <div className="absolute right-4 top-3.5 text-xs text-indigo-400 font-bold">PLAY</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STAKES.map((item, index) => (
                    <Chip key={String(item)} active={stakeInput === String(item / UNIT)} disabled={busy} onClick={() => setStakeInput(String(item / UNIT))}>{stakeLabels[index]}</Chip>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500">{customProblem || '500–10,000 PLAY wager · Minimum wallet balance 5,000 PLAY'}</p>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 font-medium">Target Multiplier</span>
                  <span className="text-cyan-400 font-bold font-mono text-sm">{(Number(multiplier) / 100).toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max={String(MULTIPLIERS.length - 1)}
                  step="1"
                  value={String(multiplierIndex)}
                  onChange={(event) => setMultiplier(MULTIPLIERS[Number(event.target.value)] || '200')}
                  disabled={busy}
                  aria-label="Target multiplier"
                  className="w-full accent-indigo-500 cursor-pointer bg-[#050711] h-2 rounded-lg disabled:opacity-60"
                />
                <div className="flex flex-wrap gap-1.5">
                  {MULTIPLIERS.map((item, index) => (
                    <Chip key={item} active={multiplier === item} disabled={busy} onClick={() => setMultiplier(item)}>{multiplierLabels[index]}</Chip>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-slate-800/60 text-xs">
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Win chance:</span>
                    <span className="font-mono text-white font-bold">{winChance.toFixed(2)}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#050711] overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-300" style={{ width: `${Math.min(100, winChance)}%` }} />
                  </div>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Fee on every completed play:</span>
                  <span className="font-mono text-emerald-400 font-bold">0 PLAY</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Paid if you win:</span>
                  <span className="font-mono text-cyan-400 font-bold">{formatPlay(grossPayout, 2)} PLAY</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Profit if you win:</span>
                  <span className="font-mono text-emerald-400 font-bold">+{formatPlay(grossPayout - stakeValue, 2)} PLAY</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Return to player:</span>
                  <span className="font-mono text-slate-200 font-bold">100.00%</span>
                </div>
                <p className="text-[10px] text-slate-500">PLAY has zero house edge and no fee on wins or losses. Gross payout includes your original stake.</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!connected) { if (openConnect) openConnect(); return; }
                startRound().catch((cause) => setError(String(cause && cause.message || cause)));
              }}
              disabled={busy || (connected && (Boolean(pending) || !configReady || paused || !walletHasMinimum || !isResolver || !stakeValid || stakeValue < STAKES[0] || stakeValue > STAKES[STAKES.length - 1] || !stakeWithinWallet || !payoutWithinCap || !bankrollReady))}
              className="aseflip-play-button mt-6 w-full text-white py-3.5 rounded-xl font-black tracking-wider text-xs uppercase transition-all transform active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {busy ? 'Processing…' : !connected ? 'Connect Wallet' : pending ? (manualResumeRequired ? 'Continue Pending Round' : 'Auto-Settling Round') : !configReady ? 'Contract Not Ready' : paused ? 'PLAY Paused' : !isResolver ? 'Resolver Wallet Required' : !walletHasMinimum ? 'Need 5,000 PLAY' : customProblem || 'Flip with PLAY'}
            </button>
          </div>

          <div className="aseflip-result-card md:col-span-7 bg-[#0b0e1d]/90 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-6 sm:p-8 flex flex-col justify-between shadow-2xl transition-all duration-300 hover:border-indigo-500/30 min-h-[380px]">
            <div className="flex-1 flex flex-col items-center justify-center space-y-4">
              <div className={`relative aseflip-multiplier-stage ${result ? 'is-landed' : ''}`}>
                <div className="aseflip-multiplier-aura absolute -inset-2 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 opacity-20 blur-xl animate-pulse transition-all duration-500" />
                <div className={`relative aseflip-multiplier-value text-6xl md:text-8xl font-black font-mono tracking-tighter drop-shadow-2xl transition-colors duration-300 ${result ? (result.won ? 'text-emerald-400' : 'text-rose-400') : 'text-white'}`}>
                  {result ? (result.won ? 'WIN' : 'LOSS') : pending ? '—' : (Number(multiplier) / 100).toFixed(2) + 'x'}
                </div>
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {result ? formatPlay(result.payout, 2) + ' PLAY paid' : pending ? (manualResumeRequired ? 'Round saved — action needed' : 'Round saved — auto-settling') : 'Ready to flip'}
              </div>
              <div aria-live="polite" className={`text-[11px] font-extrabold tracking-widest uppercase text-center ${result ? (result.won ? 'text-emerald-400' : 'text-rose-400') : 'text-slate-400'}`}>{status}</div>
              <PlayRoundSteps phase={phase} outcome={result ? result.won : null} />
            </div>

            <div className="border-t border-slate-800/60 pt-4 flex items-center justify-between text-xs text-slate-500 gap-2">
              <span className="font-semibold">Recent Flips:</span>
              <div className="flex flex-wrap justify-end gap-2 font-mono">
                {recent.length ? recent.map((item) => (
                  <span key={item.id} className={`px-3 py-1 rounded-lg font-extrabold text-[11px] border shadow-sm ${item.won ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>{item.label}</span>
                )) : <span className="text-slate-600 text-xs">No rounds settled yet</span>}
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
