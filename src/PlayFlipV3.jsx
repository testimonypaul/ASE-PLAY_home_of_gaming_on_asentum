import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ase1ToHex } from '@asentum/connect';

const UNIT = 10n ** 18n;
const MAX_APPROVAL = 100n * UNIT;
const MAX_STAKE = 100n * UNIT;
const MULTIPLIER_OPTIONS = [1.25, 1.5, 2, 2.5, 3, 4, 5, 10, 25, 50];
const WAIT = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

function toHexAddress(address) {
  const value = String(address || '').trim();
  if (!value) return '';
  return value.toLowerCase().startsWith('ase1') ? ase1ToHex(value).toLowerCase() : value.toLowerCase();
}

function parsePlayAmount(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,16})?$/.test(raw)) throw new Error('Enter a PLAY amount with up to 16 decimal places.');
  const [whole, fraction = ''] = raw.split('.');
  const amount = BigInt(whole) * UNIT + BigInt((fraction + '0'.repeat(18)).slice(0, 18));
  if (amount % 100n !== 0n) throw new Error('Amount must be divisible by 100 base units.');
  return amount;
}

function formatPlay(value, decimals = 3) {
  try {
    const amount = BigInt(String(value || '0'));
    const whole = amount / UNIT;
    const fraction = String(amount % UNIT).padStart(18, '0').slice(0, decimals);
    return decimals ? `${whole}.${fraction.padEnd(decimals, '0')}` : String(whole);
  } catch {
    return decimals ? `0.${'0'.repeat(decimals)}` : '0';
  }
}

function parseResult(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return value; }
  }
  return value;
}

function shortAddress(value) {
  const text = String(value || '');
  return text.length > 20 ? `${text.slice(0, 9)}…${text.slice(-7)}` : text || '—';
}

function randomHex(bytes = 32) {
  if (!window.crypto?.getRandomValues) throw new Error('Secure browser randomness is unavailable.');
  const buffer = new Uint8Array(bytes);
  window.crypto.getRandomValues(buffer);
  return Array.from(buffer, (value) => value.toString(16).padStart(2, '0')).join('');
}

