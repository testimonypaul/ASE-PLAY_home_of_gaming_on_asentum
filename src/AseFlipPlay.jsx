import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAsentum } from '@asentum/connect';

const PLAY_TOKEN_ADDRESS = 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
const UNIT = 10n ** 18n;
const MIN_BALANCE = 5000n * UNIT;
const STAKES = [500n, 1000n, 2000n, 5000n, 10000n].map((n) => n * UNIT);
const REUSABLE_ALLOWANCE = 100000n * UNIT;
const MULTIPLIERS = ['150', '200', '250', '300', '450', '500'];

function randomHex(bytes) {
  if (!window.crypto || !window.crypto.getRandomValues) throw new Error('Secure browser randomness is unavailable.');
  const data = new Uint8Array(bytes);
  window.crypto.getRandomValues(data);
  return Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('');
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

const ROUND_STEPS = ['Stake', 'Wait', 'Settle', 'Result'];
const formatX = (hundredths) => (Number(hundredths) >= 100000 ? '1000x+' : (Math.max(0, Number(hundredths)) / 100).toFixed(2) + 'x');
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
  const [paused, setPaused] = useState(false);
  const [currentBlock, setCurrentBlock] = useState(null);
  const [pending, setPending] = useState(() => loadSavedRound(walletAddress));
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('READY TO FLIP');
  const [error, setError] = useState('');
  const [phase, setPhase] = useState('idle');
  const [recent, setRecent] = useState([]);
  const [multiplierAnimating, setMultiplierAnimating] = useState(false);
  const [multiplierLanded, setMultiplierLanded] = useState(false);
  const [animatedMultiplier, setAnimatedMultiplier] = useState('2.00x');
  const spinTimerRef = useRef(null);
  const resultAnimationFrameRef = useRef(null);
  const resultLandingTimerRef = useRef(null);
  const spinningMultiplierRef = useRef(1);

  const stakeValid = /^\d+(?:\.\d{1,18})?$/.test(String(stakeInput || ''));
  const stakeValue = useMemo(() => { try { return amountToBaseUnits(stakeInput || '0'); } catch { return 0n; } }, [stakeInput]);
  const multiplierValue = useMemo(() => BigInt(multiplier), [multiplier]);
  const grossPayout = useMemo(() => stakeValue * multiplierValue / 100n, [stakeValue, multiplierValue]);
  const winChance = 10000 / Number(multiplier);
  const walletKey = String(walletAddress || '').toLowerCase();
  const tokenMatches = !policy || String(policy.tokenAddress || PLAY_TOKEN_ADDRESS).toLowerCase() === PLAY_TOKEN_ADDRESS.toLowerCase();
  const configReady = Boolean(contractAddress && policy && accounting && accounting.initialized === true && tokenMatches);
  const walletHasMinimum = BigInt(walletBalance || '0') >= MIN_BALANCE;
  const bankrollReady = Boolean(accounting && BigInt(accounting.trackedBalanceBaseUnits || '0') + stakeValue >= BigInt(accounting.reservedPayoutBaseUnits || '0') + grossPayout);
  const payoutCap = policy && policy.maximumGrossPayout != null ? BigInt(policy.maximumGrossPayout) : 50000n * UNIT;
  const stakeWithinWallet = stakeValue <= BigInt(walletBalance || '0');
  const payoutWithinCap = grossPayout <= payoutCap;
  const pendingIsLegacy = Boolean(pending && (pending.houseSeed || pending.seedHash));
  const refundReady = Boolean(pending && !pendingIsLegacy && currentBlock !== null && Number(pending.refundAfterBlock || 0) > 0 && currentBlock >= Number(pending.refundAfterBlock));

  useEffect(() => {
    setPending(loadSavedRound(walletAddress));
    setResult(null);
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
      setStatus('PLAY IS TEMPORARILY UNAVAILABLE');
      return;
    }
    const reads = await Promise.allSettled([
      readView('getPolicy'), readView('getAccounting'), readView('getPaused'),
      readView('getBlock'), readView('getTokenAddress'),
    ]);
    const value = (index) => reads[index].status === 'fulfilled' ? reads[index].value : null;
    setPolicy(value(0));
    setAccounting(value(1));
    setPaused(value(2) === true);
    const height = Number(value(3) && value(3).blockNumber);
    setCurrentBlock(Number.isFinite(height) ? height : null);
    const deployedToken = String(value(4) || '').toLowerCase();
    if ((deployedToken && deployedToken !== PLAY_TOKEN_ADDRESS.toLowerCase()) || reads[1].status === 'rejected') {
      setStatus('RECONNECTING TO PLAY');
    }
    if (connected && walletAddress) {
      const tokenBalance = await readToken('balanceOf', [walletAddress]).catch(() => '0');
      setWalletBalance(String(tokenBalance || '0'));
    } else setWalletBalance('0');
  }, [contractAddress, connected, walletAddress, readView, readToken]);

  useEffect(() => {
    refresh().catch(() => console.warn('[AseFlip PLAY] Refresh failed; retrying automatically.'));
    const timer = window.setInterval(() => refresh().catch(() => {}), 12000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function approveIfNeeded(amount) {
    const current = BigInt(await readToken('allowance', [walletAddress, contractAddress]) || '0');
    if (current >= amount) return;
    if (current > 0n) await sendAndConfirm(PLAY_TOKEN_ADDRESS, 'approve', [contractAddress, '0'], 'RESET PLAY APPROVAL');
    await sendAndConfirm(PLAY_TOKEN_ADDRESS, 'approve', [contractAddress, REUSABLE_ALLOWANCE.toString()], 'APPROVE PLAY ONCE');
    const next = BigInt(await readToken('allowance', [walletAddress, contractAddress]) || '0');
    if (next < amount) throw new Error('PLAY approval could not be confirmed.');
  }

  function startSpin() {
    if (spinTimerRef.current) window.clearInterval(spinTimerRef.current);
    if (resultAnimationFrameRef.current !== null) {
      window.cancelAnimationFrame(resultAnimationFrameRef.current);
      resultAnimationFrameRef.current = null;
    }
    setMultiplierLanded(false);
    setMultiplierAnimating(true);
    spinningMultiplierRef.current = 1;
    setAnimatedMultiplier('1.00x');
    spinTimerRef.current = window.setInterval(() => {
      const next = 1 + Math.pow(Math.random(), 2.35) * 18;
      spinningMultiplierRef.current = next;
      setAnimatedMultiplier(next.toFixed(2) + 'x');
    }, 48);
  }
  function stopSpin() {
    if (spinTimerRef.current) window.clearInterval(spinTimerRef.current);
    spinTimerRef.current = null;
  }
  function animateMultiplierResult(targetHundredths) {
    stopSpin();
    if (resultAnimationFrameRef.current !== null) window.cancelAnimationFrame(resultAnimationFrameRef.current);
    if (resultLandingTimerRef.current) window.clearTimeout(resultLandingTimerRef.current);
    const target = Math.max(0, Number(targetHundredths) || 0);
    const targetValue = target / 100;
    const startValue = Number.isFinite(spinningMultiplierRef.current) ? spinningMultiplierRef.current : 1;
    const distance = Math.abs(targetValue - startValue);
    const duration = Math.min(2200, Math.max(1050, 950 + Math.log10(distance + 1) * 420));
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setAnimatedMultiplier(formatX(target));
      setMultiplierAnimating(false);
      setMultiplierLanded(true);
      return;
    }
    setMultiplierLanded(false);
    setMultiplierAnimating(true);
    const startedAt = performance.now();
    let lastText = '';
    const tick = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 5);
      const value = startValue + (targetValue - startValue) * eased;
      const nextText = formatX(Math.max(0, Math.round(value * 100)));
      if (nextText !== lastText) { lastText = nextText; setAnimatedMultiplier(nextText); }
      if (progress < 1) {
        resultAnimationFrameRef.current = window.requestAnimationFrame(tick);
        return;
      }
      resultAnimationFrameRef.current = null;
      setAnimatedMultiplier(formatX(target));
      setMultiplierAnimating(false);
      setMultiplierLanded(true);
      resultLandingTimerRef.current = window.setTimeout(() => {
        setMultiplierLanded(false);
        resultLandingTimerRef.current = null;
      }, 720);
    };
    resultAnimationFrameRef.current = window.requestAnimationFrame(tick);
  }
  useEffect(() => () => {
    if (spinTimerRef.current) window.clearInterval(spinTimerRef.current);
    if (resultAnimationFrameRef.current !== null) window.cancelAnimationFrame(resultAnimationFrameRef.current);
    if (resultLandingTimerRef.current) window.clearTimeout(resultLandingTimerRef.current);
  }, []);
  function reportUiError(cause) {
    const message = String(cause && cause.message || cause || '');
    console.warn('[AseFlip PLAY]', message);
    stopSpin();
    setError('');
    const saved = Boolean(loadSavedRound(walletAddress));
    if (/previous-version PLAY round/i.test(message)) {
      setPhase('wait');
      setStatus('OLD ROUND • OPEN THE ORIGINAL PREVIEW TO RECOVER IT');
      return;
    }
    if (/rejected|dismissed|denied|cancel/i.test(message)) {
      setPhase(saved ? 'wait' : 'idle');
      setStatus(saved ? 'WALLET REQUEST CANCELLED • YOUR ROUND IS SAVED' : 'WALLET REQUEST CANCELLED');
    } else if (saved || pending) {
      setPhase('wait');
      setStatus('ROUND SAVED • PRESS CONTINUE TO RESUME');
    } else {
      setPhase('idle');
      setStatus('TRANSACTION DID NOT COMPLETE • PLEASE TRY AGAIN');
    }
  }

  async function finishIfSettled(round, play) {
    if (!play || play.status !== 'settled') return false;
    const won = play.won === true;
    const roll = Number(play.roll || 0);
    const shown = Number(play.shownMultiplierHundredths) ||
      Math.floor((Number(play.winChanceBps || 0) * Number(play.multiplierHundredths || round.multiplierHundredths)) / (roll + 1));
    animateMultiplierResult(shown);
    setPhase('done');
    setResult({ won, payout: String(play.payoutBaseUnits || '0'), resultHash: String(play.resultHash || ''), playId: round.playId, shown });
    setRecent((previous) => [{ id: round.playId, label: formatX(shown), won }, ...previous.filter((item) => item.id !== round.playId)].slice(0, 6));
    if (typeof onRoundSettled === 'function') onRoundSettled(won);
    setPending(null);
    saveRound(walletAddress, null);
    setStatus(won ? 'YOU WON • PAID ' + formatPlay(play.payoutBaseUnits, 2) + ' PLAY' : 'ROUND LOST • ZERO PLAY FEE');
    await refresh();
    return true;
  }

  async function runOrResumeRound(roundInput) {
    if (busy) return;
    if (!connected || !walletAddress) throw new Error('Connect your Asentum wallet first.');
    if (!configReady) throw new Error('PLAY is not ready yet.');
    if (paused) throw new Error('PLAY wagering is paused.');
    const round = { ...roundInput };
    if (round.contractAddress && round.contractAddress.toLowerCase() !== contractAddress.toLowerCase()) throw new Error('This saved round belongs to a different PLAY contract.');
    if (round.houseSeed || round.seedHash) throw new Error('A previous-version PLAY round must be recovered using its original preview.');
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setPending(round);
      setPhase('approve');
      saveRound(walletAddress, round);
      let play = await readView('getPlay', [round.playId]).catch(() => null);
      if (play && play.status === 'settled') { await finishIfSettled(round, play); return; }
      if (play && play.status === 'refunded') {
        setPending(null); saveRound(walletAddress, null); setStatus('THIS PLAY ROUND WAS REFUNDED'); setPhase('idle'); await refresh(); return;
      }
      if (!play) {
        await approveIfNeeded(BigInt(round.stakeBaseUnits));
        setStatus('CONFIRM YOUR PLAY WAGER IN YOUR WALLET');
        await sendAndConfirm(contractAddress, 'playPlay',
          [round.playId, round.playerSeed, round.stakeBaseUnits, round.multiplierHundredths],
          'PLACE PLAY WAGER');
        play = await readView('getPlay', [round.playId]).catch(() => null);
      }
      if (!play || play.status !== 'pending') {
        if (play && play.status === 'settled') { await finishIfSettled(round, play); return; }
        throw new Error('The PLAY wager is not visible yet.');
      }
      round.refundAfterBlock = String(play.refundAfterBlock || round.refundAfterBlock || '');
      round.settleAfterBlock = String(play.settleAfterBlock || round.settleAfterBlock || '');
      setPending(round); saveRound(walletAddress, round);
      const settleAt = Number(round.settleAfterBlock);
      if (!Number.isFinite(settleAt) || settleAt <= 0) throw new Error('The settlement block is not available yet.');
      setPhase('wait');
      setStatus('PLAY WAGER CONFIRMED • WAITING FOR THE RESULT');
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        const block = await readView('getBlock');
        const height = Number(block && block.blockNumber);
        if (Number.isFinite(height)) { setCurrentBlock(height); if (height >= settleAt) break; }
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
      }
      const afterWait = await readView('getBlock');
      if (Number(afterWait && afterWait.blockNumber) < settleAt) throw new Error('The round is still waiting for its settlement block.');
      setPhase('reveal');
      setStatus('CONFIRM THE RESULT IN YOUR WALLET');
      try {
        await sendAndConfirm(contractAddress, 'settlePlay', [round.playId], 'SETTLE PLAY ROUND');
      } catch (settlementError) {
        const afterError = await readView('getPlay', [round.playId]).catch(() => null);
        if (!afterError || afterError.status !== 'settled') throw settlementError;
      }
      const settled = await readView('getPlay', [round.playId]);
      if (!await finishIfSettled(round, settled)) throw new Error('The result is not visible yet. Your round remains saved.');
    } finally { setBusy(false); }
  }

  async function startRound() {
    if (!connected) { if (openConnect) openConnect(); return; }
    if (!configReady) throw new Error('PLAY is not ready yet.');
    if (!stakeValid || stakeValue < STAKES[0] || stakeValue > STAKES[STAKES.length - 1]) throw new Error('Choose a PLAY wager between 500 and 10,000 PLAY.');
    if (!stakeWithinWallet) throw new Error('Your PLAY balance is lower than this wager.');
    if (!payoutWithinCap) throw new Error('This payout exceeds the contract maximum.');
    if (paused) throw new Error('PLAY wagering is paused.');
    if (!walletHasMinimum) throw new Error('You need at least 5,000 PLAY in your wallet before wagering.');
    if (!bankrollReady) throw new Error('The house bankroll cannot cover this payout yet.');
    const round = {
      contractAddress,
      playId: randomHex(16),
      playerSeed: randomHex(32),
      stakeBaseUnits: stakeValue.toString(),
      multiplierHundredths: multiplier,
      settleAfterBlock: '',
      refundAfterBlock: '',
    };
    startSpin();
    await runOrResumeRound(round);
  }

  async function resumeRound() {
    if (!pending) return;
    startSpin();
    try { await runOrResumeRound(pending); }
    catch (cause) { reportUiError(cause); }
  }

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
      reportUiError(cause);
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
      {pending ? (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <span className="flex-1">{pendingIsLegacy ? 'You have an unfinished round from the previous PLAY contract. Recover or refund it using the original preview before starting a V3 round.' : 'You have an unfinished PLAY round (' + formatPlay(pending.stakeBaseUnits, 0) + ' PLAY · ' + (Number(pending.multiplierHundredths) / 100) + 'x). Continue to settle it. ' + (refundReady ? 'The refund deadline has passed; you may claim the full stake.' : pending.refundAfterBlock ? 'Refund eligibility starts at block ' + pending.refundAfterBlock + '.' : '')}</span>
          <div className="flex items-center gap-3">
            {pendingIsLegacy ? <a href="https://42f5ee54.aseflipgame.pages.dev/Games/aseflip" target="_blank" rel="noreferrer" className="underline font-extrabold hover:text-white whitespace-nowrap">Open original preview</a> : null}
            {refundReady ? <button type="button" onClick={refundRound} disabled={busy} className="underline font-extrabold cursor-pointer hover:text-white disabled:opacity-50 whitespace-nowrap">Refund PLAY</button> : null}
            <button type="button" onClick={resumeRound} disabled={busy} className="underline font-extrabold cursor-pointer hover:text-white disabled:opacity-50 whitespace-nowrap">Continue</button>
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
                <p className="text-[10px] text-slate-500">First use: approve up to 100,000 PLAY once. Future wagers use that allowance until it runs low.</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!connected) { if (openConnect) openConnect(); return; }
                startRound().catch(reportUiError);
              }}
              disabled={busy || (connected && (Boolean(pending) || !configReady || paused || !walletHasMinimum || !stakeValid || stakeValue < STAKES[0] || stakeValue > STAKES[STAKES.length - 1] || !stakeWithinWallet || !payoutWithinCap || !bankrollReady))}
              className="aseflip-play-button mt-6 w-full text-white py-3.5 rounded-xl font-black tracking-wider text-xs uppercase transition-all transform active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {busy ? 'Processing…' : !connected ? 'Connect Wallet' : pending ? 'Continue Pending Round' : !configReady ? 'Contract Not Ready' : paused ? 'PLAY Paused' : !walletHasMinimum ? 'Need 5,000 PLAY' : customProblem || 'Flip with PLAY'}
            </button>
          </div>

          <div className="aseflip-result-card md:col-span-7 bg-[#0b0e1d]/90 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-6 sm:p-8 flex flex-col justify-between shadow-2xl transition-all duration-300 hover:border-indigo-500/30 min-h-[380px]">
            <div className="flex-1 flex flex-col items-center justify-center space-y-4">
              <div className={`relative aseflip-multiplier-stage ${multiplierAnimating ? 'is-counting' : ''} ${multiplierLanded ? 'is-landed' : ''}`}>
                <div className={`aseflip-multiplier-aura absolute -inset-2 rounded-full bg-gradient-to-r ${result?.won ? 'from-emerald-400 to-cyan-400' : result ? 'from-rose-500 to-orange-400' : 'from-indigo-500 to-cyan-400'} opacity-20 blur-xl animate-pulse transition-all duration-500`} />
                <div className={`relative aseflip-multiplier-value text-6xl md:text-8xl font-black font-mono tracking-tighter drop-shadow-2xl transition-colors duration-300 ${result ? (result.won ? 'text-emerald-400' : 'text-rose-400') : 'text-white'}`}>
                  {result || multiplierAnimating ? animatedMultiplier : pending ? '—' : (Number(multiplier) / 100).toFixed(2) + 'x'}
                </div>
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {result ? formatPlay(result.payout, 2) + ' PLAY paid • ' + (result.won ? 'WIN' : 'LOSS') : pending ? 'Round saved — continue to settle' : 'Ready to flip'}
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
