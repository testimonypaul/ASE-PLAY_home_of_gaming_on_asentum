import React, { useCallback, useEffect, useMemo, useState } from 'react';
import './PlayPresale.css';

function PlayTokenGlyph({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M32 3.8 55.5 17.4v29.2L32 60.2 8.5 46.6V17.4L32 3.8Z" stroke="currentColor" strokeWidth="2.2" />
      <path d="m25 17 22 15-22 15V17Z" fill="currentColor" />
      <path d="M15 23v18M20 20v24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity=".62" />
      <path d="M32 9.5 50 20v24L32 54.5 14 44V20L32 9.5Z" stroke="currentColor" strokeWidth="1" opacity=".34" />
    </svg>
  );
}

function PlayTokenWordmark({ className = '' }) {
  return (
    <span className={'play-token-wordmark ' + className} aria-label="$PLAY">
      <span className="play-token-wordmark-letter">P</span>
      <PlayTokenGlyph className="play-token-wordmark-glyph" />
      <span className="play-token-wordmark-letter">LAY</span>
    </span>
  );
}

const PRESALE_START = String(import.meta.env.VITE_PLAY_PRESALE_STARTS_AT || '').trim();
const PRESALE_END = String(import.meta.env.VITE_PLAY_PRESALE_ENDS_AT || '').trim();
const TOKEN_ADDRESS = String(import.meta.env.VITE_PLAY_TOKEN_ADDRESS || '').trim();
const PRESALE_ADDRESS = String(import.meta.env.VITE_PLAY_PRESALE_CONTRACT_ADDRESS || '').trim();
const TOKEN_PRICE_ASE = String(import.meta.env.VITE_PLAY_TOKEN_PRICE_ASE || '').trim();
const EXPLORER_BASE = 'https://explorer.asentum.com';

