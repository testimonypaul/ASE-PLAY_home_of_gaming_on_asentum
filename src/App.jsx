import React, { useEffect, useRef, useState } from 'react';
import { ConnectButton, useBalance, useContract, useWallet } from '@asentum/connect';

// Intentionally blank until the NEW V2 contract has been deployed and initialized.
const CONTRACT_ADDRESS = String(import.meta.env.VITE_ASEBET_CONTRACT_ADDRESS || '').trim();
const RESOLVER_API_BASE = String(
  import.meta.env.VITE_ASEBET_RESOLVER_URL || 'http://localhost:8787/api',
).replace(/\/$/, '');
const EXPLORER_BASE = 'https://explorer.asentum.com';
const WEI_PER_ASE = 10n ** 18n;
const MIN_STAKE_WEI = WEI_PER_ASE / 10n; // 0.1 ASE testnet starter policy
const MAX_STAKE_WEI = 10n * WEI_PER_ASE; // 10 ASE testnet starter policy
const MAX_PAYOUT_WEI = 100n * WEI_PER_ASE; // 100 ASE testnet starter policy
const PENDING_STORAGE_KEY = 'aseflip:v2:pending-play';
const SETTLEMENT_STATUS_POLL_MS = 600;
const SETTLEMENT_UI_TIMEOUT_MS = 180000;
const STAKE_CHIPS = ['0.1', '0.5', '1', '5'];
const MULTIPLIER_CHIPS = [1.5, 2, 5, 10, 25];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseAseToWei(input) {
  const text = String(input ?? '').trim();
  if (!/^\d+(?:\.\d{1,18})?$/.test(text)) {
    throw new Error('Enter an ASE amount with up to 18 decimal places.');
  }
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * WEI_PER_ASE + BigInt((fraction + '0'.repeat(18)).slice(0, 18) || '0');
}

function formatWei(value, decimals = 2) {
  try {
    const wei = BigInt(String(value ?? '0'));
    const negative = wei < 0n;
    const absolute = negative ? -wei : wei;
    const whole = absolute / WEI_PER_ASE;
    const fractional = String(absolute % WEI_PER_ASE).padStart(18, '0').slice(0, decimals);
    return `${negative ? '-' : ''}${whole}${decimals ? `.${fractional.padEnd(decimals, '0')}` : ''}`;
  } catch {
    return decimals ? `0.${'0'.repeat(decimals)}` : '0';
  }
}