export default function PlayFlipV3({
  client,
  gameContract,
  tokenContract,
  contractAddress = '',
  tokenAddress,
  walletConnected = false,
  walletAddress = '',
  walletDisplayAddress = '',
  openConnect = () => {},
  waitForReceipt,
  refreshNativeBalance = () => {},
}) {
  const gameAddress = String(contractAddress || '').trim();
  const gameAddressHex = useMemo(() => {
    try { return toHexAddress(gameAddress); } catch { return ''; }
  }, [gameAddress]);
  const walletHex = useMemo(() => {
    try { return toHexAddress(walletAddress); } catch { return ''; }
  }, [walletAddress]);
  const configured = Boolean(gameAddress && gameAddressHex && gameContract?.view && gameContract?.call);
  const storageKey = `aseplay:playflip-v3:pending:${walletHex || 'unconnected'}`;
  const [stake, setStake] = useState('1');
  const [multiplier, setMultiplier] = useState(2);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Connect a wallet to check your PLAY balance and test the new wager flow.');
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
  const [nativeContractBalance, setNativeContractBalance] = useState('0');
  const [pending, setPending] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem(storageKey) || 'null'); } catch { return null; }
  });
  const [lastRound, setLastRound] = useState(null);

  useEffect(() => {
    try { setPending(JSON.parse(window.localStorage.getItem(storageKey) || 'null')); } catch { setPending(null); }
  }, [storageKey]);

  useEffect(() => {
    try {
      if (pending) window.localStorage.setItem(storageKey, JSON.stringify(pending));
      else window.localStorage.removeItem(storageKey);
    } catch { /* local recovery is a convenience, not a source of truth */ }
  }, [pending, storageKey]);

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
    const p = reads[3].status === 'fulfilled' ? String(reads[3].value || '0') : period;
    const boardCalls = [gameContract.view('leaderboard', [p, '0', '10'])];
    if (walletConnected && walletHex) boardCalls.push(gameContract.view('getPeriodVolume', [p, walletHex]));
    const boardRead = await Promise.allSettled(boardCalls);
    if (boardRead[0].status === 'fulfilled') {
      const value = parseResult(boardRead[0].value);
      setLeaderboard(Array.isArray(value?.rows) ? value.rows : []);
    }
    if (boardRead[1]?.status === 'fulfilled') setMyVolume(String(boardRead[1].value || '0'));
  }, [walletConnected, walletHex, tokenContract, configured, gameAddressHex, gameContract, period]);

  useEffect(() => {
    refresh().catch((error) => {
      setMessage(String(error?.message || error));
      setMessageTone('error');
    });
    const interval = window.setInterval(() => refresh().catch(() => {}), 12000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  useEffect(() => {
    if (!pending?.id || !configured) return undefined;
    let stopped = false;
    const check = async () => {
      try {
        const raw = await gameContract.view('getPlay', [pending.id]);
        const round = parseResult(raw);
        if (!round || stopped) return;
        if (round.status && round.status !== 'pending') {
          setLastRound(round);
          setPending(null);
          setMessage(`Round ${round.status.toUpperCase()} · payout ${formatPlay(round.payout, 3)} PLAY · period ${round.period}`);
          setMessageTone(round.status === 'won' || round.status === 'forced' ? 'success' : 'info');
          refresh().catch(() => {});
        }
      } catch { /* keep the pending round visible while the RPC catches up */ }
    };
    check();
    const interval = window.setInterval(check, 3500);
    return () => { stopped = true; window.clearInterval(interval); };
  }, [pending?.id, configured, gameContract, refresh]);

  const selectedAmount = useMemo(() => {
    try { return parsePlayAmount(stake); } catch { return 0n; }
  }, [stake]);
  const maxPayout = selectedAmount * BigInt(Math.round(multiplier * 100)) / 100n;
  const approvalReady = configured && BigInt(allowance || '0') >= selectedAmount && selectedAmount > 0n;
  const seedQueueReady = Boolean(queue
    && BigInt(queue.queued || '0') > 0n
    && BigInt(queue.currentBlock || '0') >= BigInt(queue.nextMatureAtBlock || '0'));
  const isOwner = Boolean(walletHex && owner && owner.toLowerCase() === walletHex);
  const canBet = configured && walletConnected && !busy && !pending && !accounting?.paused
    && seedQueueReady
    && selectedAmount >= UNIT && selectedAmount <= MAX_STAKE
    && BigInt(tokenBalance || '0') >= selectedAmount
    && maxPayout <= 5000n * UNIT
    && approvalReady
    && accounting?.accountingInvariantOk === true;

  async function approveGame() {
    if (!walletConnected) { openConnect(); return; }
    if (!configured) return;
    setBusy(true);
    setMessage('Confirm the one-time PLAY allowance in your wallet…');
    setMessageTone('info');
    try {
      const txHash = await tokenContract.call('approve', [gameAddressHex, MAX_APPROVAL.toString()], '0');
      if (!txHash) throw new Error('The wallet did not return an approval transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error(`PLAY approval did not confirm: ${receipt?.error || txHash}`);
      await refresh();
      setMessage('PLAY approval confirmed. Future wagers can use one wallet transaction until the allowance is spent.');
      setMessageTone('success');
    } catch (error) {
      setMessage(String(error?.message || error));
      setMessageTone('error');
    } finally {
      setBusy(false);
    }
  }

  async function play() {
    if (!walletConnected) { openConnect(); return; }
    if (!configured) return;
    if (!approvalReady) {
      setMessage('Approve PLAY for this game contract first. Approval is only needed when the allowance is insufficient.');
      setMessageTone('warning');
      return;
    }
    if (!queue || BigInt(queue.queued || '0') < 1n || BigInt(queue.nextMatureAtBlock || '0') <= 0n) {
      setMessage('The house seed queue is empty. No wager was sent.');
      setMessageTone('warning');
      return;
    }
    if (BigInt(queue.currentBlock || '0') < BigInt(queue.nextMatureAtBlock || '0')) {
      setMessage(`The next committed seed matures at block ${queue.nextMatureAtBlock}. Current block: ${queue.currentBlock || 'unknown'}. No wager was sent.`);
      setMessageTone('warning');
      return;
    }
    setBusy(true);
    setMessage('Confirm your PLAY wager in the wallet…');
    setMessageTone('info');
    try {
      const playId = randomHex(16);
      const playerSeed = randomHex(32);
      const multHundredths = String(Math.round(multiplier * 100));
      const amount = selectedAmount.toString();
      const txHash = await gameContract.call('betToken', [playId, playerSeed, multHundredths, amount], '0');
      if (!txHash) throw new Error('The wallet did not return a wager transaction hash.');
      const receipt = await waitForReceipt(txHash, 90000);
      if (!receipt?.success) throw new Error(`PLAY wager did not confirm: ${receipt?.error || txHash}`);
      setPending({ id: playId, txHash, stake: amount, multiplier: multHundredths, submittedAt: Date.now() });
      setLastRound(null);
      setMessage('Wager confirmed. Waiting for the independent house reveal; no second player settlement signature is required.');
      setMessageTone('success');
      await refresh();
    } catch (error) {
      setMessage(String(error?.message || error));
      setMessageTone('error');
    } finally {
      setBusy(false);
      refreshNativeBalance();
    }
  }

  async function emergencyRecover() {
    if (!isOwner || !configured || busy) return;
    const confirmed = window.confirm('Emergency action: pause new PLAY wagers and recover only unreserved PLAY plus any native ASE held by this game contract. Pending player payout reserves remain protected. Continue?');
    if (!confirmed) return;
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
      setMessage('Emergency action confirmed. New PLAY wagers are paused; outstanding player reserves remain in the contract.');
      setMessageTone('success');
    } catch (error) {
      setMessage(String(error?.message || error));
      setMessageTone('error');
    } finally {
      setBusy(false);
    }
  }

  const readiness = !configured
    ? 'CONTRACT ADDRESS NOT CONFIGURED'
    : accounting?.paused
      ? 'WAGERING PAUSED'
      : !queue || BigInt(queue.queued || '0') === 0n
        ? 'HOUSE SEED QUEUE EMPTY'
        : BigInt(queue.currentBlock || '0') < BigInt(queue.nextMatureAtBlock || '0')
          ? 'WAITING FOR MATURE SEED'
          : 'TESTNET QUEUE READY';
  const toneClass = messageTone === 'error' ? 'border-rose-400/30 bg-rose-400/10 text-rose-200'
    : messageTone === 'success' ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
      : messageTone === 'warning' ? 'border-amber-400/30 bg-amber-400/10 text-amber-100'
        : 'border-cyan-400/20 bg-cyan-400/5 text-cyan-100';

  return (
    <div className="mx-auto w-full max-w-6xl px-3 py-6 sm:px-6">
      <div className="overflow-hidden rounded-3xl border border-cyan-400/20 bg-[#07111d] shadow-[0_24px_90px_rgba(0,0,0,.35)]">
        <div className="border-b border-cyan-400/15 bg-[radial-gradient(ellipse_at_top_right,rgba(34,211,238,.14),transparent_55%)] p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-black tracking-[.28em] text-cyan-300">ASE-PLAY / ASE FLIP · $PLAY MODE</div>
              <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">ASE Flip <span className="text-cyan-300">· $PLAY MODE</span></h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">Wager with $PLAY directly. Settled volume counts toward the 14-day competition; no wager or referral fee is deducted.</p>
            </div>
            <div className="rounded-2xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-right">
              <div className="text-[9px] font-black tracking-[.2em] text-amber-200">TESTNET ONLY</div>
              <div className="mt-1 text-xs font-bold text-amber-100">{readiness}</div>
            </div>
          </div>
          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-black/20 p-3"><div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">Wager fee</div><div className="mt-1 text-xl font-black text-emerald-300">0%</div></div>
            <div className="rounded-xl border border-white/10 bg-black/20 p-3"><div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">Configured house edge</div><div className="mt-1 text-xl font-black text-emerald-300">0%</div></div>
            <div className="rounded-xl border border-white/10 bg-black/20 p-3"><div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">Competition allocation</div><div className="mt-1 text-xl font-black text-cyan-200">1,000,000 PLAY</div><div className="text-[9px] text-slate-400">Manual distribution every 14 days</div></div>
          </div>
        </div>

        <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[1.15fr_.85fr]">
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-black uppercase tracking-widest text-white">Place a $PLAY wager</h2>
              <span className="rounded-full border border-cyan-400/20 px-2.5 py-1 text-[9px] font-bold text-cyan-200">{walletConnected ? shortAddress(walletDisplayAddress || walletAddress) : 'WALLET DISCONNECTED'}</span>
            </div>
            {!walletConnected && <button type="button" onClick={openConnect} className="w-full rounded-xl border border-cyan-300/30 bg-cyan-300/10 px-4 py-3 text-sm font-extrabold text-cyan-100 hover:bg-cyan-300/15">Connect wallet to continue</button>}
            <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <div className="flex items-center justify-between text-xs"><label htmlFor="play-v3-stake" className="font-bold text-slate-300">Wager amount</label><span className="font-mono text-cyan-200">Balance: {formatPlay(tokenBalance)} PLAY</span></div>
              <div className="mt-2 flex items-center gap-2 rounded-xl border border-slate-700 bg-[#050a12] px-3 py-3">
                <input id="play-v3-stake" value={stake} onChange={(event) => setStake(event.target.value)} inputMode="decimal" type="number" min="1" max="100" step="0.01" disabled={busy || Boolean(pending)} className="min-w-0 flex-1 bg-transparent text-2xl font-black text-white outline-none" />
                <span className="font-black text-cyan-300">PLAY</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">{['1','2','5','10','25','50','100'].map((value) => <button key={value} type="button" disabled={busy || Boolean(pending)} onClick={() => setStake(value)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-[10px] font-bold text-slate-300 hover:border-cyan-300 hover:text-cyan-100">{value}</button>)}</div>
              <div className="mt-4 flex items-center justify-between text-xs"><label htmlFor="play-v3-multiplier" className="font-bold text-slate-300">Win multiplier</label><span className="font-mono text-cyan-200">{multiplier.toFixed(2)}x</span></div>
              <select id="play-v3-multiplier" value={multiplier} onChange={(event) => setMultiplier(Number(event.target.value))} disabled={busy || Boolean(pending)} className="mt-2 w-full rounded-xl border border-slate-700 bg-[#050a12] px-3 py-3 text-sm font-bold text-white outline-none focus:border-cyan-300">{MULTIPLIER_OPTIONS.map((value) => <option key={value} value={value}>{value.toFixed(2)}x · {(100 / (value * 100) * 100).toFixed(2)}% win chance</option>)}</select>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-white/5 p-3"><div className="text-slate-400">Win chance</div><div className="mt-1 font-mono font-black text-white">{(100 / multiplier).toFixed(2)}%</div></div>
                <div className="rounded-xl bg-white/5 p-3"><div className="text-slate-400">Gross win payout</div><div className="mt-1 font-mono font-black text-emerald-200">{formatPlay(maxPayout)} PLAY</div></div>
              </div>
              <p className="mt-3 text-[10px] leading-5 text-slate-400">The displayed odds are fixed by the contract: one winning result in each multiplier-sized integer range. Payout is gross, with no game fee or referral deduction.</p>
              {configured && BigInt(allowance || '0') < selectedAmount && (
                <button type="button" onClick={approveGame} disabled={busy || !walletConnected} className="mt-4 w-full rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-xs font-black text-amber-100 hover:bg-amber-300/15 disabled:opacity-50">APPROVE 100 PLAY FOR THIS GAME</button>
              )}
              <button type="button" onClick={play} disabled={!canBet} className="mt-3 w-full rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 px-4 py-4 text-xs font-black tracking-[.18em] text-[#03101a] shadow-lg shadow-cyan-900/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40">{busy ? 'PROCESSING…' : pending ? 'ROUND PENDING' : 'WAGER PLAY'}</button>
            </div>
            {pending && <div className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-xs text-amber-100"><strong>Wager pending:</strong> {pending.id}<p className="mt-1 text-amber-100/70">The house reveal service must settle the result. Refreshing this page will keep the round reference.</p></div>}
            {message && <div role="status" aria-live="polite" className={`rounded-xl border p-3 text-xs leading-5 ${toneClass}`}>{message}</div>}
          </section>

          <section className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <div className="flex items-center justify-between"><h2 className="text-sm font-black text-white">On-chain status</h2><button type="button" onClick={() => refresh().catch(() => {})} className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[10px] font-bold text-cyan-200 hover:border-cyan-300">Refresh</button></div>
              <dl className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between gap-3"><dt className="text-slate-400">PLAY token</dt><dd className="max-w-[65%] truncate font-mono text-slate-200" title={tokenAddress}>{shortAddress(tokenAddress)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Game contract</dt><dd className="max-w-[65%] truncate font-mono text-slate-200" title={gameAddress}>{gameAddress ? shortAddress(gameAddress) : 'Not deployed / configured'}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">House seed queue</dt><dd className="font-mono font-bold text-slate-200">{queue?.queued ?? '—'}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Current / mature block</dt><dd className="font-mono text-slate-200">{queue ? `${queue.currentBlock} / ${queue.nextMatureAtBlock}` : '—'}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Bankroll</dt><dd className="font-mono text-slate-200">{accounting ? formatPlay(accounting.bank) : '—'} PLAY</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Reserved payouts</dt><dd className="font-mono text-slate-200">{accounting ? formatPlay(accounting.reserved) : '—'} PLAY</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Your 14-day volume</dt><dd className="font-mono font-bold text-cyan-200">{formatPlay(myVolume)} PLAY</dd></div>
              </dl>
            </div>

            <div className="rounded-2xl border border-cyan-400/15 bg-[#061521] p-4">
              <div className="flex items-center justify-between gap-3"><div><div className="text-[9px] font-black tracking-[.2em] text-cyan-300">COMPETITION / PERIOD {period}</div><h2 className="mt-1 text-sm font-black text-white">Highest wagering volume</h2></div><span className="text-[10px] font-bold text-cyan-200">14 DAYS</span></div>
              <div className="mt-3 space-y-2">
                {leaderboard.length ? leaderboard.slice(0, 10).map((row, index) => <div key={row.player} className="flex items-center justify-between gap-3 rounded-lg bg-black/20 px-3 py-2 text-xs"><div className="flex min-w-0 items-center gap-2"><span className="w-5 text-slate-500">#{index + 1}</span><span className="truncate font-mono text-slate-200">{shortAddress(row.player)}</span></div><strong className="shrink-0 font-mono text-cyan-200">{formatPlay(row.volume)} PLAY</strong></div>) : <p className="py-3 text-center text-xs text-slate-500">No settled PLAY volume recorded in this period yet.</p>}
              </div>
              <p className="mt-3 text-[10px] leading-5 text-slate-400">Only completed wagers count. The 1,000,000 PLAY reward allocation is distributed manually after the period closes; the contract records volume and does not auto-pay prizes.</p>
            </div>

            {isOwner && configured && <div className="rounded-2xl border border-rose-400/25 bg-rose-400/5 p-4">
              <div className="text-[9px] font-black tracking-[.2em] text-rose-300">OWNER EMERGENCY CONTROL</div>
              <h2 className="mt-1 text-sm font-black text-white">Pause & recover available funds</h2>
              <p className="mt-2 text-[10px] leading-5 text-slate-400">Pauses new wagers, recovers available PLAY and any native ASE in this game contract, and preserves pending player payout reserves.</p>
              <button type="button" onClick={emergencyRecover} disabled={busy} className="mt-3 w-full rounded-xl border border-rose-400/40 bg-rose-400/10 px-4 py-3 text-xs font-black text-rose-100 hover:bg-rose-400/20 disabled:opacity-50">EMERGENCY PAUSE & RECOVER</button>
            </div>}
          </section>
        </div>

        <div className="border-t border-white/10 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-3xl">
              <div className="text-[9px] font-black tracking-[.2em] text-amber-200">RANDOMNESS DISCLOSURE</div>
              <p className="mt-1 text-[10px] leading-5 text-slate-400">This draft uses a matured SHA-256 commit–reveal queue, not a cryptographic VRF. It must remain testnet-only until a compatible verifiable-randomness provider, proof verifier, automated house reveal service and independent security review are in place.</p>
            </div>
            {gameAddress && <a href={`https://explorer.asentum.com/address/${gameAddress}`} target="_blank" rel="noreferrer" className="text-[10px] font-bold text-cyan-200 underline">Open game contract ↗</a>}
          </div>
          {!configured && <div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/5 p-3 text-xs text-amber-100">The game contract has not been deployed or configured for this preview. Set <code>VITE_PLAY_FLIP_V3_CONTRACT_ADDRESS</code> after testnet deployment. The existing ASE Flip contract remains unchanged.</div>}
          {lastRound && <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-slate-300">Last result: <strong>{String(lastRound.status).toUpperCase()}</strong> · roll {lastRound.roll || '—'} · payout {formatPlay(lastRound.payout)} PLAY</div>}
        </div>
      </div>
    </div>
  );
}