function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function countdownTo(value, now) {
  const raw = String(value ?? '').trim();
  const target = raw ? (/^[0-9]{10,}$/.test(raw) ? Number(raw) : new Date(raw).getTime()) : NaN;
  if (!Number.isFinite(target)) return null;
  const remaining = Math.max(0, target - now);
  const totalSeconds = Math.floor(remaining / 1000);
  return {
    reached: target <= now,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

function TimeDigits({ countdown, compact = false }) {
  if (!countdown) return <div className={compact ? 'play-presale-countdown-tba compact' : 'play-presale-countdown-tba'}>DATE &amp; TIME TO BE ANNOUNCED</div>;
  if (countdown.reached) return <div className={compact ? 'play-presale-countdown-tba compact' : 'play-presale-countdown-tba'}>SCHEDULED START REACHED · AWAITING ACTIVATION</div>;
  const values = [
    ['DAYS', countdown.days],
    ['HRS', countdown.hours],
    ['MIN', countdown.minutes],
    ['SEC', countdown.seconds],
  ];
  return <div className={compact ? 'play-presale-clock compact' : 'play-presale-clock'}>{values.map(([label, value]) => (
    <div key={label}><strong>{String(value).padStart(2, '0')}</strong><small>{label}</small></div>
  ))}</div>;
}

function WalletAddress({ address }) {
  if (!address) return null;
  const value = String(address);
  const short = value.length > 19 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value;
  return <span className="play-presale-wallet-address" title={value}>{short}</span>;
}

export function PlayPresalePromo({ onOpen = () => {} }) {
  const now = useClock();
  const countdown = useMemo(() => countdownTo(PRESALE_START, now), [now]);
  return (
    <section className="play-presale-promo" aria-label="$PLAY token presale announcement">
      <div className="play-presale-promo-mesh" aria-hidden="true" />
      <div className="play-presale-promo-copy">
        <div className="play-presale-kicker"><i /> ASE-PLAY TOKEN DEBUT</div>
        <h3 className="play-presale-promo-title">Meet <PlayTokenWordmark className="play-token-wordmark-promo" />.</h3>
        <p>A separate community utility token for ASE-PLAY's games, NFT experiences and programmes. $PLAY does not replace ASE, Asentum's native network asset.</p>
        <div className="play-presale-promo-meta"><span>ASENTUM</span><b /> <span>COMMUNITY UTILITY TOKEN</span></div>
      </div>
      <div className="play-presale-promo-side">
        <div className="play-presale-promo-count-label">PRESALE COUNTDOWN</div>
        <TimeDigits countdown={countdown} compact />
        <button type="button" onClick={onOpen}>EXPLORE $PLAY PRESALE <span aria-hidden="true">↗</span></button>
        <small>Sale details and purchase access will open after on-chain setup is verified.</small>
      </div>
      <div className="play-presale-promo-orb" aria-hidden="true"><PlayTokenGlyph className="play-presale-promo-glyph" /></div>
    </section>
  );
}

function parseAseWei(input) {
  const value = String(input ?? '').trim();
  if (!/^\d+(?:\.\d{1,18})?$/.test(value)) throw new Error('Enter a valid ASE amount with up to 18 decimal places.');
  const [whole, fraction = ''] = value.split('.');
  return (BigInt(whole) * (10n ** 18n) + BigInt((fraction + '0'.repeat(18)).slice(0, 18))).toString();
}

function formatUnits(rawValue, decimals = 18, maxFraction = 6) {
  try {
    const amount = BigInt(String(rawValue ?? '0'));
    const places = Math.max(0, Math.min(38, Number(decimals) || 0));
    const unit = 10n ** BigInt(places);
    const whole = amount / unit;
    if (places === 0) return whole.toLocaleString();
    const fraction = String(amount % unit).padStart(places, '0').slice(0, maxFraction).replace(/0+$/, '');
    return whole.toLocaleString() + (fraction ? '.' + fraction : '');
  } catch {
    return '—';
  }
}

function formatAseWei(rawValue) {
  return formatUnits(rawValue, 18, 6);
}

function formatAsePerPlay(numerator, denominator) {
  try {
    const n = BigInt(String(numerator));
    const d = BigInt(String(denominator));
    if (n <= 0n || d <= 0n) return 'TBA';
    const scale = 1_000_000_000_000n;
    const scaled = (n * scale) / d;
    const whole = scaled / scale;
    const fraction = String(scaled % scale).padStart(12, '0').replace(/0+$/, '');
    return whole.toLocaleString() + (fraction ? '.' + fraction : '') + ' ASE / PLAY';
  } catch {
    return 'TBA';
  }
}

function quotePlayUnits(aseWei, state) {
  if (!state) return 0n;
  const numerator = BigInt(String(state.priceAseNumerator || '0'));
  const denominator = BigInt(String(state.priceAseDenominator || '0'));
  const decimals = BigInt(String(state.tokenDecimals ?? '18'));
  if (numerator <= 0n || denominator <= 0n || decimals < 0n || decimals > 38n) return 0n;
  return (BigInt(aseWei) * denominator * (10n ** decimals)) / (numerator * (10n ** 18n));
}

function quoteFeeWei(baseAseWei, state) {
  const bps = BigInt(String(state?.purchaseFeeBps || '800'));
  return (BigInt(baseAseWei) * bps + 9_999n) / 10_000n;
}

function statusText(status) {
  return ({
    active: 'SALE LIVE',
    upcoming: 'COMING SOON',
    paused: 'PAUSED',
    ended: 'SALE ENDED',
    'sold-out': 'SOLD OUT',
    'read-error': 'NETWORK ERROR',
    'awaiting-inventory': 'AWAITING INVENTORY',
    uninitialized: 'NOT INITIALIZED',
  })[String(status || '')] || 'AWAITING SETUP';
}

export default function PlayPresale({
  connected = false,
  walletAddress = '',
  walletContractAddress = '',
  openConnect = () => {},
  onBack = () => {},
  contract = null,
  contractAddress = '',
  waitForReceipt = null,
  refreshWalletBalance = () => {},
}) {
  const now = useClock();
  const [saleState, setSaleState] = useState(null);
  const [readStatus, setReadStatus] = useState(contractAddress ? 'loading' : 'unconfigured');
  const [readError, setReadError] = useState('');
  const [aseAmount, setAseAmount] = useState('10');
  const [walletReadStatus, setWalletReadStatus] = useState('loading');
  const [walletReadAddress, setWalletReadAddress] = useState('');
  const [walletReadError, setWalletReadError] = useState('');
  const [walletSpent, setWalletSpent] = useState('0');
  const [walletPurchasedUnits, setWalletPurchasedUnits] = useState('0');
  const [walletLockedUnits, setWalletLockedUnits] = useState('0');
  const [walletVestingSchedule, setWalletVestingSchedule] = useState([]);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimMessage, setClaimMessage] = useState('');
  const [claimError, setClaimError] = useState('');
  const [claimTx, setClaimTx] = useState('');
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseMessage, setPurchaseMessage] = useState('');
  const [purchaseError, setPurchaseError] = useState('');
  const [purchaseTx, setPurchaseTx] = useState('');

  const loadSaleState = useCallback(async () => {
    if (!contractAddress || !contract?.view) {
      setReadStatus('unconfigured');
      setSaleState(null);
      setWalletReadStatus('idle');
      setWalletReadAddress('');
      return null;
    }
    setReadStatus((current) => current === 'ready' ? 'refreshing' : 'loading');
    try {
      const next = await contract.view('getState', []);
      if (!next || typeof next !== 'object' || Array.isArray(next)) {
        throw new Error('The presale contract returned an invalid state response.');
      }
      setSaleState(next);
      setReadStatus('ready');
      setReadError('');
      if (walletContractAddress) {
        setWalletReadStatus((current) => walletReadAddress === walletContractAddress && (current === 'ready' || current === 'refreshing') ? 'refreshing' : 'loading');
        setWalletReadError('');
        try {
          const [spent, purchased, locked, schedule] = await Promise.all([
            contract.view('purchasedAseWeiOf', [walletContractAddress]),
            contract.view('purchasedTokenUnitsOf', [walletContractAddress]),
            contract.view('lockedOutstandingTokenUnitsOf', [walletContractAddress]),
            contract.view('getVestingSchedule', [walletContractAddress]),
          ]);
          setWalletSpent(String(spent ?? '0'));
          setWalletPurchasedUnits(String(purchased ?? '0'));
          setWalletLockedUnits(String(locked ?? '0'));
          setWalletVestingSchedule(Array.isArray(schedule) ? schedule : []);
          setWalletReadAddress(walletContractAddress);
          setWalletReadStatus('ready');
        } catch (walletError) {
          setWalletReadStatus('error');
          setWalletReadAddress('');
          setWalletReadError(String(walletError?.message || walletError || 'Could not read this wallet’s presale history.'));
          setWalletSpent('0');
          setWalletPurchasedUnits('0');
          setWalletLockedUnits('0');
          setWalletVestingSchedule([]);
        }
      } else {
        setWalletReadStatus('idle');
        setWalletReadAddress('');
        setWalletReadError('');
        setWalletSpent('0');
        setWalletPurchasedUnits('0');
        setWalletLockedUnits('0');
        setWalletVestingSchedule([]);
      }
      return next;
    } catch (error) {
      setReadStatus('error');
      setReadError(String(error?.message || error || 'Could not read the presale contract.'));
      return null;
    }
  }, [contract, contractAddress, walletContractAddress, walletReadAddress]);

  useEffect(() => {
    loadSaleState();
    if (!contractAddress) return undefined;
    const timer = window.setInterval(loadSaleState, 15000);
    return () => window.clearInterval(timer);
  }, [loadSaleState, contractAddress]);

  const saleStart = saleState?.saleStartsAtMs || PRESALE_START;
  const saleEnd = saleState?.effectiveSaleCloseAtMs || saleState?.saleEndsAtMs || PRESALE_END;
  const countdown = useMemo(() => countdownTo(saleStart, now), [saleStart, now]);
  const endCountdown = useMemo(() => countdownTo(saleEnd, now), [saleEnd, now]);
  const tokenDecimals = Number(saleState?.tokenDecimals ?? 18);
  const estimatedTokenUnits = useMemo(() => {
    try {
      return quotePlayUnits(parseAseWei(aseAmount), saleState);
    } catch {
      return 0n;
    }
  }, [aseAmount, saleState]);
  const estimatedTokens = saleState ? formatUnits(estimatedTokenUnits, tokenDecimals, 6) : '—';
  const estimatedBaseWei = (() => { try { return BigInt(parseAseWei(aseAmount)); } catch { return 0n; } })();
  const estimatedFeeWei = saleState ? quoteFeeWei(estimatedBaseWei, saleState) : 0n;
  const estimatedGrossWei = estimatedBaseWei + estimatedFeeWei;
  const stateReady = (readStatus === 'ready' || readStatus === 'refreshing') && Boolean(saleState);
  const saleStatus = stateReady ? String(saleState.status || 'uninitialized') : 'uninitialized';
  const walletHistoryReady = walletReadAddress === walletContractAddress && (walletReadStatus === 'ready' || walletReadStatus === 'refreshing');
  const canBuy = stateReady && saleStatus === 'active' && connected && walletHistoryReady && !purchaseBusy;
  const saleInventoryLeft = stateReady
    ? (() => {
        const remaining = BigInt(String(saleState.saleAllocationTokenUnits || '0')) - BigInt(String(saleState.totalSoldTokenUnits || '0'));
        return formatUnits(remaining > 0n ? remaining : 0n, tokenDecimals, 6);
      })()
    : '—';
  const buyerClaimsReserved = stateReady
    ? (() => {
        const remaining = BigInt(String(saleState.totalLockedAllocatedTokenUnits || '0')) - BigInt(String(saleState.totalVestedClaimedTokenUnits || '0'));
        return formatUnits(remaining > 0n ? remaining : 0n, tokenDecimals, 6);
      })()
    : '—';
  const tokenContractAddress = TOKEN_ADDRESS || '';
  const priceLabel = stateReady
    ? formatAsePerPlay(saleState.priceAseNumerator, saleState.priceAseDenominator)
    : 'TBA';
  const minPurchaseLabel = stateReady ? formatAseWei(saleState.minPurchaseAseWei) : '—';
  const maxPurchaseLabel = stateReady ? formatAseWei(saleState.maxPurchaseAseWei) : '—';
  const walletRemainingWei = stateReady
    ? (() => { const remaining = BigInt(String(saleState.walletCapAseWei || '0')) - BigInt(String(walletSpent || '0')); return remaining > 0n ? remaining : 0n; })()
    : 0n;

  async function handleClaimVested() {
    setClaimError('');
    setClaimMessage('');
    setClaimTx('');
    if (!connected) {
      openConnect();
      return;
    }
    if (!stateReady || !contract?.call || !waitForReceipt) {
      setClaimError('The on-chain claim interface is not ready.');
      return;
    }
    if (BigInt(String(walletLockedUnits || '0')) <= 0n) {
      setClaimError('This wallet has no outstanding locked PLAY allocation.');
      return;
    }
    setClaimBusy(true);
    try {
      const txHash = await contract.call('claimVested', []);
      if (!txHash) throw new Error('The wallet did not return a transaction hash.');
      setClaimTx(String(txHash));
      setClaimMessage('Claim submitted. Waiting for Asentum confirmation…');
      const receipt = await waitForReceipt(String(txHash), 90000);
      if (!receipt?.success) throw new Error(receipt?.error || 'The weekly claim failed on-chain.');
      setClaimMessage('Claim confirmed. Any weekly tranches that have matured and were approved for gameplay eligibility have been delivered.');
      await loadSaleState();
      try { await refreshWalletBalance(); } catch { /* The claim receipt remains authoritative. */ }
    } catch (error) {
      setClaimError(String(error?.message || error || 'The weekly claim could not be completed.'));
      setClaimMessage('');
    } finally {
      setClaimBusy(false);
    }
  }

  async function handleBuy() {
    setPurchaseError('');
    setPurchaseMessage('');
    setPurchaseTx('');
    if (!connected) {
      openConnect();
      return;
    }
    if (!stateReady || saleStatus !== 'active') {
      setPurchaseError('The on-chain presale is not currently open.');
      return;
    }
    if (!walletHistoryReady) {
      setPurchaseError('Your wallet purchase history is not ready. Refresh the presale data before buying.');
      return;
    }
    if (!contract?.call || !waitForReceipt) {
      setPurchaseError('The purchase interface is not ready. Please refresh and try again.');
      return;
    }

    let amountWei;
    try { amountWei = BigInt(parseAseWei(aseAmount)); }
    catch (error) {
      setPurchaseError(error.message);
      return;
    }

    const minBuy = BigInt(String(saleState.minPurchaseAseWei || '0'));
    const maxBuy = BigInt(String(saleState.maxPurchaseAseWei || '0'));
    const walletCap = BigInt(String(saleState.walletCapAseWei || '0'));
    const hardCap = BigInt(String(saleState.hardCapAseWei || '0'));
    const raised = BigInt(String(saleState.totalRaisedAseWei || '0'));
    const spent = BigInt(String(walletSpent || '0'));
    const feeWei = quoteFeeWei(amountWei, saleState);
    const grossWei = amountWei + feeWei;
    const tokenUnits = quotePlayUnits(amountWei.toString(), saleState);
    const inventory = BigInt(String(saleState.saleAllocationTokenUnits || '0')) - BigInt(String(saleState.totalSoldTokenUnits || '0'));

    if (amountWei < minBuy) return setPurchaseError('Minimum base purchase: ' + formatAseWei(minBuy) + ' ASE.');
    if (amountWei > maxBuy) return setPurchaseError('Base purchase exceeds the per-transaction maximum.');
    if (spent + grossWei > walletCap) return setPurchaseError('This purchase plus fee exceeds your remaining wallet cap of ' + formatAseWei(walletRemainingWei) + ' ASE.');
    if (raised + amountWei > hardCap) return setPurchaseError('This purchase exceeds the remaining presale hard cap.');
    if (tokenUnits <= 0n || tokenUnits > inventory) return setPurchaseError('The presale contract does not have enough $PLAY inventory for this amount.');

    setPurchaseBusy(true);
    try {
      const txHash = await contract.call('buy', [amountWei.toString()], grossWei.toString());
      if (!txHash) throw new Error('The wallet did not return a transaction hash.');
      setPurchaseTx(String(txHash));
      setPurchaseMessage('Transaction submitted. Waiting for Asentum confirmation…');
      const receipt = await waitForReceipt(String(txHash), 90000);
      if (!receipt?.success) throw new Error(receipt?.error || 'The purchase transaction failed on-chain.');
      setPurchaseMessage('Purchase confirmed. 50% of your $PLAY allocation was delivered immediately; the remaining 50% is reserved for five weekly gameplay-approved claims.');
      await loadSaleState();
      try { await refreshWalletBalance(); } catch { /* The presale receipt remains authoritative. */ }
    } catch (error) {
      setPurchaseError(String(error?.message || error || 'The purchase could not be completed.'));
      setPurchaseMessage('');
    } finally {
      setPurchaseBusy(false);
    }
  }

  return (
    <div className="play-presale-page">
      <div className="play-presale-page-glow" aria-hidden="true" />
      <header className="play-presale-page-head">
        <div>
          <div className="play-presale-kicker"><i /> ASE-PLAY / TOKEN 001</div>
          <h1>The next chapter<br /><span>has a token.</span></h1>
          <p>$PLAY is a proposed community utility token for ASE-PLAY games, NFT experiences and future programmes on Asentum. It is separate from ASE, the network's native asset.</p>
        </div>
        <div className="play-presale-head-status"><span className={'play-presale-status-dot ' + (stateReady && saleStatus === 'active' ? 'is-active' : saleStatus === 'paused' ? 'is-paused' : readStatus === 'error' ? 'is-error' : '')} /> {statusText(stateReady ? saleStatus : (readStatus === 'error' ? 'read-error' : 'uninitialized'))}</div>
      </header>

      <section className="play-presale-countdown-panel" aria-label="Presale countdown">
        <div>
          <small>{stateReady ? 'ON-CHAIN SALE STATUS' : (countdown ? (countdown.reached ? 'SCHEDULED START' : 'COUNTDOWN TO PRESALE') : 'PRESALE SCHEDULE')}</small>
          <strong>{stateReady && saleStatus === 'active' ? 'The $PLAY presale is live' : stateReady && saleStatus === 'paused' ? 'Purchases are temporarily paused' : stateReady && saleStatus === 'sold-out' ? 'The presale allocation is sold out' : stateReady && saleStatus === 'ended' ? 'The presale has closed' : stateReady && saleStatus === 'awaiting-inventory' ? 'Sale is waiting for owner activation' : (countdown ? (countdown.reached ? 'Scheduled start reached' : 'The launch window') : 'Date & time TBA')}</strong>
          <span>{stateReady && saleStatus === 'active' ? 'Purchases are accepted only while the contract reports the sale as active.' : 'The smart contract controls the actual opening, pause and closing time.'}</span>
        </div>
        {stateReady && saleStatus !== 'upcoming' ? (
          <div className={'play-presale-live-state ' + (saleStatus === 'active' ? 'is-active' : saleStatus === 'paused' ? 'is-paused' : '')}>{saleStatus === 'active' ? 'PRESALE LIVE' : statusText(saleStatus)}</div>
        ) : <TimeDigits countdown={countdown} />}
      </section>

      <div className="play-presale-metrics">
        <article><small>PRICE</small><strong>{priceLabel}</strong><span>Read from the presale contract</span></article>
        <article><small>UNSOLD PRESALE ALLOCATION</small><strong>{saleInventoryLeft}</strong><span>{stateReady ? saleState.tokenSymbol + ' still available for purchase' : 'Live allocation read pending'}</span></article>
        <article><small>BUYER CLAIMS RESERVED</small><strong>{buyerClaimsReserved}</strong><span>{stateReady ? 'PLAY held for eligible weekly claims' : 'Published after contract setup'}</span></article>
      </div>

      <div className="play-presale-main-grid">
        <section className="play-presale-overview">
          <div className="play-presale-token-card">
            <div className="play-presale-token-card-top"><span>ASE-PLAY COMMUNITY UTILITY</span><PlayTokenWordmark className="play-token-wordmark-card-top" /></div>
            <div className="play-presale-token-mark" aria-hidden="true">
              <i className="play-presale-token-orbit play-presale-token-orbit-one" />
              <i className="play-presale-token-orbit play-presale-token-orbit-two" />
              <i className="play-presale-token-orbit play-presale-token-orbit-three" />
              <div className="play-presale-token-core"><PlayTokenWordmark className="play-token-wordmark-emblem" /></div>
            </div>
            <div className="play-presale-token-card-bottom"><div><small>ASSET</small><strong>$PLAY TOKEN</strong></div><span>BUILT ON ASENTUM</span></div>
          </div>

          <div className="play-presale-contract-grid">
            <div><small>TOKEN CONTRACT</small><strong>{tokenContractAddress ? 'ADDRESS CONFIGURED' : (stateReady ? 'CONNECTED IN SALE CONTRACT' : 'NOT CONNECTED')}</strong><span>{tokenContractAddress && tokenContractAddress.startsWith('ase1') ? <a href={EXPLORER_BASE + '/address/' + tokenContractAddress} target="_blank" rel="noreferrer">View on explorer ↗</a> : (stateReady ? 'Token address is set in the sale contract' : 'Will appear after token creation')}</span></div>
            <div><small>PRESALE CONTRACT</small><strong>{contractAddress ? (stateReady ? 'CONNECTED' : 'ADDRESS SET · CHECKING') : 'NOT DEPLOYED'}</strong><span>{contractAddress ? <a href={EXPLORER_BASE + '/address/' + contractAddress} target="_blank" rel="noreferrer">View on explorer ↗</a> : 'Purchase contract is not live'}</span></div>
            <div><small>SALE STATUS</small><strong>{stateReady ? statusText(saleStatus) : 'AWAITING SETUP'}</strong><span>{readStatus === 'loading' || readStatus === 'refreshing' ? 'Reading Asentum…' : readStatus === 'error' ? readError : 'On-chain status is authoritative'}</span></div>
            <div><small>SALE CLOSES</small><strong>{stateReady ? new Date(Number(saleState.effectiveSaleCloseAtMs || saleState.saleEndsAtMs)).toLocaleString() : 'TBA'}</strong><span>{saleState?.saleClosedAtMs && BigInt(String(saleState.saleClosedAtMs)) > 0n ? 'Sale closed early at the on-chain hard cap' : (endCountdown?.reached ? 'Scheduled end time reached' : 'Time checked by the sale contract')}</span></div>
          </div>
          <div className="play-presale-note"><span>ON-CHAIN TRANSPARENCY</span><p>50% of each purchased allocation is delivered immediately. The other 50% stays in the presale contract and releases in five weekly tranches, each subject to gameplay eligibility recorded by the owner. Purchase ASE and the 8% fee remain in the presale contract until the owner manually routes funds for liquidity or operations.</p></div>
        </section>

        <aside className="play-presale-buy-card">
          <div className="play-presale-buy-top"><small>EARLY ACCESS</small><span>PAY WITH NATIVE ASE</span></div>
          <h2>Get $PLAY</h2>
          <p>Enter the amount you want to spend on $PLAY. The 8% fee is added on top and included in your 50,000 ASE lifetime wallet cap.</p>
          <label htmlFor="play-presale-ase">BASE PURCHASE AMOUNT</label>
          <small id="play-presale-amount-help" className="play-presale-input-help">Enter the ASE amount before the 8% fee. Up to 18 decimal places.</small>
          <div className="play-presale-amount-input"><input id="play-presale-ase" type="text" inputMode="decimal" autoComplete="off" spellCheck="false" maxLength={39} value={aseAmount} onChange={(event) => setAseAmount(event.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))} aria-describedby="play-presale-amount-help" /><strong>ASE</strong></div>
          <div className="play-presale-estimate"><span>Estimated total $PLAY allocation</span><strong>{estimatedTokens}</strong></div>
          <div className="play-presale-fee-breakdown">
            <div><span>Base purchase</span><b>{formatAseWei(estimatedBaseWei)} ASE</b></div>
            <div><span>8% fee (added on top)</span><b>{formatAseWei(estimatedFeeWei)} ASE</b></div>
            <div className="play-presale-fee-total"><span>Total wallet payment</span><b>{formatAseWei(estimatedGrossWei)} ASE</b></div>
            <small>50% delivered immediately · 50% locked for five weekly gameplay-approved releases.</small>
          </div>
          <div className="play-presale-purchase-limits">
            <small>Minimum base purchase: {minPurchaseLabel} ASE</small>
            <small>Maximum base purchase per transaction: {maxPurchaseLabel} ASE</small>
            {connected && stateReady && <small>Remaining wallet cap (including fees): {walletHistoryReady ? formatAseWei(walletRemainingWei) + ' ASE' : 'Reading wallet purchase history…'}</small>}
            {stateReady && <small>Lifetime wallet limit: {formatAseWei(saleState.walletCapAseWei)} ASE total</small>}
          </div>
          <div className="play-presale-wallet-state">
            <span className={connected ? 'is-connected' : ''} />
            <div><strong>{connected ? 'WALLET CONNECTED' : 'WALLET NOT CONNECTED'}</strong><small>{connected ? <WalletAddress address={walletAddress} /> : 'Connect your Asentum wallet to continue'}</small></div>
          </div>
          {!connected ? (
            <button type="button" className="play-presale-connect" onClick={openConnect}>CONNECT ASENTUM WALLET</button>
          ) : (
            <button type="button" className={canBuy ? 'play-presale-connect' : 'play-presale-buy-disabled'} disabled={!canBuy} onClick={handleBuy}>
              {purchaseBusy ? 'CONFIRMING PURCHASE…' : stateReady && saleStatus === 'active' ? 'BUY $PLAY WITH ASE' : 'PRESALE NOT OPEN'}
            </button>
          )}
          {purchaseMessage && <div className="play-presale-purchase-message is-success">{purchaseMessage}</div>}
          {purchaseError && <div className="play-presale-purchase-message is-error">{purchaseError}</div>}
          {purchaseTx && <a className="play-presale-tx-link" href={EXPLORER_BASE + '/tx/' + purchaseTx} target="_blank" rel="noreferrer">View purchase transaction ↗</a>}
          {connected && stateReady && (
            <div className="play-presale-claim-panel">
              <div><span>YOUR REMAINING LOCKED $PLAY</span><strong>{formatUnits(walletLockedUnits, tokenDecimals, 6)} PLAY</strong></div>
              <div className="play-presale-wallet-summary">
                <div><small>TOTAL ALLOCATION</small><b>{formatUnits(walletPurchasedUnits, tokenDecimals, 6)} PLAY</b></div>
                <div><small>LIFETIME GROSS PAID</small><b>{formatAseWei(walletSpent)} ASE</b></div>
              </div>
              <p>Claim any weekly tranches that have both matured and been approved for gameplay eligibility. Unapproved or future weeks stay locked.</p>
              <button type="button" className="play-presale-claim-button" disabled={claimBusy || BigInt(String(walletLockedUnits || '0')) <= 0n} onClick={handleClaimVested}>
                {claimBusy ? 'CLAIMING…' : 'CLAIM ELIGIBLE WEEKLY $PLAY'}
              </button>
              {BigInt(String(walletPurchasedUnits || '0')) > 0n && (
                <div className="play-presale-vesting-schedule">
                  <div className="play-presale-vesting-title"><b>YOUR FIVE WEEKLY RELEASES</b><span>10% of your total allocation each week</span></div>
                  {walletVestingSchedule.map((item) => {
                    const label = item.claimed ? 'CLAIMED' : item.claimable ? 'READY TO CLAIM' : item.eligible ? 'APPROVED · LOCKED' : 'AWAITING GAMEPLAY APPROVAL';
                    return <div className="play-presale-vesting-row" key={item.trancheNumber}>
                      <div><b>WEEK {item.trancheNumber}</b><span>{formatUnits(item.amountTokenUnits, tokenDecimals, 6)} PLAY</span></div>
                      <div><small>{new Date(Number(item.unlockAtMs)).toLocaleDateString()}</small><em className={item.claimable ? 'is-ready' : item.claimed ? 'is-claimed' : ''}>{label}</em></div>
                    </div>;
                  })}
                </div>
              )}
              {claimMessage && <div className="play-presale-purchase-message is-success">{claimMessage}</div>}
              {claimError && <div className="play-presale-purchase-message is-error">{claimError}</div>}
              {claimTx && <a className="play-presale-tx-link" href={EXPLORER_BASE + '/tx/' + claimTx} target="_blank" rel="noreferrer">View claim transaction ↗</a>}
            </div>
          )}
          {connected && stateReady && walletReadStatus === 'error' && <small className="play-presale-disabled-reason">Wallet history could not be loaded: {walletReadError}. Purchases are disabled until this read succeeds.</small>}
          {connected && stateReady && !walletContractAddress && <small className="play-presale-disabled-reason">Your wallet address could not be normalized for the presale read. Reconnect before purchasing.</small>}
          {readError && <small className="play-presale-disabled-reason">Contract read error: {readError}</small>}
          {!contractAddress && <small className="play-presale-disabled-reason">The sale contract has not been deployed or configured. Purchases remain disabled.</small>}
          {stateReady && saleStatus !== 'active' && <small className="play-presale-disabled-reason">Purchases are only accepted while the on-chain sale status is active.</small>}
          <div className="play-presale-secure"><span>◈</span> Wallet approval required · No seed phrase requested</div>
        </aside>
      </div>

      <section className="play-presale-utility">
        <div className="play-presale-section-heading"><div><small>MORE THAN A TOKEN</small><h2>Built around the ASE-PLAY community.</h2></div><p>Proposed holder benefits will be published with the final token and presale terms.</p></div>
        <div className="play-presale-benefits">
          <article><span className="play-presale-benefit-icon">◇</span><small>01 / NFT ACCESS</small><h3>NFT purchase discounts</h3><p>A special discount tier on eligible ASE-PLAY NFT sales for qualifying $PLAY holders. The discount rate will be announced before launch.</p></article>
          <article><span className="play-presale-benefit-icon">◎</span><small>02 / COMMUNITY POOLS</small><h3>Weekly pools</h3><p>Planned weekly community pools for qualifying token holders and NFT buyers, with eligibility and distribution rules published in advance.</p></article>
          <article><span className="play-presale-benefit-icon">↗</span><small>03 / ECOSYSTEM</small><h3>Early programme access</h3><p>Priority access to selected ASE-PLAY experiences, partner programmes and future ecosystem initiatives as they launch.</p></article>
        </div>
        <div className="play-presale-holder-tier"><div><span>✦</span><strong>5%+ HOLDER TIER</strong></div><p>Holding at least 5% is the proposed qualification for the enhanced benefits tier. The exact supply denominator, snapshot method and benefit rules must be confirmed and published before the sale opens.</p></div>
      </section>

      <footer className="play-presale-footer">
        <span>ASE-PLAY · THE HOME OF GAMING ON ASENTUM</span>
        <button type="button" onClick={onBack}>← BACK TO ASE-PLAY</button>
        <p>Presale activity is testnet-only until Asentum mainnet and the final token and sale terms are confirmed. Do not send mainnet assets to this testnet preview. Digital assets carry risk; review the final terms before participating.</p>
      </footer>
    </div>
  );
}