function loadSavedPendingPlay() {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(PENDING_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function savePendingPlay(play) {
  try {
    if (play) window.localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(play));
    else window.localStorage.removeItem(PENDING_STORAGE_KEY);
  } catch (error) {
    console.warn('Could not persist pending play locally:', error);
  }
}

// Checked BEFORE a stake is sent, so a bet never lands on-chain while the server is down.
async function resolverIsOnline() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${RESOLVER_API_BASE}/health`, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) return false;
    const payload = await response.json().catch(() => ({}));
    return payload.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function logTiming(event, details = {}) {
  console.info('[ASEFLIP timing]', {
    event,
    at: new Date().toISOString(),
    epochMs: Date.now(),
    ...details,
  });
}

// phase -> how many of the four steps are already complete (the next one pulses)
const ROUND_STEPS = ['Approve', 'Stake', 'Result', 'Payout'];
const PHASE_PROGRESS = { idle: -1, approve: 0, stake: 1, result: 3, done: 4 };

function RoundSteps({ phase }) {
  const progress = PHASE_PROGRESS[phase] ?? -1;
  if (progress < 0) return null;
  return (
    <div className="flex items-center justify-center gap-2 pt-1" aria-label="Round progress">
      {ROUND_STEPS.map((label, index) => {
        const complete = index < progress;
        const active = index === progress;
        return (
          <React.Fragment key={label}>
            <div className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full transition-colors duration-300 ${
                  complete ? 'bg-emerald-400' : active ? 'bg-cyan-300 animate-pulse' : 'bg-slate-700'
                }`}
              />
              <span
                className={`text-[10px] font-bold uppercase tracking-wider ${
                  complete ? 'text-emerald-300' : active ? 'text-cyan-200' : 'text-slate-600'
                }`}
              >{label}</span>
            </div>
            {index < ROUND_STEPS.length - 1 && (
              <span className={`h-px w-4 ${index < progress ? 'bg-emerald-500/50' : 'bg-slate-800'}`} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

function Chip({ active = false, onClick, children, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold font-mono border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
        active
          ? 'bg-indigo-500/20 border-indigo-400/60 text-indigo-200'
          : 'bg-[#050711] border-slate-800 text-slate-400 hover:border-indigo-500/40 hover:text-slate-200'
      }`}
    >{children}</button>
  );
}

function InfoModal({ onClose }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="How results work"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0b0e1d] p-6 shadow-2xl space-y-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase tracking-widest text-indigo-300">How results work</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-white text-lg leading-none cursor-pointer">×</button>
        </div>

        <ol className="space-y-3 text-xs text-slate-300 leading-relaxed list-decimal list-inside marker:text-indigo-400 marker:font-bold">
          <li><span className="font-bold text-white">You place a bet.</span> Your ASE stake is sent to the AseFlip smart contract on Asentum.</li>
          <li><span className="font-bold text-white">The game server draws the result.</span> It uses secure randomness and shows you the outcome right away.</li>
          <li><span className="font-bold text-white">The bet settles on-chain.</span> Wins are paid by the contract straight to your wallet; losing stakes stay in the house bankroll.</li>
          <li><span className="font-bold text-white">Odds.</span> Win chance is about 98 ÷ your target multiplier, which is a 2% house edge.</li>
        </ol>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-[11px] text-amber-200/90 leading-relaxed">
          <span className="font-bold">Honest note:</span> the contract enforces payouts, limits and accounting, but it cannot
          verify the random draw. The game operator decides each result, so this version is not "provably fair" yet.
          That is why AseFlip is a testnet demo, and the ASE used here has no real value.
        </div>

        <div className="text-[11px] text-slate-400 leading-relaxed">
          You can check everything the contract holds and every settled bet yourself on the Asentum explorer
          {CONTRACT_ADDRESS && (
            <>
              {': '}
              <a
                href={`${EXPLORER_BASE}/address/${CONTRACT_ADDRESS}`}
                target="_blank"
                rel="noreferrer"
                className="text-cyan-300 underline hover:text-cyan-200"
              >view the contract</a>
            </>
          )}
          .
        </div>

        <button
          onClick={onClose}
          className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2.5 text-xs font-black uppercase tracking-wider text-white transition cursor-pointer"
        >Got it</button>
      </div>
    </div>
  );
}

export default function App() {
  const contract = useContract(CONTRACT_ADDRESS);
  const { connected, openConnect, address, ase1Address } = useWallet();
  const { balance, refresh } = useBalance();

  const [betAmount, setBetAmount] = useState('1.0');
  const [targetMultiplier, setTargetMultiplier] = useState(2.0);
  const [multiplierDisplay, setMultiplierDisplay] = useState('1.00x');
  const [statusText, setStatusText] = useState('READY TO FLIP');
  const [statusColor, setStatusColor] = useState('text-slate-400');
  const [isRolling, setIsRolling] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [lastResult, setLastResult] = useState(null);
  const [recentRolls, setRecentRolls] = useState([]);
  const [pendingPlay, setPendingPlay] = useState(loadSavedPendingPlay);
  const [contractReadError, setContractReadError] = useState('');
  const [accounting, setAccounting] = useState(null);
  const [showInfo, setShowInfo] = useState(false);

  // Mouse coordinate tracker for dynamic cursor glow
  const containerRef = useRef(null);
  const [mousePos, setMousePos] = useState({ x: -1000, y: -1000 });
  const [isHovered, setIsHovered] = useState(false);

  const spinTimerRef = useRef(null);

  const formattedWalletBalance = balance === null ? '—' : formatWei(balance, 2);
  const multiplierHundredths = BigInt(targetMultiplier.toFixed(2).replace('.', ''));
  const winProbabilityNumber = Math.min(100, (98 / Number(multiplierHundredths)) * 100);
  const winProbability = winProbabilityNumber.toFixed(1);

  let stakeParsed = false;
  let parsedStakeWei = 0n;
  let potentialPayoutWei = 0n;
  try {
    parsedStakeWei = parseAseToWei(betAmount);
    potentialPayoutWei = (parsedStakeWei * multiplierHundredths) / 100n;
    stakeParsed = true;
  } catch {
    // Form stays editable; the problem is shown inline below the input.
  }
  const potentialPayout = formatWei(potentialPayoutWei, 2);
  const potentialProfit = formatWei(potentialPayoutWei - parsedStakeWei, 2);
  const payoutOverCap = potentialPayoutWei > MAX_PAYOUT_WEI;

  // The contract accepts a play only if (bankroll surplus + stake) covers the max payout,
  // i.e. the profit on a win must fit inside the available surplus.
  let availableSurplusWei = null;
  try {
    if (accounting?.availableSurplusWei !== undefined) availableSurplusWei = BigInt(String(accounting.availableSurplusWei));
  } catch {
    availableSurplusWei = null;
  }
  const bankrollTooLow = stakeParsed
    && availableSurplusWei !== null
    && potentialPayoutWei - parsedStakeWei > availableSurplusWei;

  let inputProblem = '';
  if (!stakeParsed) inputProblem = 'Enter a valid ASE amount.';
  else if (parsedStakeWei < MIN_STAKE_WEI) inputProblem = 'Minimum stake is 0.1 ASE.';
  else if (parsedStakeWei > MAX_STAKE_WEI) inputProblem = 'Maximum stake is 10 ASE.';
  else if (payoutOverCap) inputProblem = 'Max payout is 100 ASE. Lower your stake or multiplier.';
  else if (bankrollTooLow) {
    inputProblem = `House bankroll can't cover this payout right now (max profit available: ${formatWei(availableSurplusWei, 2)} ASE).`;
  }

  const handleMouseMove = (e) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setMousePos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  // Read the public bankroll numbers so we can warn before a bet the house can't cover.
  useEffect(() => {
    let active = true;
    async function inspectContract() {
      if (!CONTRACT_ADDRESS) return;
      try {
        const latestAccounting = await contract.view('getAccounting');
        if (active) {
          setAccounting(latestAccounting);
          setContractReadError('');
        }
      } catch (error) {
        if (active && connected) setContractReadError(error?.message || 'Could not read the contract.');
      }
    }
    inspectContract();
    return () => { active = false; };
    // contract is a hook wrapper; the contract address is module-constant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, address, ase1Address]);

  function startVisualSpin(multiplier = targetMultiplier) {
    clearInterval(spinTimerRef.current);
    let tick = 0;
    spinTimerRef.current = setInterval(() => {
      // Animation only. This value never chooses or confirms the game result.
      const visualCents = 100 + ((tick * 137) % Math.max(105, Math.round(multiplier * 150)));
      setMultiplierDisplay(`${(visualCents / 100).toFixed(2)}x`);
      tick += 1;
    }, 45);
  }

  function stopVisualSpin() {
    if (spinTimerRef.current) clearInterval(spinTimerRef.current);
    spinTimerRef.current = null;
  }

  function setPending(play) {
    setPendingPlay(play);
    savePendingPlay(play);
  }

  async function refreshAccounting() {
    try {
      setAccounting(await contract.view('getAccounting'));
    } catch {
      // The confirmed result remains authoritative even if this follow-up read fails.
    }
  }

  // Shown the moment the resolver reveals the result; the payout is still confirming on-chain.
  function showProvisionalOutcome(payload, play) {
    if (typeof payload?.won !== 'boolean') return;
    stopVisualSpin();
    const displayedRoll = payload.rollMultiplier
      ? `${payload.rollMultiplier}x`
      : (payload.won ? `${payload.targetMultiplier}x` : 'LOSS');
    setMultiplierDisplay(displayedRoll);
    setLastResult({
      won: payload.won,
      roll: payload.rollMultiplier || null,
      target: payload.targetMultiplier,
      payoutAse: payload.payoutAse,
    });
    setPhase('result');
    setStatusText(payload.won
      ? `🎉 YOU WON ${payload.payoutAse} ASE • CONFIRMING PAYOUT...`
      : 'ROUND LOST • CONFIRMING...');
    setStatusColor(payload.won ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold');
    logTiming('result_shown_before_settlement', {
      playId: play?.playId || payload.playId,
      won: payload.won,
      payoutAse: payload.payoutAse,
    });
  }

  async function showFinalOutcome(payload, play) {
    if (payload?.status !== 'settled' || typeof payload.won !== 'boolean') {
      throw new Error('The chain has not confirmed a final result yet.');
    }
    const settledDisplay = payload.rollMultiplier || (payload.won ? `${payload.targetMultiplier} (target)` : 'LOSS');
    stopVisualSpin();
    setMultiplierDisplay(payload.rollMultiplier ? `${payload.rollMultiplier}x` : settledDisplay);
    setLastResult({
      won: payload.won,
      roll: payload.rollMultiplier || null,
      target: payload.targetMultiplier,
      payoutAse: payload.payoutAse,
    });
    const chipId = payload.playId || play?.playId || String(Date.now());
    const chipLabel = payload.rollMultiplier
      ? `${payload.rollMultiplier}x`
      : (payload.won ? `${payload.targetMultiplier}x+` : 'Loss');
    setRecentRolls((previous) => [
      { id: chipId, label: chipLabel, won: payload.won },
      ...previous.filter((item) => item.id !== chipId),
    ].slice(0, 6));

    setPhase('done');
    if (payload.won) {
      setStatusText(`🎉 WON • PAID ${payload.payoutAse} ASE`);
      setStatusColor('text-emerald-400 font-bold');
    } else {
      setStatusText('ROUND LOST • SETTLEMENT CONFIRMED');
      setStatusColor('text-rose-400 font-bold');
    }

    setPending(null);
    refresh();
    refreshAccounting();
    logTiming('settlement_final_shown', {
      playId: chipId,
      won: payload.won,
      settlementTxHash: payload.settlementTxHash || null,
    });
    return payload;
  }

  function showRefundedOutcome(playId) {
    stopVisualSpin();
    setPending(null);
    setPhase('idle');
    setStatusText('PENDING PLAY REFUNDED • CHECK YOUR WALLET BALANCE');
    setStatusColor('text-amber-400 font-bold');
    refresh();
    refreshAccounting();
    logTiming('play_refunded_shown', { playId });
    return { status: 'refunded', playId };
  }

  // Polls the backend until the payout is confirmed on-chain. The backend retries a failed
  // settlement submission by itself, so 'decided'/'settling' both just mean "keep waiting".
  async function waitForFinalSettlement(play) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < SETTLEMENT_UI_TIMEOUT_MS) {
      await delay(SETTLEMENT_STATUS_POLL_MS);

      let response;
      let payload;
      try {
        response = await fetch(
          `${RESOLVER_API_BASE}/plays/${encodeURIComponent(play.playId)}/status`,
          { method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        payload = await response.json().catch(() => ({}));
      } catch {
        continue; // network blip: keep polling
      }

      if (payload.status === 'refunded') return showRefundedOutcome(play.playId);
      if (payload.status === 'settled') return showFinalOutcome(payload, play);
      // 404/5xx right after submit can be a momentary RPC lag: keep polling until timeout.
    }

    const timeoutError = new Error('Payout is taking longer than expected. Press RETRY EXISTING PLAY in a moment.');
    timeoutError.code = 'ASEFLIP_SETTLEMENT_PENDING';
    throw timeoutError;
  }

  async function finishPendingPlay(initialPlay) {
    const play = { ...initialPlay };

    if (play.contractAddress !== CONTRACT_ADDRESS) {
      throw new Error('This pending play belongs to another contract. Do not submit a new wager until it is recovered.');
    }

    // One request does the waiting: the backend watches the chain for the stake, decides the
    // result the moment it appears, and replies. No separate browser-side receipt wait.
    // This call is idempotent, so it is also the recovery path after a refresh or restart.
    setPhase('stake');
    setStatusText('STAKE SUBMITTED — WAITING FOR THE NEXT BLOCK...');
    setStatusColor('text-amber-400 font-bold');
    logTiming('reveal_request_started', { playId: play.playId, stakeTxHash: play.stakeTxHash });

    let response;
    let payload;
    try {
      response = await fetch(
        `${RESOLVER_API_BASE}/plays/${encodeURIComponent(play.playId)}/reveal`,
        {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ stakeTxHash: play.stakeTxHash, clientTiming: play.timing || {} }),
        },
      );
      payload = await response.json().catch(() => ({}));
    } catch {
      throw new Error('Could not reach the game server. Retry this same play.');
    }

    if (payload.status === 'refunded') return showRefundedOutcome(play.playId);
    if (!response.ok) {
      if (payload.code === 'STAKE_REVERTED') {
        setPending(null);
        setPhase('idle');
        throw new Error('The stake transaction reverted. No game result was generated.');
      }
      throw new Error(payload.error || `Game server returned HTTP ${response.status}`);
    }
    logTiming('result_received', { playId: play.playId, status: payload.status });

    if (payload.status === 'settled') return showFinalOutcome(payload, play);
    if (typeof payload.won !== 'boolean') {
      throw new Error('The game server reply is missing the WIN/LOSS result. Retry this same play.');
    }
    showProvisionalOutcome(payload, play);
    return waitForFinalSettlement(play);
  }

  async function executeRound() {
    if (pendingPlay) {
      await retryPendingPlay();
      return;
    }
    if (!connected) {
      openConnect();
      return;
    }
    if (!CONTRACT_ADDRESS) {
      setStatusText('CONTRACT ADDRESS NOT CONFIGURED');
      setStatusColor('text-rose-500 font-bold');
      return;
    }
    if (inputProblem) {
      setStatusText(inputProblem.toUpperCase());
      setStatusColor('text-rose-500 font-bold');
      return;
    }
    if (!window.crypto?.randomUUID) {
      setStatusText('SECURE PLAY-ID GENERATION IS UNAVAILABLE IN THIS BROWSER');
      setStatusColor('text-rose-500 font-bold');
      return;
    }

    const stakeWei = parsedStakeWei;
    const playId = window.crypto.randomUUID().replace(/-/g, '').toLowerCase();
    const newPlay = {
      playId,
      contractAddress: CONTRACT_ADDRESS,
      player: address || ase1Address || '',
      stakeWei: String(stakeWei),
      multiplierHundredths: String(multiplierHundredths),
      stakeTxHash: '',
      stage: 'creating',
      timing: { playClickedAt: Date.now() },
    };
    logTiming('play_clicked', { playId, stakeWei: String(stakeWei) });

    setIsRolling(true);
    setLastResult(null);
    setPhase('idle');
    setStatusText('CHECKING GAME SERVER...');
    setStatusColor('text-slate-400 font-bold');
    if (!(await resolverIsOnline())) {
      setIsRolling(false);
      setStatusText('GAME SERVER OFFLINE — YOUR STAKE WAS NOT SENT. TRY AGAIN SOON.');
      setStatusColor('text-rose-400 font-bold');
      return;
    }
    setPhase('approve');
    startVisualSpin(targetMultiplier);
    setStatusText('APPROVE THE STAKE IN YOUR WALLET...');
    setStatusColor('text-purple-400 font-bold');

    try {
      // Third argument is the attached native ASE amount in wei (a real payable call).
      const txHash = await contract.call(
        'playRound',
        [playId, String(multiplierHundredths)],
        stakeWei.toString(),
      );
      if (!txHash || typeof txHash !== 'string') {
        throw new Error('Wallet did not return a transaction hash. No result was generated.');
      }

      const submittedPlay = {
        ...newPlay,
        stakeTxHash: txHash,
        stage: 'stake-submitted',
        timing: { ...(newPlay.timing || {}), stakeSubmittedAt: Date.now() },
      };
      setPending(submittedPlay);
      logTiming('stake_submitted', { playId, stakeTxHash: txHash });
      await finishPendingPlay(submittedPlay);
    } catch (error) {
      console.error('AseFlip play failed:', error);
      stopVisualSpin();
      if (error?.message?.includes('rejected') || error?.message?.includes('dismissed')) {
        setPhase('idle');
        setStatusText('WALLET REQUEST CANCELLED');
        setStatusColor('text-rose-400 font-bold');
      } else if (loadSavedPendingPlay()) {
        setStatusText(error?.message || 'SETTLEMENT PENDING. RETRY THE SAME PLAY.');
        setStatusColor('text-amber-400 font-bold');
      } else {
        setPhase('idle');
        setStatusText(error?.message || 'PLAY FAILED — NO RESULT WAS SIMULATED');
        setStatusColor('text-rose-400 font-bold');
      }
    } finally {
      stopVisualSpin();
      setIsRolling(false);
      refresh();
    }
  }

  async function retryPendingPlay() {
    if (!pendingPlay || isRolling) return;
    setIsRolling(true);
    startVisualSpin(Number(pendingPlay.multiplierHundredths) / 100);
    setStatusText('CHECKING YOUR EXISTING ROUND — PLEASE WAIT...');
    setStatusColor('text-amber-400 font-bold');
    try {
      await finishPendingPlay(pendingPlay);
    } catch (error) {
      console.error('Pending play retry failed:', error);
      setStatusText(`PENDING ROUND: ${error?.message || 'SETTLEMENT NOT CONFIRMED'}`);
      setStatusColor('text-amber-400 font-bold');
    } finally {
      stopVisualSpin();
      setIsRolling(false);
      refresh();
    }
  }

  const maxStakeForMultiplier = (() => {
    const capBased = (MAX_PAYOUT_WEI * 100n) / multiplierHundredths;
    const maximum = capBased < MAX_STAKE_WEI ? capBased : MAX_STAKE_WEI;
    return formatWei(maximum, 4);
  })();

  const outcome = lastResult ? (lastResult.won ? 'win' : 'loss') : null;
  const numberColor = outcome === 'win' ? 'text-emerald-300' : outcome === 'loss' ? 'text-rose-300' : 'text-white';
  const glowColor = outcome === 'win'
    ? 'from-emerald-400 to-cyan-400'
    : outcome === 'loss'
      ? 'from-rose-500 to-orange-400'
      : 'from-indigo-500 to-cyan-500';
  const playDisabled = isRolling
    || (!CONTRACT_ADDRESS && !pendingPlay)
    || (connected && !pendingPlay && Boolean(inputProblem));

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="relative bg-[#05060f] text-slate-100 font-sans min-h-screen flex flex-col justify-between overflow-hidden selection:bg-indigo-500 selection:text-white"
    >
      {/* Dynamic Cursor Spotlight Effect */}
      <div
        className="pointer-events-none absolute -inset-px transition-opacity duration-300 rounded-3xl"
        style={{
          opacity: isHovered ? 1 : 0,
          background: `radial-gradient(600px circle at ${mousePos.x}px ${mousePos.y}px, rgba(99, 102, 241, 0.08), transparent 80%)`,
        }}
      />

      {/* Top Navbar */}
      <header className="relative z-30 border-b border-slate-900/80 bg-[#070914] px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <img src="/logo-mark.svg" alt="ASEFLIP logo" className="h-10 w-10" />
          <div>
            <h1 className="font-black tracking-[0.18em] text-lg text-white leading-none">
              ASEFLIP
            </h1>
            <p className="text-[10px] text-indigo-400 font-semibold tracking-widest uppercase mt-1">
              Flip Your Assets
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 sm:space-x-3">
          <div className="bg-[#0e1024] border border-slate-800/80 px-3 sm:px-4 py-2 rounded-xl flex items-center space-x-2 text-xs shadow-inner">
            <span className="text-slate-400 hidden sm:inline">Balance:</span>
            <span className="font-extrabold text-cyan-300 font-mono">{formattedWalletBalance} ASE</span>
          </div>
          <ConnectButton
            className="px-5 py-2.5 rounded-xl font-bold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 transition-all shadow-lg shadow-indigo-600/30 text-xs text-white cursor-pointer"
            bg="transparent"
            border="none"
            radius={10}
            text="Connect Wallet"
          />
        </div>
      </header>

      {/* Notification Banners */}
      {!CONTRACT_ADDRESS && (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          AseFlip contract address not configured. Set <code>VITE_ASEBET_CONTRACT_ADDRESS</code> in your environment.
        </div>
      )}

      {pendingPlay && (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3">
          <span>A round is still settling ({pendingPlay.playId.slice(0, 10)}…). Your result will appear once it confirms.</span>
          <button onClick={retryPendingPlay} disabled={isRolling} className="underline font-extrabold cursor-pointer hover:text-white disabled:opacity-50 whitespace-nowrap">Check now</button>
        </div>
      )}

      {contractReadError && CONTRACT_ADDRESS && (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          Contract warning: {contractReadError}
        </div>
      )}

      {/* Main Game Arena */}
      <main className="relative z-10 max-w-4xl mx-auto px-4 py-8 w-full flex-1 flex items-center justify-center">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 w-full items-stretch">

          {/* Left Panel: Wager Controls */}
          <div className="md:col-span-5 bg-[#0b0e1d]/90 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-6 flex flex-col justify-between shadow-2xl transition-all duration-300 hover:border-indigo-500/30">
            <div className="space-y-5">
              <h2 className="text-[11px] font-black uppercase tracking-widest text-indigo-400">Bet Configuration</h2>

              {/* Wager Input */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 font-medium">Wager Amount</span>
                  <button
                    onClick={() => setBetAmount(maxStakeForMultiplier)}
                    disabled={isRolling}
                    className="text-cyan-400 hover:text-cyan-300 font-extrabold cursor-pointer text-[11px] disabled:opacity-40"
                  >MAX</button>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    value={betAmount}
                    onChange={(event) => setBetAmount(event.target.value)}
                    min="0.1"
                    max={maxStakeForMultiplier}
                    step="0.1"
                    inputMode="decimal"
                    disabled={isRolling}
                    aria-label="Wager amount in ASE"
                    className="w-full bg-[#050711] border border-slate-800/90 rounded-xl px-4 py-3 text-white font-mono text-sm font-bold focus:outline-none focus:border-indigo-500 transition shadow-inner disabled:opacity-60"
                  />
                  <div className="absolute right-4 top-3.5 text-xs text-indigo-400 font-bold">ASE</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STAKE_CHIPS.map((chip) => (
                    <Chip
                      key={chip}
                      active={Number(betAmount) === Number(chip)}
                      disabled={isRolling}
                      onClick={() => setBetAmount(chip)}
                    >{chip}</Chip>
                  ))}
                </div>
                {inputProblem ? (
                  <p className="text-[10px] text-rose-400 leading-snug">{inputProblem}</p>
                ) : (
                  <p className="text-[10px] text-slate-500">0.1–10 ASE stake limit · Max payout: 100 ASE</p>
                )}
              </div>

              {/* Target Multiplier Slider */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 font-medium">Target Multiplier</span>
                  <span className="text-cyan-400 font-bold font-mono text-sm">{targetMultiplier.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min="1.05"
                  max="50"
                  step="0.05"
                  value={targetMultiplier}
                  onChange={(event) => setTargetMultiplier(Number.parseFloat(event.target.value))}
                  disabled={isRolling}
                  aria-label="Target multiplier"
                  className="w-full accent-indigo-500 cursor-pointer bg-[#050711] h-2 rounded-lg disabled:opacity-60"
                />
                <div className="flex flex-wrap gap-1.5">
                  {MULTIPLIER_CHIPS.map((chip) => (
                    <Chip
                      key={chip}
                      active={targetMultiplier === chip}
                      disabled={isRolling}
                      onClick={() => setTargetMultiplier(chip)}
                    >{chip}x</Chip>
                  ))}
                </div>
              </div>

              {/* Stats Summary */}
              <div className="space-y-2.5 pt-3 border-t border-slate-800/60 text-xs">
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Win Probability:</span>
                    <span className="font-mono text-white font-bold">{winProbability}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#050711] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-300"
                      style={{ width: `${winProbabilityNumber}%` }}
                    />
                  </div>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Potential Gross Payout:</span>
                  <span className="font-mono text-cyan-400 font-bold">{potentialPayout} ASE</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Profit if you win:</span>
                  <span className="font-mono text-emerald-400 font-bold">+{potentialProfit} ASE</span>
                </div>
              </div>
            </div>

            {/* Action Button */}
            <button
              onClick={pendingPlay ? retryPendingPlay : executeRound}
              disabled={playDisabled}
              className="mt-6 w-full bg-gradient-to-r from-indigo-600 via-purple-600 to-cyan-500 hover:from-indigo-500 hover:to-cyan-400 text-white py-3.5 rounded-xl font-black tracking-wider text-xs uppercase shadow-lg shadow-indigo-600/30 transition-all transform active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isRolling ? (pendingPlay ? 'Settling...' : 'Flipping...') : pendingPlay ? 'Check Existing Round' : connected ? 'Flip & Win' : 'Connect Wallet'}
            </button>
          </div>

          {/* Right Panel: Live Multiplier & Animation Screen */}
          <div className="md:col-span-7 bg-[#0b0e1d]/90 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-6 sm:p-8 flex flex-col justify-between shadow-2xl transition-all duration-300 hover:border-indigo-500/30 min-h-[380px]">
            <div className="flex-1 flex flex-col items-center justify-center space-y-4">
              <div className="relative">
                <div className={`absolute -inset-1 rounded-full bg-gradient-to-r ${glowColor} opacity-20 blur-xl animate-pulse transition-all duration-500`}></div>
                <div className={`relative text-6xl md:text-8xl font-black font-mono tracking-tighter drop-shadow-2xl transition-colors duration-300 ${numberColor}`}>
                  {multiplierDisplay}
                </div>
              </div>

              {lastResult && (
                <div className="text-[11px] font-mono text-slate-400">
                  Target <span className="text-cyan-300 font-bold">{lastResult.target}x</span>
                  {' · '}Rolled <span className={`font-bold ${lastResult.won ? 'text-emerald-300' : 'text-rose-300'}`}>{lastResult.roll ? `${lastResult.roll}x` : '—'}</span>
                </div>
              )}

              {statusText && (
                <div aria-live="polite" className={`text-[11px] font-extrabold tracking-widest uppercase text-center ${statusColor}`}>
                  {statusText}
                </div>
              )}

              <RoundSteps phase={phase} />
            </div>

            {/* Recent History Bar */}
            <div className="border-t border-slate-800/60 pt-4 flex items-center justify-between text-xs text-slate-500 gap-2">
              <span className="font-semibold">Recent Flips:</span>
              <div className="flex flex-wrap justify-end gap-2 font-mono">
                {recentRolls.length ? recentRolls.map((roll) => (
                  <span
                    key={roll.id}
                    className={`px-3 py-1 rounded-lg font-extrabold text-[11px] border shadow-sm ${
                      roll.won
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >{roll.label}</span>
                )) : <span className="text-slate-600 text-xs">No rounds settled yet</span>}
              </div>
            </div>
          </div>

        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 text-center px-4 py-4 text-[11px] text-slate-500 border-t border-slate-900/80 bg-[#070914]/80 backdrop-blur-md space-y-1">
        <div>
          Powered by Asentum Chain · Native ASE stakes
          {CONTRACT_ADDRESS && (
            <>
              {' · '}
              <a
                href={`${EXPLORER_BASE}/address/${CONTRACT_ADDRESS}`}
                target="_blank"
                rel="noreferrer"
                className="text-slate-400 underline hover:text-cyan-300"
              >View contract</a>
            </>
          )}
        </div>
        <div className="text-indigo-400 font-medium">
          AseFlip v2 · Testnet demo · Play ASE has no real value
          {' · '}
          <button onClick={() => setShowInfo(true)} className="underline hover:text-indigo-300 cursor-pointer">How results work</button>
        </div>
      </footer>

      {showInfo && <InfoModal onClose={() => setShowInfo(false)} />}
    </div>
  );
}
