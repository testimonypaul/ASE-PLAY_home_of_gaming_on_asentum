import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAsentum } from '@asentum/connect';

const PLAY_TOKEN_ADDRESS = 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
const UNIT = 10n ** 18n;
const MIN_BALANCE = 5000n * UNIT;
const STAKES = [500n, 1000n, 2000n, 5000n, 10000n].map((n) => n * UNIT);
const MULTIPLIERS = ['150', '200', '250', '300', '450', '500'];
const EXPLORER = 'https://explorer.asentum.com/address/';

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

function ActionButton({ children, disabled, onClick, subtle = false }) {
  const base = 'rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest transition disabled:cursor-not-allowed disabled:opacity-40 ';
  const style = subtle
    ? 'border border-slate-700 bg-slate-900/70 text-slate-200 hover:border-cyan-400/50'
    : 'border border-cyan-300/30 bg-gradient-to-r from-cyan-500/20 to-blue-500/20 text-cyan-100 hover:border-cyan-300/60';
  return <button type="button" disabled={disabled} onClick={onClick} className={base + style}>{children}</button>;
}

function Stat({ label, value, detail }) {
  return (
    <div className="rounded-xl border border-cyan-400/15 bg-[#07111c]/80 p-3">
      <div className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">{label}</div>
      <div className="mt-1 break-all font-mono text-sm font-black text-white">{value}</div>
      {detail ? <div className="mt-1 text-[9px] text-slate-500">{detail}</div> : null}
    </div>
  );
}

