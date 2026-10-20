import React, { useEffect, useRef, useState } from 'react';
import { ConnectButton, useAsentum, useBalance, useContract, useWallet } from '@asentum/connect';

// Set VITE_ASEBET_CONTRACT_ADDRESS to the contract you deployed from contracts/ase-flip.js.
const CONTRACT_ADDRESS = String(import.meta.env.VITE_ASEBET_CONTRACT_ADDRESS || '').trim();
const EXPLORER_BASE = 'https://explorer.asentum.com';
const WEI_PER_ASE = 10n ** 18n;
const PENDING_STORAGE_KEY = 'aseflip:v3:pending-round';
const STATS_STORAGE_KEY = 'aseflip:v3:local-stats';
const THEME_STORAGE_KEY = 'aseflip:v3:theme';
const SOUND_STORAGE_KEY = 'aseflip:v3:sound';
const ASSUMED_BLOCK_SECONDS = 2; // only used if the contract's getBlock() view is unavailable
const STAKE_CHIPS = ['2.5', '5', '10', '25', '50', '100', '200'];
const MULTIPLIER_CHIPS = [1.5, 2, 2.5, 3, 4, 5, 10, 25];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseAseToWei(input) {
  const text = String(input ?? '').trim();
  if (!/^\d+(?:\.\d{1,18})?$/.test(text)) throw new Error('Enter an ASE amount with up to 18 decimals.');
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

function randomHex(bytes) {
  const values = new Uint8Array(bytes);
  window.crypto.getRandomValues(values);
  return Array.from(values, (b) => b.toString(16).padStart(2, '0')).join('');
}

function loadPending() {
  try {
    const raw = window.localStorage.getItem(PENDING_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function savePending(round) {
  try {
    if (round) window.localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(round));
    else window.localStorage.removeItem(PENDING_STORAGE_KEY);
  } catch (error) {
    console.warn('Could not persist the pending round locally:', error);
  }
}

// The contract rolls 0-9999 and you win if roll < winChanceBps. This turns the roll into the
// multiplier it "reached", in hundredths. It is exactly equivalent: shown >= target <=> win.
function shownHundredths(roll, chanceBps, multH) {
  return Math.floor((Number(chanceBps) * Number(multH)) / (Number(roll) + 1));
}
const formatX = (hundredths) => (hundredths >= 100000 ? '1000x+' : `${(hundredths / 100).toFixed(2)}x`);

const EMPTY_STATS = { plays: 0, wins: 0, losses: 0, currentWinStreak: 0, bestWinStreak: 0, badges: [] };

function loadLocalValue(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function loadStats() {
  const saved = loadLocalValue(STATS_STORAGE_KEY, EMPTY_STATS);
  return {
    ...EMPTY_STATS,
    ...(saved && typeof saved === 'object' ? saved : {}),
    badges: Array.isArray(saved?.badges) ? saved.badges : [],
  };
}

function getEarnedBadges(stats) {
  const badges = [];
  if (stats.plays >= 1) badges.push({ id: 'first-flip', title: 'First Flip', note: 'Completed your first play', icon: '🪙' });
  if (stats.currentWinStreak >= 5 || stats.bestWinStreak >= 5) badges.push({ id: 'hot-streak', title: 'Hot Streak', note: 'Won 5 plays in a row', icon: '🔥' });
  if (stats.bestMultiplier >= 10) badges.push({ id: 'big-hit', title: 'Big Hit', note: 'Reached 10x or more', icon: '⚡' });
  if (stats.wins >= 10) badges.push({ id: 'ten-wins', title: 'Double Digits', note: 'Won 10 plays', icon: '🏆' });
  return badges;
}

const ROUND_STEPS = ['Stake', 'Wait', 'Reveal', 'Result'];
const PHASE_PROGRESS = { idle: -1, approve: 0, wait: 1, reveal: 2, done: 4 };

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
              <span className={`h-2 w-2 rounded-full transition-colors duration-300 ${complete ? 'bg-emerald-400' : active ? 'bg-cyan-300 animate-pulse' : 'bg-slate-700'}`} />
              <span className={`text-[10px] font-bold uppercase tracking-wider ${complete ? 'text-emerald-300' : active ? 'text-cyan-200' : 'text-slate-600'}`}>{label}</span>
            </div>
            {index < ROUND_STEPS.length - 1 && <span className={`h-px w-4 ${index < progress ? 'bg-emerald-500/50' : 'bg-slate-800'}`} />}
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
        active ? 'bg-indigo-500/20 border-indigo-400/60 text-indigo-200' : 'bg-[#050711] border-slate-800 text-slate-400 hover:border-indigo-500/40 hover:text-slate-200'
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="How results work">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0b0e1d] p-6 shadow-2xl space-y-4" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase tracking-widest text-indigo-300">How results work</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-white text-lg leading-none cursor-pointer">×</button>
        </div>

        <ol className="space-y-3 text-xs text-slate-300 leading-relaxed list-decimal list-inside marker:text-indigo-400 marker:font-bold">
          <li><span className="font-bold text-white">Choose your stake and target multiplier.</span> The higher the target, the lower your win chance. Your ASE goes straight to the smart contract; the website does not need a game server.</li>
          <li><span className="font-bold text-white">Wait a few blocks.</span> The contract only allows the result to be drawn after a short delay.</li>
          <li><span className="font-bold text-white">Reveal the result.</span> You submit a second transaction to request settlement. Anyone can also call the permissionless settlement method once it is available.</li>
          <li><span className="font-bold text-white">Fee on each completed play.</span> The fee is 1% of your stake on both wins and losses. Unresolved plays that are refunded do not pay a fee.</li>
        </ol>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-[11px] text-amber-200/90 leading-relaxed">
          <span className="font-bold">Testnet warning:</span> results use block timestamp/number data. A technical player may predict or grind outcomes, and refunding an unresolved play after the deadline creates an opt-out risk. This is not provably fair and is not safe for real-value play.
        </div>

        <div className="text-[11px] text-slate-400 leading-relaxed">
          You can check the bankroll and every round yourself on the Asentum explorer
          {CONTRACT_ADDRESS && (
            <>
              {': '}
              <a href={`${EXPLORER_BASE}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer" className="text-cyan-300 underline hover:text-cyan-200">view the contract</a>
            </>
          )}
          .
        </div>

        <button onClick={onClose} className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2.5 text-xs font-black uppercase tracking-wider text-white transition cursor-pointer">Got it</button>
      </div>
    </div>
  );
}

export default function App() {
  const client = useAsentum();
  const contract = useContract(CONTRACT_ADDRESS);
  const contractRef = useRef(contract);
  contractRef.current = contract;
  const { connected, openConnect, address } = useWallet();
  const { balance, refresh } = useBalance();

  const [flips, setFlips] = useState([]);
  const [customCfg, setCustomCfg] = useState(null);
  const [accounting, setAccounting] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState('custom');
  const [selectedId, setSelectedId] = useState('');
  const [betAmount, setBetAmount] = useState('2.5');
  const [targetMultiplier, setTargetMultiplier] = useState(2.0);

  const [bigText, setBigText] = useState('—');
  const [captionText, setCaptionText] = useState('');
  const [statusText, setStatusText] = useState('READY TO FLIP');
  const [statusColor, setStatusColor] = useState('text-slate-400');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [lastResult, setLastResult] = useState(null);
  const [recent, setRecent] = useState([]);
  const [pending, setPending] = useState(loadPending);
  const [pendingPlay, setPendingPlay] = useState(null);
  const [currentBlock, setCurrentBlock] = useState(null);
  const [showInfo, setShowInfo] = useState(false);
  const [localStats, setLocalStats] = useState(loadStats);
  const [theme, setTheme] = useState(() => loadLocalValue(THEME_STORAGE_KEY, 'dark') === 'neon' ? 'neon' : 'dark');
  const [soundEnabled, setSoundEnabled] = useState(() => loadLocalValue(SOUND_STORAGE_KEY, true) !== false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [shareMessage, setShareMessage] = useState('');
  const earnedBadges = getEarnedBadges(localStats);

  const containerRef = useRef(null);
  const [mousePos, setMousePos] = useState({ x: -1000, y: -1000 });
  const [isHovered, setIsHovered] = useState(false);
  const spinTimerRef = useRef(null);

  useEffect(() => {
    try { window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(localStats)); } catch { /* local stats are optional */ }
  }, [localStats]);

  useEffect(() => {
    try { window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme)); } catch { /* theme preference is optional */ }
  }, [theme]);

  useEffect(() => {
    try { window.localStorage.setItem(SOUND_STORAGE_KEY, JSON.stringify(soundEnabled)); } catch { /* sound preference is optional */ }
  }, [soundEnabled]);

  useEffect(() => {
    if (!showConfetti) return undefined;
    const timer = window.setTimeout(() => setShowConfetti(false), 2400);
    return () => window.clearTimeout(timer);
  }, [showConfetti]);

  const formattedWalletBalance = balance === null ? '—' : formatWei(balance, 2);
  const presetFlips = flips.filter((f) => f.active && !f.custom);
  const customAvailable = Boolean(customCfg && customCfg.active);
  const effectiveMode = customAvailable && (mode === 'custom' || presetFlips.length === 0) ? 'custom'
    : (presetFlips.length > 0 ? 'presets' : 'custom');

  let freeBankroll = null;
  try {
    if (accounting?.availableSurplusWei !== undefined) freeBankroll = BigInt(String(accounting.availableSurplusWei));
  } catch {
    freeBankroll = null;
  }
  let maxGross = null;
  try {
    if (accounting?.maxGrossPayoutWei) maxGross = BigInt(String(accounting.maxGrossPayoutWei));
  } catch {
    maxGross = null;
  }
  // The contract only accepts a play if existing free collateral can cover the
  // additional liability (gross payout minus the stake attached to the play).
  const coversProfit = (stake, gross) => freeBankroll === null || gross - stake <= freeBankroll;

  // ----- plan for CUSTOM mode (stake + multiplier chosen by player) -----
  const minMultH = customCfg ? Number(customCfg.minMultiplierHundredths) : 105;
  const maxMultH = customCfg ? Number(customCfg.maxMultiplierHundredths) : 5000;
  const minStakeWei = customCfg ? BigInt(customCfg.minStakeWei) : 25n * WEI_PER_ASE / 10n;
  const maxStakeWei = customCfg ? BigInt(customCfg.maxStakeWei) : 200n * WEI_PER_ASE;
  const edgeBps = customCfg ? BigInt(customCfg.edgeBps) : 200n;
  const customFeeBps = customCfg ? BigInt(customCfg.feeBps) : 100n;

  const customMultH = BigInt(Math.round(targetMultiplier * 100));
  let stakeParsed = false;
  let customStakeWei = 0n;
  try {
    customStakeWei = parseAseToWei(betAmount);
    stakeParsed = true;
  } catch {
    // the problem is shown inline below the input
  }
  const customChance = customMultH > 0n ? (100n * (10000n - edgeBps)) / customMultH : 0n;
  const customGross = (customStakeWei * customMultH) / 100n;
  const customFee = (customStakeWei * customFeeBps) / 10000n;
  const customNet = customGross - customFee;
  const customMath = {
    stake: customStakeWei,
    fee: customFee,
    gross: customGross,
    net: customNet,
    profit: customNet - customStakeWei,
    winPct: Number(customChance) / 100,
    rtp: (Number(customChance) / 10000) * ((Number(customMultH) / 100) - (Number(customFeeBps) / 10000)) * 100,
  };
  const maxStakeForMultiplier = (() => {
    const byPayout = maxGross !== null && customMultH > 0n ? (maxGross * 100n) / customMultH : maxStakeWei;
    return byPayout < maxStakeWei ? byPayout : maxStakeWei;
  })();

  let customProblem = '';
  if (!stakeParsed) customProblem = 'Enter a valid ASE amount.';
  else if (customStakeWei < minStakeWei) customProblem = `Minimum stake is ${formatWei(minStakeWei, 2)} ASE.`;
  else if (customStakeWei > maxStakeWei) customProblem = `Maximum stake is ${formatWei(maxStakeWei, 0)} ASE.`;
  else if (maxGross !== null && customGross > maxGross) customProblem = `Gross payout cap is ${formatWei(maxGross, 0)} ASE. Lower your stake or multiplier.`;
  else if (!coversProfit(customStakeWei, customGross)) {
    customProblem = `House bankroll can't cover this payout right now (max profit available: ${formatWei(freeBankroll, 2)} ASE).`;
  } else if (customChance < 1n) customProblem = 'Multiplier too high.';

  // ----- plan for PRESETS mode -----
  const selectedPreset = presetFlips.find((f) => f.id === selectedId) || null;
  const presetMath = (flip) => {
    const stake = BigInt(flip.stakeWei);
    const gross = (stake * BigInt(flip.multiplierHundredths)) / 100n;
    const fee = (stake * BigInt(flip.feeBps)) / 10000n;
    return {
      stake, gross, fee, net: gross - fee, profit: gross - fee - stake,
      winPct: Number(flip.winChanceBps) / 100,
      rtp: (Number(flip.winChanceBps) / 10000) * ((Number(flip.multiplierHundredths) / 100) - (Number(flip.feeBps) / 10000)) * 100,
    };
  };
  const presetProblem = selectedPreset
    ? (maxGross !== null && presetMath(selectedPreset).gross > maxGross
      ? 'This preset exceeds the current gross payout cap.'
      : (!coversProfit(presetMath(selectedPreset).stake, presetMath(selectedPreset).gross) ? 'House bankroll too low for this flip right now.' : ''))
    : 'Pick a flip.';

  const activeProblem = effectiveMode === 'custom' ? customProblem : presetProblem;
  const shownMath = effectiveMode === 'custom' ? customMath : (selectedPreset ? presetMath(selectedPreset) : null);
  const idleBig = effectiveMode === 'custom'
    ? `${(Number(customMultH) / 100).toFixed(2)}x`
    : (selectedPreset ? `${(Number(selectedPreset.multiplierHundredths) / 100).toFixed(2)}x` : '—');
  const idleCaption = shownMath ? `Win chance ${shownMath.winPct.toFixed(2)}%` : '';

  const handleMouseMove = (e) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  async function loadChain() {
    if (!CONTRACT_ADDRESS) return;
    try {
      const [list, acc] = await Promise.all([
        contractRef.current.view('listFlips'),
        contractRef.current.view('getAccounting'),
      ]);
      const clean = Array.isArray(list) ? list.filter(Boolean) : [];
      setFlips(clean);
      setAccounting(acc);
      setLoadError('');
      try {
        const blockInfo = await contractRef.current.view('getBlock');
        const blockNumber = Number(blockInfo?.blockNumber);
        setCurrentBlock(Number.isFinite(blockNumber) ? blockNumber : null);
      } catch {
        setCurrentBlock(null);
      }
      const localRound = loadPending();
      if (localRound && localRound.contractAddress === CONTRACT_ADDRESS) {
        try {
          setPendingPlay(await contractRef.current.view('getPlay', [localRound.flipId, localRound.playId]));
        } catch {
          setPendingPlay(null);
        }
      } else {
        setPendingPlay(null);
      }
      setSelectedId((current) => {
        if (current && clean.some((f) => f.id === current && f.active && !f.custom)) return current;
        const first = clean.find((f) => f.active && !f.custom);
        return first ? first.id : '';
      });
    } catch (error) {
      setLoadError(error?.message || 'Could not read the contract.');
      return;
    }
    try {
      setCustomCfg(await contractRef.current.view('getCustomConfig'));
    } catch {
      setCustomCfg(null); // older contract without custom play: presets only
    }
  }

  useEffect(() => {
    loadChain();
    const timer = setInterval(loadChain, 20000);
    return () => clearInterval(timer);
    // contractRef always holds the latest contract wrapper.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, address]);

  function startSpin() {
    clearInterval(spinTimerRef.current);
    spinTimerRef.current = setInterval(() => {
      // Animation only: this never decides or confirms the result.
      setBigText(`${(1 + Math.pow(Math.random(), 3) * 14).toFixed(2)}x`);
    }, 55);
  }

  function stopSpin() {
    if (spinTimerRef.current) clearInterval(spinTimerRef.current);
    spinTimerRef.current = null;
  }

  function storePending(round) {
    setPending(round);
    savePending(round);
  }

  async function readPlay(round) {
    try {
      return await contractRef.current.view('getPlay', [round.flipId, round.playId]);
    } catch {
      return null;
    }
  }

  async function pollPlay(round, timeoutMs, untilNotPending = false) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const play = await readPlay(round);
      if (play && (!untilNotPending || play.status !== 'pending')) return play;
      await delay(1000);
    }
    return null;
  }

  async function readBlock() {
    try {
      const info = await contractRef.current.view('getBlock');
      const number = Number(info?.blockNumber);
      return Number.isFinite(number) ? number : null;
    } catch {
      return null;
    }
  }

  async function waitForBlock(target, startedAtMs, delayBlocks) {
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
      const current = await readBlock();
      if (current !== null) {
        setCaptionText(`Block ${Math.min(current, target)} of ${target}`);
        if (current >= target) return;
      } else if (Date.now() - startedAtMs > (delayBlocks * ASSUMED_BLOCK_SECONDS + 2) * 1000) {
        return; // getBlock unavailable: fall back to elapsed time
      }
      await delay(1000);
    }
  }

  function playWinSound() {
    if (!soundEnabled) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const audio = new AudioContextClass();
      const now = audio.currentTime;
      [659.25, 880, 1174.66].forEach((frequency, index) => {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, now + index * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.12, now + index * 0.09 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.09 + 0.19);
        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.start(now + index * 0.09);
        oscillator.stop(now + index * 0.09 + 0.2);
      });
      window.setTimeout(() => audio.close().catch(() => {}), 700);
    } catch {
      // Audio is an enhancement only; wallet and game flow must never depend on it.
    }
  }

  async function shareWin() {
    if (!lastResult?.won) return;
    setShareMessage('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 630;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not create the share image.');
      const gradient = ctx.createLinearGradient(0, 0, 1200, 630);
      gradient.addColorStop(0, '#080b1d');
      gradient.addColorStop(0.55, '#191044');
      gradient.addColorStop(1, '#052a35');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1200, 630);
      ctx.strokeStyle = 'rgba(103,232,249,0.35)';
      ctx.lineWidth = 3;
      ctx.strokeRect(28, 28, 1144, 574);
      ctx.fillStyle = '#a5f3fc';
      ctx.font = '800 32px Arial, sans-serif';
      ctx.fillText('ASEFLIP', 76, 100);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 84px Arial, sans-serif';
      ctx.fillText('I JUST WON', 76, 230);
      ctx.fillStyle = '#6ee7b7';
      ctx.font = '900 112px Arial, sans-serif';
      ctx.fillText(formatWei(lastResult.payoutWei, 2) + ' ASE', 72, 365);
      ctx.fillStyle = '#c4b5fd';
      ctx.font = '700 42px Arial, sans-serif';
      ctx.fillText(formatX(lastResult.shown) + ' HIT', 78, 445);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '28px Arial, sans-serif';
      ctx.fillText('Playing on Asentum Testnet · Testnet tokens have no real value', 78, 535);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not create the share image.');
      const file = new File([blob], 'aseflip-win.png', { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: 'My AseFlip win', text: `I hit ${formatX(lastResult.shown)} on AseFlip! Testnet only.`, files: [file] });
        setShareMessage('Share sheet opened.');
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'aseflip-win.png';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setShareMessage('Win image downloaded. Share it on X or Telegram.');
      }
    } catch (error) {
      if (error?.name !== 'AbortError') setShareMessage('Could not share the image on this browser. Try again or take a screenshot.');
    }
  }

  function finishRound(round, play) {
    stopSpin();
    const roll = Number(play.roll);
    const won = play.won === true;
    const multH = Number(play.multiplierHundredths);
    const shown = shownHundredths(roll, play.winChanceBps, multH);
    setBigText(formatX(shown));
    setCaptionText(`Needed ${(multH / 100).toFixed(2)}x or more · Fee ${formatWei(play.feeWei, 3)} ASE`);
    setLastResult({ won, shown, target: multH, payoutWei: play.payoutWei, feeWei: play.feeWei });
    setLocalStats((previous) => {
      const next = {
        ...previous,
        plays: previous.plays + 1,
        wins: previous.wins + (won ? 1 : 0),
        losses: previous.losses + (won ? 0 : 1),
        currentWinStreak: won ? previous.currentWinStreak + 1 : 0,
        bestWinStreak: Math.max(previous.bestWinStreak, won ? previous.currentWinStreak + 1 : 0),
        bestMultiplier: Math.max(Number(previous.bestMultiplier || 0), shown / 100),
      };
      next.badges = getEarnedBadges(next).map((badge) => badge.id);
      return next;
    });
    if (won) {
      setShowConfetti(true);
      playWinSound();
    }
    setPhase('done');
    if (won) {
      setStatusText(`🎉 YOU WON • PAID ${formatWei(play.payoutWei, 3)} ASE`);
      setStatusColor('text-emerald-400 font-bold');
    } else {
      setStatusText(`ROUND LOST • ${formatWei(play.feeWei, 3)} ASE FEE ACCOUNTED`);
      setStatusColor('text-rose-400 font-bold');
    }
    setRecent((previous) => [{ id: round.playId, label: formatX(shown), won }, ...previous.filter((r) => r.id !== round.playId)].slice(0, 6));
    storePending(null);
    refresh();
    loadChain();
  }

  // Runs (or resumes) a round from wherever it got to. Safe to call again after a refresh.
  async function continueRound(initial) {
    const round = { ...initial };
    if (round.contractAddress !== CONTRACT_ADDRESS) {
      throw new Error('This round belongs to a different contract. Do not stake again until it is recovered.');
    }

    let play = await readPlay(round);
    if (!play) {
      setPhase('wait');
      setStatusText('STAKE SUBMITTED — WAITING FOR CONFIRMATION...');
      setStatusColor('text-amber-400 font-bold');
      try {
        const receipt = await client.waitReceipt(round.stakeTxHash, 120000);
        if (receipt && receipt.success !== true) {
          storePending(null);
          const revert = new Error('The stake transaction reverted. No ASE was taken.');
          revert.reverted = true;
          throw revert;
        }
      } catch (error) {
        if (error.reverted) throw error;
        // receipt timeout: fall through and look for the play directly
      }
      play = await pollPlay(round, 30000);
      if (!play) throw new Error('Your stake is not visible on-chain yet. Press Continue in a moment.');
    }

    if (play.status === 'refunded') {
      storePending(null);
      setPhase('idle');
      throw new Error('This round was refunded. Your full stake went back to your wallet.');
    }
    if (play.status === 'settled') {
      finishRound(round, play);
      return;
    }

    const autoAt = Number(play.autoSettleAtBlock);
    const autoDelay = Math.max(1, autoAt - Number(play.createdBlock));
    setPhase('wait');
    setStatusText('STAKE CONFIRMED — WAITING A FEW BLOCKS...');
    setStatusColor('text-cyan-300 font-bold');
    await waitForBlock(autoAt, round.stakeSubmittedAtMs || Date.now(), autoDelay);

    setPhase('reveal');
    setStatusText('CONFIRM SETTLEMENT IN YOUR WALLET...');
    setStatusColor('text-purple-400 font-bold');
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      try {
        const txHash = await contractRef.current.call('settleAuto', [round.flipId, round.playId]);
        if (txHash) {
          setStatusText('SETTLING THE RESULT ON-CHAIN...');
          setStatusColor('text-amber-400 font-bold');
          await client.waitReceipt(txHash, 90000).catch(() => null);
        }
        break;
      } catch (error) {
        const text = String(error?.message || error);
        if (/only after block/i.test(text) && attempt < 4) { await delay(2500); continue; }
        if (/not pending/i.test(text)) break; // someone else already settled or refunded it
        if (/refunded|unknown play/i.test(text)) break;
        throw error;
      }
    }

    play = await pollPlay(round, 30000, true);
    if (play && play.status === 'settled') {
      finishRound(round, play);
      return;
    }
    if (play && play.status === 'refunded') {
      storePending(null);
      setPhase('idle');
      throw new Error('This round was refunded. Your full stake went back to your wallet.');
    }
    throw new Error('Settlement was sent but the result is not visible yet. Press Continue in a moment.');
  }

  function reportError(error) {
    console.error('AseFlip error:', error);
    stopSpin();
    const text = String(error?.message || error);
    if (/rejected|dismissed|denied|cancel/i.test(text)) {
      if (loadPending()) {
        setStatusText('WALLET REQUEST CANCELLED — YOUR ROUND IS SAFE. PRESS CONTINUE.');
        setStatusColor('text-amber-400 font-bold');
      } else {
        setPhase('idle');
        setStatusText('WALLET REQUEST CANCELLED');
        setStatusColor('text-rose-400 font-bold');
      }
      return;
    }
    if (!loadPending()) setPhase('idle');
    setStatusText(text.toUpperCase().slice(0, 140));
    setStatusColor(loadPending() ? 'text-amber-400 font-bold' : 'text-rose-400 font-bold');
  }

  async function playSelected() {
    if (busy) return;
    if (pending) {
      await resumePending();
      return;
    }
    if (!connected) {
      openConnect();
      return;
    }
    if (!CONTRACT_ADDRESS) return;
    if (activeProblem) {
      setStatusText(activeProblem.toUpperCase().slice(0, 140));
      setStatusColor('text-rose-400 font-bold');
      return;
    }
    if (!window.crypto?.getRandomValues) {
      setStatusText('SECURE RANDOMNESS IS UNAVAILABLE IN THIS BROWSER');
      setStatusColor('text-rose-400 font-bold');
      return;
    }

    let flipId;
    let name;
    let stakeWei;
    let method;
    let args;
    const playId = randomHex(16);
    const playerSeed = randomHex(8);
    if (effectiveMode === 'custom') {
      flipId = String(customCfg?.flipId || '1');
      name = 'Custom';
      stakeWei = String(customStakeWei);
      method = 'playCustom';
      args = [playId, playerSeed, String(customMultH), String(customChance)];
    } else {
      const f = selectedPreset;
      flipId = f.id;
      name = f.name;
      stakeWei = f.stakeWei;
      method = 'playFlip';
      args = [f.id, playId, playerSeed, f.multiplierHundredths, f.winChanceBps, f.feeBps];
    }

    setBusy(true);
    setLastResult(null);
    setPhase('approve');
    startSpin();
    setCaptionText('');
    setStatusText('APPROVE THE STAKE IN YOUR WALLET...');
    setStatusColor('text-purple-400 font-bold');
    try {
      const txHash = await contractRef.current.call(method, args, stakeWei);
      if (!txHash || typeof txHash !== 'string') throw new Error('Wallet did not return a transaction hash. No round was started.');
      const round = {
        contractAddress: CONTRACT_ADDRESS,
        flipId,
        name,
        playId,
        stakeWei,
        stakeTxHash: txHash,
        stakeSubmittedAtMs: Date.now(),
      };
      storePending(round);
      await continueRound(round);
    } catch (error) {
      reportError(error);
      loadChain();
    } finally {
      stopSpin();
      setBusy(false);
      refresh();
    }
  }

  async function resumePending() {
    if (!pending || busy) return;
    if (!connected) {
      openConnect();
      return;
    }
    setBusy(true);
    setLastResult(null);
    startSpin();
    try {
      await continueRound(pending);
    } catch (error) {
      reportError(error);
    } finally {
      stopSpin();
      setBusy(false);
      refresh();
    }
  }

  async function refundPending() {
    if (!pending || busy) return;
    if (!connected) {
      openConnect();
      return;
    }
    if (!pendingPlay || pendingPlay.status !== 'pending') {
      setStatusText('NO REFUNDABLE PENDING PLAY WAS FOUND');
      setStatusColor('text-rose-400 font-bold');
      return;
    }
    const refundAt = Number(pendingPlay.refundAvailableAtBlock);
    if (currentBlock === null || currentBlock < refundAt) {
      setStatusText(`REFUND AVAILABLE AFTER BLOCK ${refundAt}`);
      setStatusColor('text-amber-400 font-bold');
      return;
    }
    setBusy(true);
    setStatusText('CONFIRM REFUND IN YOUR WALLET...');
    setStatusColor('text-purple-400 font-bold');
    try {
      const txHash = await contractRef.current.call('refundFlip', [pending.flipId, pending.playId]);
      if (txHash) await client.waitReceipt(txHash, 90000).catch(() => null);
      const play = await pollPlay(pending, 30000, true);
      if (!play || play.status !== 'refunded') {
        throw new Error('Refund was submitted but is not confirmed yet. Press Continue to check again.');
      }
      storePending(null);
      setPendingPlay(null);
      setPhase('idle');
      setLastResult(null);
      setCaptionText(`Full stake refunded: ${formatWei(play.stakeWei, 3)} ASE`);
      setStatusText('REFUND CONFIRMED • NO FEE CHARGED');
      setStatusColor('text-emerald-400 font-bold');
      setBigText('REFUNDED');
      refresh();
      await loadChain();
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
      refresh();
    }
  }

  const refundReady = Boolean(
    pending && pendingPlay && pendingPlay.status === 'pending' && currentBlock !== null &&
    currentBlock >= Number(pendingPlay.refundAvailableAtBlock)
  );

  const outcome = lastResult ? (lastResult.won ? 'win' : 'loss') : null;
  const numberColor = outcome === 'win' ? 'text-emerald-300' : outcome === 'loss' ? 'text-rose-300' : 'text-white';
  const glowColor = outcome === 'win' ? 'from-emerald-400 to-cyan-400' : outcome === 'loss' ? 'from-rose-500 to-orange-400' : 'from-indigo-500 to-cyan-500';
  const showRound = busy || lastResult;
  const playDisabled = busy || (!pending && (!CONTRACT_ADDRESS || (connected && Boolean(activeProblem))));
  const buttonLabel = busy
    ? (phase === 'reveal' ? 'Settling...' : phase === 'approve' ? 'Confirm in wallet...' : 'Flipping...')
    : pending ? 'Continue Round'
      : !connected ? 'Connect Wallet' : 'Flip & Win';

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`aseflip-app relative bg-[#05060f] text-slate-100 font-sans min-h-screen flex flex-col justify-between overflow-hidden selection:bg-indigo-500 selection:text-white ${theme === 'neon' ? 'aseflip-neon' : ''}`} data-theme={theme}
    >
      <div
        className="pointer-events-none absolute -inset-px transition-opacity duration-300 rounded-3xl"
        style={{ opacity: isHovered ? 1 : 0, background: `radial-gradient(600px circle at ${mousePos.x}px ${mousePos.y}px, rgba(99, 102, 241, 0.08), transparent 80%)` }}
      />

      {showConfetti && (
        <div className="aseflip-confetti pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden="true">
          {Array.from({ length: 28 }, (_, index) => <span key={index} style={{ left: `${(index * 37) % 100}%`, animationDelay: `${(index % 8) * 0.08}s`, animationDuration: `${1.3 + (index % 5) * 0.18}s` }}>{['✦', '●', '◆', '✧'][index % 4]}</span>)}
        </div>
      )}

      <header className="relative z-30 border-b border-slate-900/80 bg-[#070914] px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <img src="/logo-mark.svg" alt="ASEFLIP logo" className="h-10 w-10" />
          <div>
            <h1 className="font-black tracking-[0.18em] text-lg text-white leading-none">ASEFLIP</h1>
            <p className="text-[10px] text-indigo-400 font-semibold tracking-widest uppercase mt-1">Flip Your Assets</p>
          </div>
        </div>
        <div className="flex items-center space-x-2 sm:space-x-3">
          <button type="button" onClick={() => setSoundEnabled((value) => !value)} className="rounded-lg border border-slate-800 bg-[#0e1024] px-2.5 py-2 text-[10px] font-bold text-slate-300 hover:border-cyan-400/60" aria-label={soundEnabled ? 'Mute win sounds' : 'Enable win sounds'} title={soundEnabled ? 'Mute win sounds' : 'Enable win sounds'}>{soundEnabled ? '🔊' : '🔇'} <span className="hidden sm:inline">{soundEnabled ? 'Sound' : 'Muted'}</span></button>
          <button type="button" onClick={() => setTheme((value) => value === 'dark' ? 'neon' : 'dark')} className="rounded-lg border border-slate-800 bg-[#0e1024] px-2.5 py-2 text-[10px] font-bold text-slate-300 hover:border-fuchsia-400/60" title="Switch visual theme">{theme === 'dark' ? '⚡' : '🌑'} <span className="hidden sm:inline">{theme === 'dark' ? 'Neon' : 'Dark'}</span></button>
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

      {!CONTRACT_ADDRESS && (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Contract address not configured. Set <code>VITE_ASEBET_CONTRACT_ADDRESS</code> to your deployed AseFlip contract.
        </div>
      )}

      {pending && (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <span className="flex-1">You have an unfinished round ({pending.name || 'flip'}, {String(pending.playId).slice(0, 8)}…). Continue to settle it. {refundReady ? 'The refund deadline has passed; you may claim the full stake instead.' : pendingPlay?.refundAvailableAtBlock ? `Refund eligibility starts at block ${pendingPlay.refundAvailableAtBlock}.` : ''}</span>
          <div className="flex items-center gap-3">
            {refundReady && <button onClick={refundPending} disabled={busy} className="underline font-extrabold cursor-pointer hover:text-white disabled:opacity-50 whitespace-nowrap">Refund stake</button>}
            <button onClick={resumePending} disabled={busy} className="underline font-extrabold cursor-pointer hover:text-white disabled:opacity-50 whitespace-nowrap">Continue</button>
          </div>
        </div>
      )}

      {loadError && CONTRACT_ADDRESS && (
        <div className="relative z-10 max-w-4xl w-[calc(100%-2rem)] mx-auto mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          Could not load the contract: {loadError}
        </div>
      )}

      <main className="relative z-10 max-w-4xl mx-auto px-4 py-8 w-full flex-1 flex items-center justify-center">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 w-full items-stretch">

          <div className="md:col-span-5 bg-[#0b0e1d]/90 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-6 flex flex-col justify-between shadow-2xl transition-all duration-300 hover:border-indigo-500/30">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-[11px] font-black uppercase tracking-widest text-indigo-400">{effectiveMode === 'custom' ? 'Your Flip' : 'Quick Flips'}</h2>
                {customAvailable && presetFlips.length > 0 && (
                  <div className="flex rounded-lg border border-slate-800 overflow-hidden text-[10px] font-extrabold uppercase tracking-wider">
                    <button type="button" disabled={busy} onClick={() => setMode('custom')} className={`px-2.5 py-1 cursor-pointer ${effectiveMode === 'custom' ? 'bg-indigo-500/25 text-indigo-200' : 'bg-[#050711] text-slate-500 hover:text-slate-300'}`}>Custom</button>
                    <button type="button" disabled={busy} onClick={() => setMode('presets')} className={`px-2.5 py-1 cursor-pointer ${effectiveMode === 'presets' ? 'bg-indigo-500/25 text-indigo-200' : 'bg-[#050711] text-slate-500 hover:text-slate-300'}`}>Presets</button>
                  </div>
                )}
              </div>

              {effectiveMode === 'custom' ? (
                <>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-400 font-medium">Wager Amount</span>
                      <button onClick={() => setBetAmount(formatWei(maxStakeForMultiplier, 4))} disabled={busy} className="text-cyan-400 hover:text-cyan-300 font-extrabold cursor-pointer text-[11px] disabled:opacity-40">MAX</button>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        value={betAmount}
                        onChange={(event) => setBetAmount(event.target.value)}
                        min={formatWei(minStakeWei, 1)}
                        max={formatWei(maxStakeWei, 0)}
                        step="0.1"
                        inputMode="decimal"
                        disabled={busy}
                        aria-label="Wager amount in ASE"
                        className="w-full bg-[#050711] border border-slate-800/90 rounded-xl px-4 py-3 text-white font-mono text-sm font-bold focus:outline-none focus:border-indigo-500 transition shadow-inner disabled:opacity-60"
                      />
                      <div className="absolute right-4 top-3.5 text-xs text-indigo-400 font-bold">ASE</div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {STAKE_CHIPS.filter((chip) => {
                        const v = parseAseToWei(chip);
                        return v >= minStakeWei && v <= maxStakeWei;
                      }).map((chip) => (
                        <Chip key={chip} active={Number(betAmount) === Number(chip)} disabled={busy} onClick={() => setBetAmount(chip)}>{chip}</Chip>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-400 font-medium">Target Multiplier</span>
                      <span className="text-cyan-400 font-bold font-mono text-sm">{(Number(customMultH) / 100).toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={minMultH / 100}
                      max={maxMultH / 100}
                      step="0.05"
                      value={targetMultiplier}
                      onChange={(event) => setTargetMultiplier(Number.parseFloat(event.target.value))}
                      disabled={busy}
                      aria-label="Target multiplier"
                      className="w-full accent-indigo-500 cursor-pointer bg-[#050711] h-2 rounded-lg disabled:opacity-60"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {MULTIPLIER_CHIPS.filter((c) => c * 100 >= minMultH && c * 100 <= maxMultH).map((chip) => (
                        <Chip key={chip} active={targetMultiplier === chip} disabled={busy} onClick={() => setTargetMultiplier(chip)}>{chip}x</Chip>
                      ))}
                    </div>
                  </div>

                  {customProblem
                    ? <p className="text-[10px] text-rose-400 leading-snug">{customProblem}</p>
                    : <p className="text-[10px] text-slate-500">{formatWei(minStakeWei, 1)}–{formatWei(maxStakeWei, 0)} ASE stake · Gross payout cap {maxGross !== null ? formatWei(maxGross, 0) : '10,000'} ASE</p>}
                </>
              ) : (
                <div className="space-y-2">
                  {presetFlips.map((flip) => {
                    const m = presetMath(flip);
                    const isSelected = flip.id === selectedId;
                    const covered = coversProfit(m.stake, m.gross);
                    return (
                      <button
                        key={flip.id}
                        type="button"
                        disabled={busy}
                        onClick={() => { setSelectedId(flip.id); setLastResult(null); setPhase('idle'); setStatusText('READY TO FLIP'); setStatusColor('text-slate-400'); }}
                        className={`w-full text-left rounded-xl border px-3.5 py-3 transition cursor-pointer disabled:opacity-60 ${isSelected ? 'border-indigo-400/70 bg-indigo-500/10' : 'border-slate-800 bg-[#050711] hover:border-indigo-500/40'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-white truncate">{flip.name}</span>
                          <span className="text-xs font-black font-mono text-cyan-300">{(Number(flip.multiplierHundredths) / 100).toFixed(2)}x</span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                          <span>Stake {formatWei(m.stake, 2)} ASE</span>
                          <span>Win {m.winPct.toFixed(2)}%</span>
                        </div>
                        {!covered && <div className="mt-1 text-[10px] text-rose-400">House bankroll too low right now</div>}
                      </button>
                    );
                  })}
                  {presetFlips.length === 0 && <p className="text-xs text-slate-500">No preset flips yet.</p>}
                </div>
              )}

              {shownMath && (
                <div className="space-y-2.5 pt-3 border-t border-slate-800/60 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Win chance:</span>
                      <span className="font-mono text-white font-bold">{shownMath.winPct.toFixed(2)}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#050711] overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-300" style={{ width: `${Math.min(100, shownMath.winPct)}%` }} />
                    </div>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Fee on every completed play:</span>
                    <span className="font-mono text-amber-300 font-bold">{formatWei(shownMath.fee, 4)} ASE</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Paid if you win:</span>
                    <span className="font-mono text-cyan-400 font-bold">{formatWei(shownMath.net, 3)} ASE</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Profit if you win:</span>
                    <span className="font-mono text-emerald-400 font-bold">{shownMath.profit >= 0n ? '+' : ''}{formatWei(shownMath.profit, 3)} ASE</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Return to player:</span>
                    <span className="font-mono text-slate-200 font-bold">{shownMath.rtp.toFixed(2)}%</span>
                  </div>
                  <p className="text-[10px] text-slate-500">The fee is 1% of your stake on both wins and losses. A full refund has no fee. You confirm two wallet transactions per round: stake, then settlement.</p>
                </div>
              )}
            </div>

            <button
              onClick={playSelected}
              disabled={playDisabled}
              className="mt-6 w-full bg-gradient-to-r from-indigo-600 via-purple-600 to-cyan-500 hover:from-indigo-500 hover:to-cyan-400 text-white py-3.5 rounded-xl font-black tracking-wider text-xs uppercase shadow-lg shadow-indigo-600/30 transition-all transform active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {buttonLabel}
            </button>
          </div>

          <div className="md:col-span-7 bg-[#0b0e1d]/90 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-6 sm:p-8 flex flex-col justify-between shadow-2xl transition-all duration-300 hover:border-indigo-500/30 min-h-[380px]">
            <div className="flex-1 flex flex-col items-center justify-center space-y-4">
              <div className="relative">
                <div className={`absolute -inset-1 rounded-full bg-gradient-to-r ${glowColor} opacity-20 blur-xl animate-pulse transition-all duration-500`}></div>
                <div className={`relative text-6xl md:text-8xl font-black font-mono tracking-tighter drop-shadow-2xl transition-colors duration-300 ${numberColor} ${showConfetti && lastResult?.won && lastResult.shown >= 1000 ? 'aseflip-shake' : ''}`}>{showRound ? bigText : idleBig}</div>
              </div>
              {(showRound ? captionText : idleCaption) && <div className="text-[11px] font-mono text-slate-400">{showRound ? captionText : idleCaption}</div>}
              {statusText && <div aria-live="polite" className={`text-[11px] font-extrabold tracking-widest uppercase text-center ${statusColor}`}>{statusText}</div>}
              <RoundSteps phase={phase} />
            </div>

            <div className="grid grid-cols-3 gap-2 mb-4">
              <div className="rounded-xl border border-slate-800 bg-[#090c19] px-3 py-2"><div className="text-[9px] uppercase tracking-widest text-slate-500">Plays</div><div className="text-lg font-black text-white">{localStats.plays}</div></div>
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2"><div className="text-[9px] uppercase tracking-widest text-emerald-300/70">Wins</div><div className="text-lg font-black text-emerald-300">{localStats.wins}</div></div>
              <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2"><div className="text-[9px] uppercase tracking-widest text-cyan-300/70">Best streak</div><div className="text-lg font-black text-cyan-200">{localStats.bestWinStreak}</div></div>
            </div>

            <div className="mb-4 rounded-xl border border-slate-800/80 bg-[#090c19] p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-300">Your badges</span>
                <span className="text-[9px] text-slate-600">Saved in this browser</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {earnedBadges.length ? earnedBadges.map((badge) => <span key={badge.id} title={badge.note} className="inline-flex items-center gap-1 rounded-lg border border-amber-400/25 bg-amber-400/5 px-2 py-1 text-[10px] font-bold text-amber-200">{badge.icon} {badge.title}</span>) : <span className="text-[10px] text-slate-600">Complete a play to earn your first badge.</span>}
              </div>
            </div>

            {lastResult?.won && phase === 'done' && (
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <button type="button" onClick={shareWin} className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-[10px] font-black uppercase tracking-wider text-emerald-200 hover:bg-emerald-500/20">Share win card</button>
                {shareMessage && <span role="status" className="text-[10px] text-slate-400">{shareMessage}</span>}
              </div>
            )}

            <div className="border-t border-slate-800/60 pt-4 flex items-center justify-between text-xs text-slate-500 gap-2">
              <span className="font-semibold">Recent Flips:</span>
              <div className="flex flex-wrap justify-end gap-2 font-mono">
                {recent.length ? recent.map((r) => (
                  <span key={r.id} className={`px-3 py-1 rounded-lg font-extrabold text-[11px] border shadow-sm ${r.won ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>{r.label}</span>
                )) : <span className="text-slate-600 text-xs">No rounds settled yet</span>}
              </div>
            </div>
          </div>

        </div>
      </main>

      <footer className="relative z-10 text-center px-4 py-4 text-[11px] text-slate-500 border-t border-slate-900/80 bg-[#070914]/80 backdrop-blur-md space-y-1">
        <div>
          Powered by AseFlip on Asentum Testnet Chain · Native ASE stakes · No game server
          {CONTRACT_ADDRESS && (
            <>
              {' · '}
              <a href={`${EXPLORER_BASE}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer" className="text-slate-400 underline hover:text-cyan-300">View contract</a>
            </>
          )}
        </div>
        <div className="text-indigo-400 font-medium">
          AseFlip v3 · Testnet demo · Play ASE has no real value
          {' · '}
          <button onClick={() => setShowInfo(true)} className="underline hover:text-indigo-300 cursor-pointer">How results work</button>
        </div>
      </footer>

      {showInfo && <InfoModal onClose={() => setShowInfo(false)} />}
    </div>
  );
}