export default function AseFlipPlay({
  contractAddress = '',
  connected = false,
  walletAddress = '',
  walletDisplayAddress = '',
  openConnect,
  vaultActive = false,
  vaultCall,
  waitForReceipt,
}) {
  const client = useAsentum();
  const clientRef = useRef(client);
  clientRef.current = client;
  const [stake, setStake] = useState(STAKES[0].toString());
  const [multiplier, setMultiplier] = useState('200');
  const [walletBalance, setWalletBalance] = useState('0');
  const [allowance, setAllowance] = useState('0');
  const [policy, setPolicy] = useState(null);
  const [accounting, setAccounting] = useState(null);
  const [owner, setOwner] = useState('');
  const [resolver, setResolver] = useState('');
  const [paused, setPaused] = useState(false);
  const [currentBlock, setCurrentBlock] = useState(null);
  const [pending, setPending] = useState(() => loadSavedRound(walletAddress));
  const [result, setResult] = useState(null);
  const [fundAmount, setFundAmount] = useState('2000000');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('CONNECT A WALLET TO CHECK YOUR PLAY BALANCE');
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState(0);

  const stakeValue = useMemo(() => BigInt(stake || '0'), [stake]);
  const multiplierValue = useMemo(() => BigInt(multiplier), [multiplier]);
  const grossPayout = useMemo(() => stakeValue * multiplierValue / 100n, [stakeValue, multiplierValue]);
  const winChance = 10000 / Number(multiplier);
  const walletKey = String(walletAddress || '').toLowerCase();
  const isResolver = Boolean(walletKey && resolver && walletKey === String(resolver).toLowerCase());
  const isOwner = Boolean(walletKey && owner && walletKey === String(owner).toLowerCase());
  const tokenMatches = !policy || String(policy.tokenAddress || PLAY_TOKEN_ADDRESS).toLowerCase() === PLAY_TOKEN_ADDRESS.toLowerCase();
  const configReady = Boolean(contractAddress && policy && accounting && accounting.initialized === true && tokenMatches);
  const walletHasMinimum = BigInt(walletBalance || '0') >= MIN_BALANCE;
  const bankrollReady = Boolean(accounting && BigInt(accounting.trackedBalanceBaseUnits || '0') + stakeValue >= BigInt(accounting.reservedPayoutBaseUnits || '0') + grossPayout);
  const refundReady = Boolean(pending && currentBlock !== null && Number(pending.refundAfterBlock || 0) > 0 && currentBlock >= Number(pending.refundAfterBlock));
  const untracked = BigInt(accounting && accounting.untrackedDonationsBaseUnits || '0');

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
      setError('Add VITE_ASEFLIP_PLAY_CONTRACT_ADDRESS to Cloudflare Pages Preview variables, then redeploy this preview.');
      return;
    }
    const reads = await Promise.allSettled([
      readView('getPolicy'), readView('getAccounting'), readView('getOwner'),
      readView('getResolver'), readView('getPaused'), readView('getBlock'),
      readView('getTokenAddress'),
    ]);
    const value = (index) => reads[index].status === 'fulfilled' ? reads[index].value : null;
    setPolicy(value(0));
    setAccounting(value(1));
    setOwner(String(value(2) || '').toLowerCase());
    setResolver(String(value(3) || '').toLowerCase());
    setPaused(value(4) === true);
    const height = Number(value(5) && value(5).blockNumber);
    setCurrentBlock(Number.isFinite(height) ? height : null);
    const deployedToken = String(value(6) || '').toLowerCase();
    if (deployedToken && deployedToken !== PLAY_TOKEN_ADDRESS.toLowerCase()) {
      setError('This contract reports a different token address. Do not approve or fund it.');
    } else if (reads[1].status === 'rejected') {
      setError(String(reads[1].reason && reads[1].reason.message || 'Could not read contract accounting. Confirm that init succeeded.'));
    } else {
      setError('');
    }
    if (connected && walletAddress) {
      const tokenReads = await Promise.allSettled([
        readToken('balanceOf', [walletAddress]),
        readToken('allowance', [walletAddress, contractAddress]),
      ]);
      if (tokenReads[0].status === 'fulfilled') setWalletBalance(String(tokenReads[0].value || '0'));
      if (tokenReads[1].status === 'fulfilled') setAllowance(String(tokenReads[1].value || '0'));
    } else {
      setWalletBalance('0');
      setAllowance('0');
    }
    setLastRefresh(Date.now());
  }, [contractAddress, connected, walletAddress, readView, readToken]);

  useEffect(() => {
    refresh().catch((cause) => setError(String(cause && cause.message || cause)));
    const timer = window.setInterval(() => refresh().catch(() => {}), 12000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function approveIfNeeded(amount) {
    const current = BigInt(await readToken('allowance', [walletAddress, contractAddress]) || '0');
    setAllowance(String(current));
    if (current >= amount) return;
    await sendAndConfirm(PLAY_TOKEN_ADDRESS, 'approve', [contractAddress, amount.toString()], 'APPROVE PLAY');
    const next = BigInt(await readToken('allowance', [walletAddress, contractAddress]) || '0');
    setAllowance(String(next));
    if (next < amount) throw new Error('PLAY approval is not visible yet. Refresh and try again.');
  }

  async function finishIfSettled(round, play) {
    if (!play || play.status !== 'settled') return false;
    const won = play.won === true;
    setResult({
      won,
      payout: String(play.payoutBaseUnits || '0'),
      resultHash: String(play.resultHash || ''),
      playId: round.playId,
    });
    setPending(null);
    saveRound(walletAddress, null);
    setStatus(won ? 'YOU WON — ' + formatPlay(play.payoutBaseUnits, 2) + ' PLAY PAID' : 'ROUND LOST — ZERO PLAY FEE CHARGED');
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
        let commit = await readView('getCommit', [round.playId]);
        if (commit && commit.status !== 'available') throw new Error('This round seed commitment is not available. Check the pending round before starting another.');
        await approveIfNeeded(BigInt(round.stakeBaseUnits));
        if (!commit) {
          if (!round.seedHash) {
            round.seedHash = await sha256Hex('ASEFLIP-PLAY-SEED-V1|' + round.houseSeed);
            setPending({ ...round });
            saveRound(walletAddress, round);
          }
          await sendAndConfirm(contractAddress, 'commitSeed', [walletAddress, round.playId, round.seedHash], 'COMMIT ROUND SEED');
          commit = await readView('getCommit', [round.playId]);
        }
        if (!commit || commit.status !== 'available') throw new Error('The seed commitment is not available yet. Press Continue to recheck it.');
        await sendAndConfirm(contractAddress, 'playPlay', [round.playId, round.playerSeed, round.stakeBaseUnits, round.multiplierHundredths], 'PLACE PLAY WAGER');
        play = await readView('getPlay', [round.playId]);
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
      setStatus('PLAY WAGER CONFIRMED — WAITING FOR BLOCK ' + settleAt);
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        const block = await readView('getBlock');
        const height = Number(block && block.blockNumber);
        if (Number.isFinite(height)) {
          setCurrentBlock(height);
          if (height >= settleAt) break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
      }
      const afterWait = await readView('getBlock');
      if (Number(afterWait && afterWait.blockNumber) < settleAt) throw new Error('The settlement block has not arrived yet. Press Continue to resume.');
      setStatus('REVEALING THE COMMITTED SEED — CONFIRM SETTLEMENT');
      try {
        await sendAndConfirm(contractAddress, 'settlePlay', [round.playId, round.houseSeed], 'SETTLE PLAY ROUND');
      } catch (settlementError) {
        const afterError = await readView('getPlay', [round.playId]).catch(() => null);
        if (!afterError || afterError.status !== 'settled') throw settlementError;
      }
      const settled = await readView('getPlay', [round.playId]);
      if (!await finishIfSettled(round, settled)) throw new Error('Settlement is not visible yet. Your round remains saved; press Continue again.');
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
    if (!isResolver) throw new Error('For this preview test, connect the resolver wallet that initialized the PLAY contract.');
    if (paused) throw new Error('PLAY wagering is paused in this contract.');
    if (!walletHasMinimum) throw new Error('You need at least 5,000 PLAY in your wallet before wagering.');
    if (!bankrollReady) throw new Error('The PLAY bankroll cannot reserve this full gross payout. Fund the contract first.');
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
    try { await runOrResumeRound(pending); }
    catch (cause) {
      setError(String(cause && cause.message || cause));
      setStatus('ROUND PAUSED — SAVED ROUND NOT CLEARED');
    }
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
      setStatus('FULL REFUND — ' + formatPlay(play.payoutBaseUnits, 2) + ' PLAY RETURNED');
      await refresh();
    } catch (cause) {
      setError(String(cause && cause.message || cause));
    } finally {
      setBusy(false);
    }
  }

  async function fundBankroll() {
    if (!connected) {
      if (openConnect) openConnect();
      return;
    }
    if (!isOwner) {
      setError('Only the contract owner can fund this PLAY bankroll.');
      return;
    }
    try {
      const amount = amountToBaseUnits(fundAmount);
      if (amount <= 0n) throw new Error('Enter a positive PLAY funding amount.');
      setBusy(true);
      setError('');
      const current = BigInt(await readToken('allowance', [walletAddress, contractAddress]) || '0');
      if (current < amount) await sendAndConfirm(PLAY_TOKEN_ADDRESS, 'approve', [contractAddress, amount.toString()], 'APPROVE BANKROLL PLAY');
      const approved = BigInt(await readToken('allowance', [walletAddress, contractAddress]) || '0');
      if (approved < amount) throw new Error('Bankroll approval is not visible yet. Refresh and retry.');
      await sendAndConfirm(contractAddress, 'fundBankroll', [amount.toString()], 'FUND PLAY BANKROLL');
      setStatus(formatPlay(amount, 2) + ' PLAY ADDED TO THE BANKROLL');
      await refresh();
    } catch (cause) {
      setError(String(cause && cause.message || cause));
    } finally {
      setBusy(false);
    }
  }

  async function syncDonations() {
    try {
      setBusy(true);
      setError('');
      await sendAndConfirm(contractAddress, 'syncDonations', [], 'SYNC PLAY DONATIONS');
      setStatus('UNTRACKED PLAY DEPOSITS ADDED TO THE BANKROLL');
      await refresh();
    } catch (cause) {
      setError(String(cause && cause.message || cause));
    } finally {
      setBusy(false);
    }
  }

  const stakeLabels = ['500', '1K', '2K', '5K', '10K'];
  const multiplierLabels = ['1.5x', '2x', '2.5x', '3x', '4.5x', '5x'];
  const tracked = accounting ? accounting.trackedBalanceBaseUnits : '0';
  const reserved = accounting ? accounting.reservedPayoutBaseUnits : '0';

  return (
    <section className="relative z-10 mx-auto w-[calc(100%-2rem)] max-w-6xl flex-1 py-5 sm:py-7">
      <div className="overflow-hidden rounded-3xl border border-cyan-400/20 bg-[radial-gradient(ellipse_at_top,rgba(8,145,178,0.16),transparent_55%),linear-gradient(145deg,#07111d,#080b16_60%,#091322)] shadow-[0_22px_90px_rgba(0,0,0,0.35)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-400/10 px-5 py-5 sm:px-7">
          <div>
            <div className="text-[9px] font-black uppercase tracking-[0.25em] text-cyan-300/80">ASE-PLAY / TOKEN WAGER MODE</div>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">$PLAY <span className="text-cyan-300">FLIP</span></h1>
            <p className="mt-1 max-w-2xl text-[11px] leading-5 text-slate-400">A separate PLAY bankroll. Your existing ASE Flip contract and balance remain untouched.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-cyan-300/25 bg-cyan-300/10 px-3 py-1.5 text-[9px] font-black tracking-widest text-cyan-200">ZERO PLAY FEE</span>
            {contractAddress ? <a href={EXPLORER + contractAddress} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-700 px-3 py-2 text-[9px] font-bold text-slate-300 hover:border-cyan-400">CONTRACT ↗</a> : null}
          </div>
        </div>

        <div className="grid gap-3 border-b border-cyan-400/10 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4 sm:px-7">
          <Stat label="Your PLAY balance" value={formatPlay(walletBalance, 2) + ' PLAY'} detail={connected ? String(walletDisplayAddress || walletAddress) : 'Connect wallet to read'} />
          <Stat label="Minimum wallet hold" value="5,000 PLAY" detail="Checked before each wager" />
          <Stat label="Tracked bankroll" value={formatPlay(tracked, 2) + ' PLAY'} detail={'Reserved: ' + formatPlay(reserved, 2) + ' PLAY'} />
          <Stat label="Free bankroll" value={formatPlay(accounting && accounting.availableSurplusBaseUnits, 2) + ' PLAY'} detail={accounting && accounting.invariantOk === true ? 'Accounting invariant OK' : 'Waiting for contract read'} />
        </div>

        {!contractAddress ? (
          <div className="m-5 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-xs text-amber-100 sm:m-7">
            <strong className="block uppercase tracking-widest">Preview contract variable missing</strong>
            <p className="mt-2 leading-5">Add <code className="rounded bg-black/30 px-1.5 py-0.5">VITE_ASEFLIP_PLAY_CONTRACT_ADDRESS</code> to Cloudflare Pages → Settings → Environment variables → Preview, then redeploy this preview branch.</p>
          </div>
        ) : null}

        {contractAddress && accounting && accounting.initialized !== true ? (
          <div className="m-5 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-xs text-amber-100 sm:m-7">Contract address is configured, but initialized accounting could not be confirmed. Check init before approving or funding PLAY.</div>
        ) : null}

        {error ? <div role="alert" className="mx-5 mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-[11px] leading-5 text-rose-200 sm:mx-7">{error}</div> : null}

        <div aria-live="polite" className="mx-5 mt-3 rounded-xl border border-cyan-400/15 bg-cyan-400/[0.04] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-cyan-100 sm:mx-7">{status}</div>

        <div className="grid gap-5 p-5 md:grid-cols-[1.05fr_0.95fr] sm:p-7">
          <div className="space-y-5">
            <div className="rounded-2xl border border-cyan-400/15 bg-[#050c15]/80 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div><div className="text-[9px] font-black uppercase tracking-[0.2em] text-cyan-300">01 / Place a flip</div><h2 className="mt-1 text-sm font-black text-white">Choose your PLAY wager</h2></div>
                <span className={'rounded-lg px-2 py-1 text-[9px] font-black ' + (paused ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-400/10 text-emerald-300')}>{paused ? 'PAUSED' : 'ACTIVE'}</span>
              </div>
              <div className="mt-5 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400"><span>Wager amount</span><span>PLAY</span></div>
                <div className="grid grid-cols-5 gap-1.5">
                  {STAKES.map((item, index) => (
                    <button key={String(item)} type="button" disabled={busy} onClick={() => setStake(String(item))} className={'rounded-lg border px-1 py-2.5 text-[10px] font-black transition disabled:opacity-40 ' + (stake === String(item) ? 'border-cyan-300/70 bg-cyan-400/15 text-cyan-100' : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-cyan-400/40')}>{stakeLabels[index]}</button>
                  ))}
                </div>
              </div>
              <div className="mt-5 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400"><span>Target multiplier</span><span className="font-mono text-cyan-200">{Number(multiplier) / 100}x</span></div>
                <div className="grid grid-cols-3 gap-2">
                  {MULTIPLIERS.map((item, index) => (
                    <button key={item} type="button" disabled={busy} onClick={() => setMultiplier(item)} className={'rounded-lg border px-2 py-2.5 text-[11px] font-black transition disabled:opacity-40 ' + (multiplier === item ? 'border-cyan-300/70 bg-cyan-400/15 text-cyan-100' : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-cyan-400/40')}>{multiplierLabels[index]}</button>
                  ))}
                </div>
              </div>
              <div className="mt-5 space-y-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-[10px]">
                <div className="flex items-center justify-between text-slate-400"><span>Win probability</span><strong className="font-mono text-white">{winChance.toFixed(2)}%</strong></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500" style={{ width: Math.min(100, winChance) + '%' }} /></div>
                <div className="flex items-center justify-between text-slate-400"><span>Gross payout if won</span><strong className="font-mono text-cyan-200">{formatPlay(grossPayout, 2)} PLAY</strong></div>
                <div className="flex items-center justify-between text-slate-400"><span>House edge / fee</span><strong className="font-mono text-emerald-300">0% / 0%</strong></div>
                <p className="pt-1 leading-4 text-slate-500">Gross payout includes your original wager. Losing rounds pay no PLAY fee.</p>
              </div>

              {!connected ? (
                <ActionButton disabled={busy} onClick={() => openConnect && openConnect()}>Connect wallet to test</ActionButton>
              ) : (
                <ActionButton disabled={busy || !configReady || !isResolver || paused || !walletHasMinimum || !bankrollReady || Boolean(pending)} onClick={() => startRound().catch((cause) => setError(String(cause && cause.message || cause)))}>
                  {busy ? 'Processing round…' : pending ? 'Finish pending round below' : !configReady ? 'Contract not ready' : !isResolver ? 'Connect resolver wallet' : !walletHasMinimum ? 'Need 5,000 PLAY' : !bankrollReady ? 'Bankroll too low' : 'Flip with PLAY'}
                </ActionButton>
              )}
              <div className="mt-3 text-center text-[9px] leading-4 text-slate-500">Preview testing is currently restricted to the resolver wallet configured at initialization.</div>
            </div>

            {pending ? (
              <div className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] p-4">
                <div className="text-[9px] font-black uppercase tracking-[0.2em] text-amber-300">Pending round recovery</div>
                <p className="mt-2 text-[11px] leading-5 text-slate-300">Round <span className="font-mono text-white">{String(pending.playId || '').slice(0, 12)}…</span> · {formatPlay(pending.stakeBaseUnits, 0)} PLAY · {Number(pending.multiplierHundredths) / 100}x</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <ActionButton disabled={busy || !connected} onClick={resumeRound}>{busy ? 'Checking…' : 'Continue round'}</ActionButton>
                  {refundReady ? <ActionButton subtle disabled={busy || !connected} onClick={refundRound}>Refund PLAY</ActionButton> : <span className="self-center text-[9px] text-slate-500">{pending.refundAfterBlock ? 'Refund after block ' + pending.refundAfterBlock : 'Checking refund block…'}</span>}
                </div>
              </div>
            ) : null}

            {result ? (
              <div className={'rounded-2xl border p-4 ' + (result.won ? 'border-emerald-400/30 bg-emerald-400/[0.07]' : 'border-rose-400/25 bg-rose-400/[0.05]')}>
                <div className={'text-[9px] font-black uppercase tracking-[0.2em] ' + (result.won ? 'text-emerald-300' : 'text-rose-300')}>{result.won ? 'Flip won' : 'Flip lost'}</div>
                <div className="mt-1 text-2xl font-black text-white">{formatPlay(result.payout, 2)} <span className="text-sm text-cyan-200">PLAY paid</span></div>
                <p className="mt-2 break-all text-[9px] text-slate-500">Result hash: {result.resultHash}</p>
              </div>
            ) : null}
          </div>

          <div className="space-y-5">
            <div className="rounded-2xl border border-blue-400/15 bg-[#050c15]/80 p-4 sm:p-5">
              <div className="text-[9px] font-black uppercase tracking-[0.2em] text-blue-300">02 / House bankroll</div>
              <h2 className="mt-1 text-sm font-black text-white">PLAY liquidity controls</h2>
              {isOwner ? (
                <>
                  <label className="mt-4 block text-[10px] font-bold text-slate-400">Amount to add</label>
                  <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <input value={fundAmount} onChange={(event) => setFundAmount(event.target.value)} inputMode="decimal" disabled={busy} className="min-w-0 flex-1 bg-transparent font-mono text-sm font-bold text-white outline-none" aria-label="PLAY bankroll funding amount" />
                    <span className="text-xs font-black text-cyan-200">PLAY</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionButton disabled={busy || !configReady} onClick={fundBankroll}>{busy ? 'Processing…' : 'Approve & fund bankroll'}</ActionButton>
                    {untracked > 0n ? <ActionButton subtle disabled={busy} onClick={syncDonations}>Sync {formatPlay(untracked, 2)} PLAY donation</ActionButton> : null}
                  </div>
                  <p className="mt-3 text-[9px] leading-4 text-slate-500">Funding requests token approval first, then deposits PLAY into the contract. Only free bankroll above reserved payouts is available to withdraw.</p>
                </>
              ) : (
                <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[10px] leading-5 text-slate-400">Connect the contract owner wallet to fund the bankroll. The contract cannot use your PLAY balance without explicit approval.</p>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Stat label="Pending rounds" value={accounting ? accounting.pendingPlays : '—'} />
                <Stat label="Total plays" value={accounting ? accounting.totalPlays : '—'} />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-400">03 / Contract checks</div>
              <div className="mt-3 space-y-2 text-[10px]">
                <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Contract initialized</span><strong className={accounting && accounting.initialized === true ? 'text-emerald-300' : 'text-amber-300'}>{accounting && accounting.initialized === true ? 'YES' : 'NOT CONFIRMED'}</strong></div>
                <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Wallet is resolver</span><strong className={isResolver ? 'text-emerald-300' : 'text-slate-400'}>{isResolver ? 'YES' : 'NO'}</strong></div>
                <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Wallet is owner</span><strong className={isOwner ? 'text-emerald-300' : 'text-slate-400'}>{isOwner ? 'YES' : 'NO'}</strong></div>
                <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Token allowance</span><strong className="font-mono text-slate-200">{formatPlay(allowance, 2)} PLAY</strong></div>
                <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Current testnet block</span><strong className="font-mono text-slate-200">{currentBlock === null ? '—' : currentBlock}</strong></div>
                <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Accounting invariant</span><strong className={accounting && accounting.invariantOk === true ? 'text-emerald-300' : 'text-amber-300'}>{accounting && accounting.invariantOk === true ? 'OK' : 'NOT CONFIRMED'}</strong></div>
                <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Last refreshed</span><strong className="text-slate-300">{lastRefresh ? new Date(lastRefresh).toLocaleTimeString() : '—'}</strong></div>
              </div>
              <button type="button" disabled={busy} onClick={() => refresh().catch((cause) => setError(String(cause && cause.message || cause)))} className="mt-4 w-full rounded-lg border border-slate-800 px-3 py-2 text-[9px] font-black uppercase tracking-widest text-slate-300 hover:border-cyan-400/40 disabled:opacity-40">Refresh contract state</button>
            </div>
          </div>
        </div>

        <div className="border-t border-amber-400/10 bg-amber-400/[0.035] px-5 py-4 sm:px-7">
          <div className="text-[9px] font-black uppercase tracking-[0.2em] text-amber-300">Testnet randomness notice</div>
          <p className="mt-1 max-w-5xl text-[10px] leading-5 text-slate-400">This preview uses operator-assisted SHA-256 commit–reveal, not a trustless VRF. The resolver can withhold a reveal; the player can recover the original stake after the refund delay, but a withheld winning payout is not guaranteed. The round secret is stored in this browser local storage for recovery. Use testnet PLAY only while this design is independently reviewed.</p>
        </div>
      </div>
    </section>
  );
}
