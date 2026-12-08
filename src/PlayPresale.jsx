import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ase1ToHex, useAsentum, useContract, useWallet } from '@asentum/connect';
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

const TOKEN_ADDRESS = String(import.meta.env.VITE_PLAY_TOKEN_ADDRESS || 'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp').trim();
const SALE_ADDRESS = String(import.meta.env.VITE_PLAY_SALE_CONTRACT_ADDRESS || 'ase1rejsdr26kfd9hvc99lkwxrhftzj27wurfmrur8').trim();
const CLAIMS_ADDRESS = String(import.meta.env.VITE_PLAY_CLAIMS_CONTRACT_ADDRESS || 'ase1f29x27ptlajclrnlr47skwzl49rfqpmmxkhnex').trim();
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const PLAY_UNIT = 10n ** 18n;
const TOKEN_PRICE_ASE = '0.005';
const SALE_ALLOCATION = 65000000;
const TOKEN_SUPPLY = 100000000;
const TEAM_RESERVE = 20000000;
const FUTURE_RESERVE = 15000000;
const BUY_FEE_RATE = 0.08;
const TARGET_LAUNCH_RATIO_ASE = 0.0075;

function WalletAddress({ address }) {
  if (!address) return null;
  const value = String(address);
  const short = value.length > 19 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value;
  return <span className="play-presale-wallet-address" title={value}>{short}</span>;
}

const ASEDEX_BUY_URL = 'https://asepad.fun/asedex/terminal/asedex/85170';
const AURAS_TOKEN_URL = 'https://www.auras.finance/t/ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp?dex=auras';

const ASEDEX_CONTRACT_ADDRESS = 'ase1cwpnkultxqjz9z09xwe7jlztw2uhuf8fklhzsm';
const ASEDEX_PLAY_POOL_ID = '85170';
const ASEDEX_NATIVE_TOKEN = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

function formatAseSpotPrice(value) {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value < 0.00000001) return value.toExponential(4);
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 5,
    maximumFractionDigits: 8,
  });
}

function LivePlayMarketPrice() {
  const dexContract = useContract(ASEDEX_CONTRACT_ADDRESS);
  const dexContractRef = useRef(dexContract);
  dexContractRef.current = dexContract;
  const refreshInFlight = useRef(false);
  const [market, setMarket] = useState({ price: null, updatedAt: 0, stale: false, unavailable: false });

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    try {
      const raw = await dexContractRef.current.view('getPool', [ASEDEX_PLAY_POOL_ID]);
      const pool = parseJsonResult(raw);
      if (!pool || String(pool.id) !== ASEDEX_PLAY_POOL_ID) {
        throw new Error('The configured AseDex PLAY pool was not returned.');
      }

      const playAddress = TOKEN_ADDRESS.toLowerCase().startsWith('ase1')
        ? String(ase1ToHex(TOKEN_ADDRESS) || '').toLowerCase()
        : TOKEN_ADDRESS.toLowerCase();
      const token0 = String(pool.token0 || '').toLowerCase();
      const token1 = String(pool.token1 || '').toLowerCase();
      let playReserve;
      let aseReserve;

      if (token0 === playAddress && token1 === ASEDEX_NATIVE_TOKEN) {
        playReserve = BigInt(String(pool.reserve0 || '0'));
        aseReserve = BigInt(String(pool.reserve1 || '0'));
      } else if (token1 === playAddress && token0 === ASEDEX_NATIVE_TOKEN) {
        playReserve = BigInt(String(pool.reserve1 || '0'));
        aseReserve = BigInt(String(pool.reserve0 || '0'));
      } else {
        throw new Error('AseDex pool #85170 does not match the configured PLAY/ASE pair.');
      }

      if (playReserve <= 0n || aseReserve <= 0n) {
        throw new Error('The PLAY/ASE pool does not currently have usable reserves.');
      }

      // Both PLAY and native ASE use 18 decimals, so the reserve ratio is ASE per PLAY.
      const price = Number(aseReserve) / Number(playReserve);
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error('AseDex returned an invalid PLAY spot price.');
      }

      setMarket({ price, updatedAt: Date.now(), stale: false, unavailable: false });
    } catch (error) {
      console.warn('[ASE-PLAY] Live AseDex price read failed:', error);
      setMarket((current) => ({
        ...current,
        stale: current.price !== null,
        unavailable: current.price === null,
      }));
    } finally {
      refreshInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 20000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const updatedLabel = market.updatedAt
    ? new Date(market.updatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';

  return (
    <>
      <div className="play-presale-promo-live-price">
        {market.price === null ? '—' : formatAseSpotPrice(market.price)}
        <span> ASE / PLAY</span>
      </div>
      <small className="play-presale-live-price-source">
        {market.unavailable
          ? 'AseDex price temporarily unavailable'
          : `AseDex on-chain pool #${ASEDEX_PLAY_POOL_ID} · ${market.stale ? 'last good reading' : 'live spot'}${updatedLabel ? ` · ${updatedLabel}` : ''}`}
      </small>
    </>
  );
}

export function PlayPresalePromo({ onOpen = () => {} }) {
  return (
    <section className="play-presale-promo play-presale-promo-live" aria-label="$PLAY token and claims are live">
      <div className="play-presale-promo-mesh" aria-hidden="true" />
      <div className="play-presale-promo-copy">
        <div className="play-presale-kicker play-presale-kicker-live"><i /> ASE-PLAY / TOKEN 001</div>
        <h3 className="play-presale-promo-title">$PLAY TOKEN AND <span>CLAIM IS LIVE</span></h3>
        <p>The $PLAY token is trading on Asentum and buyer claims are open. Buy on AseDex or connect the wallet that holds your allocation to claim.</p>
        <div className="play-presale-promo-meta"><span>TRADE LIVE</span><b /> <span>CLAIMS OPEN</span><b /> <span>ASENTUM</span></div>
      </div>
      <div className="play-presale-promo-side play-presale-promo-side-live">
        <div className="play-presale-promo-live-row">
          <span className="play-presale-live-status"><i aria-hidden="true" /> TOKEN + CLAIMS LIVE</span>
          <div className="play-presale-promo-count-label">LIVE ASEDEX SPOT PRICE</div>
        </div>
        <LivePlayMarketPrice />
        <a href={ASEDEX_BUY_URL} target="_blank" rel="noopener noreferrer">BUY $PLAY ON ASEDEX <span aria-hidden="true">↗</span></a>
        <button type="button" onClick={onOpen}>CLAIM YOUR PLAY <span aria-hidden="true">→</span></button>
        <small>Also listed on <a href={AURAS_TOKEN_URL} target="_blank" rel="noopener noreferrer">Auras Finance ↗</a></small>
      </div>
      <div className="play-presale-promo-orb" aria-hidden="true"><PlayTokenGlyph className="play-presale-promo-glyph" /></div>
    </section>
  );
}

function formatNumber(value, maximumFractionDigits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('en-US', { maximumFractionDigits });
}

function ClaimTimeline() {
  const releases = [
    { label: 'Initial release', amount: '50%', detail: 'Opens when ASE-PLAY enables this gate' },
    { label: 'Release 01', amount: '10%', detail: 'Individually opened by ASE-PLAY' },
    { label: 'Release 02', amount: '10%', detail: 'Individually opened by ASE-PLAY' },
    { label: 'Release 03', amount: '10%', detail: 'Individually opened by ASE-PLAY' },
    { label: 'Release 04', amount: '10%', detail: 'Individually opened by ASE-PLAY' },
    { label: 'Release 05', amount: '10%', detail: 'Individually opened by ASE-PLAY' },
  ];
  return (
    <div className="play-v2-claim-list">
      {releases.map((release, index) => (
        <div className="play-v2-claim-row" key={release.label}>
          <div className="play-v2-claim-index">{index === 0 ? '50' : '0' + index}</div>
          <div className="play-v2-claim-copy">
            <strong>{release.label}</strong>
            <small>{release.detail}</small>
          </div>
          <b>{release.amount}</b>
        </div>
      ))}
    </div>
  );
}

function PresaleFaq() {
  const faqs = [
    {
      q: 'How are PLAY claims released?',
      a: 'Your allocation is split into six portions: an initial 50%, followed by five 10% releases. There is no timer or automatic unlock schedule. ASE-PLAY manually controls the global claims switch and each individual release gate.'
    },
    {
      q: 'What makes a release claimable?',
      a: 'Both the global claims switch and the specific release gate must be open. Once both are open, connect the wallet that holds the allocation and initiate the claim yourself.'
    },
    {
      q: 'What if a release is closed again?',
      a: 'Unclaimed PLAY is not forfeited. It remains in your allocation and can be claimed when both the global switch and the relevant release gate are open again.'
    },
    {
      q: 'How is the 8% purchase fee calculated?',
      a: 'The 8% fee is added on top of the ASE amount you choose to spend on PLAY. It is not deducted from your intended purchase amount. The checkout will show the purchase value, fee and total ASE due separately.'
    },
    {
      q: 'Is the 15 million future-activities reserve locked?',
      a: 'The current plan is to lock the 15 million PLAY future-activities reserve from the public token and market launch, with full unlock after six months. The final lock transaction and details will be published for verification.'
    },
    {
      q: 'Is ASE the same as PLAY?',
      a: 'No. ASE is Asentum’s native network asset. PLAY is a separate ASE-PLAY community utility token. ASE is used for the planned presale payment and PLAY/ASE liquidity pair.'
    },
  ];
  return (
    <div className="play-v2-faq-list">
      {faqs.map((item) => (
        <details className="play-v2-faq-item" key={item.q}>
          <summary>{item.q}<span aria-hidden="true">+</span></summary>
          <p>{item.a}</p>
        </details>
      ))}
    </div>
  );
}


function parseBaseUnits(input) {
  const text = String(input ?? '').trim();
  if (!/^\d+(?:\.\d{1,18})?$/.test(text)) throw new Error('Enter a valid ASE amount with up to 18 decimal places.');
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * PLAY_UNIT + BigInt((fraction + '0'.repeat(18)).slice(0, 18) || '0');
}

function formatBaseUnits(value, digits = 4) {
  try {
    const amount = BigInt(String(value ?? '0'));
    const whole = amount / PLAY_UNIT;
    const fraction = (amount % PLAY_UNIT).toString().padStart(18, '0').slice(0, digits).replace(/0+$/, '');
    return whole.toLocaleString('en-US') + (fraction ? '.' + fraction : '');
  } catch {
    return '—';
  }
}

function parseJsonResult(value) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return value; }
  }
  return value;
}

function isContractTrue(value) {
  return value === true || String(value).toLowerCase() === 'true';
}

function LivePresalePanel({ connected, walletAddress, openConnect, onSaleDataChange = () => {} }) {
  const wallet = useWallet();
  const client = useAsentum();
  const saleContract = useContract(SALE_ADDRESS || ZERO_ADDRESS);
  const claimsContract = useContract(CLAIMS_ADDRESS || ZERO_ADDRESS);
  // Imported buyer entitlements are keyed by the original 0x account format.
  const buyerAddress = String(wallet.address || wallet.ase1Address || '').trim();
  const displayWallet = wallet.ase1Address || buyerAddress || walletAddress || '';
  const [aseAmount, setAseAmount] = useState('5');
  const [saleData, setSaleData] = useState(null);
  const [claimData, setClaimData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readUnavailable, setReadUnavailable] = useState(false);
  const [status, setStatus] = useState('');
  const [txHash, setTxHash] = useState('');

  // Keep SDK client references out of the refresh callback dependencies.
  // Some wallet SDK versions recreate these wrappers during React renders.
  const saleContractRef = useRef(saleContract);
  const claimsContractRef = useRef(claimsContract);
  saleContractRef.current = saleContract;
  claimsContractRef.current = claimsContract;
  const refreshInFlightRef = useRef(false);
  const hasSuccessfulSaleReadRef = useRef(false);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const isFirstSaleRead = !hasSuccessfulSaleReadRef.current;
    if (isFirstSaleRead) setLoading(true);

    try {
      if (!SALE_ADDRESS) throw new Error('Sale contract address is not configured.');

      const contract = saleContractRef.current;
      const [saleResult, walletAllocation, walletPrincipalSpent] = await Promise.all([
        contract.view('getSaleState', []),
        buyerAddress ? contract.view('getWalletAllocation', [buyerAddress]) : Promise.resolve('0'),
        buyerAddress ? contract.view('getWalletPrincipalSpent', [buyerAddress]) : Promise.resolve('0'),
      ]);
      // getMigrationState() performs a nested claims-manager read, which the
      // public read context does not support. getSaleState() exposes the
      // sale-local migration flags and limits without that cross-contract call.
      const sale = parseJsonResult(saleResult) || {};
      const nextSaleData = {
        saleOpen: isContractTrue(sale.saleOpen),
        migrationOpen: isContractTrue(sale.migrationOpen),
        migrationFinalized: isContractTrue(sale.migrationFinalized),
        walletCap: String(sale.walletCap ?? '0'),
        saleAllocation: String(sale.saleAllocation ?? '0'),
        pricePerPlayWei: String(sale.pricePerPlayWei || '0'),
        feeBps: String(sale.feeBps || '0'),
        totalSold: String(sale.totalSold ?? '0'),
        totalAllocated: String(sale.totalAllocated ?? sale.totalSold ?? '0'),
        totalRaised: String(sale.totalRaisedWei ?? sale.totalRaised ?? '0'),
        walletAllocation: String(walletAllocation || '0'),
        walletPrincipalSpent: String(walletPrincipalSpent || '0'),
      };
      setSaleData(nextSaleData);
      onSaleDataChange(nextSaleData);
      hasSuccessfulSaleReadRef.current = true;
      setReadUnavailable(false);
      setError('');
    } catch (readError) {
      // Keep the last known-good snapshot. A transient RPC failure must not
      // make SALE OPEN jump to unavailable or reflow the panel.
      if (!hasSuccessfulSaleReadRef.current) {
        setSaleData(null);
        onSaleDataChange(null);
        setReadUnavailable(true);
      }
      console.warn('[PLAY presale] Live sale refresh failed:', readError);
    }

    if (CLAIMS_ADDRESS && buyerAddress) {
      try {
        const state = await claimsContractRef.current.view('getClaimState', [buyerAddress]);
        setClaimData(parseJsonResult(state));
      } catch (claimReadError) {
        // Preserve the last good claim snapshot through temporary RPC failures.
        console.warn('[PLAY presale] Buyer claim refresh failed:', claimReadError);
      }
    } else if (!buyerAddress) {
      setClaimData(null);
    }

    refreshInFlightRef.current = false;
    if (isFirstSaleRead) setLoading(false);
  }, [buyerAddress]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 30000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const principalWei = useMemo(() => {
    try { return parseBaseUnits(aseAmount); } catch { return 0n; }
  }, [aseAmount]);
  // Show an immediate estimate from the published presale terms while chain reads load.
  // Actual purchase remains disabled until the on-chain sale read succeeds.
  const priceWei = BigInt(saleData?.pricePerPlayWei || '5000000000000000');
  const feeBps = BigInt(saleData?.feeBps || '800');
  const tokenAmount = priceWei > 0n ? (principalWei * PLAY_UNIT) / priceWei : 0n;
  const feeWei = (principalWei * feeBps) / 10000n;
  const totalWei = principalWei + feeWei;
  // V3 measures each wallet's cumulative cap in ASE principal, excluding the 8% fee.
  const walletCapAse = BigInt(saleData?.walletCap || '0');
  const walletPrincipalSpent = BigInt(saleData?.walletPrincipalSpent || '0');
  const saleAllocation = BigInt(saleData?.saleAllocation || '0');
  // The 65M allocation includes imported historic buyers and new public purchases.
  const totalAllocated = BigInt(saleData?.totalAllocated ?? saleData?.totalSold ?? '0');
  const capExceeded = walletCapAse > 0n && walletPrincipalSpent + principalWei > walletCapAse;
  const saleCapExceeded = saleAllocation > 0n && totalAllocated + tokenAmount > saleAllocation;
  const canBuy = Boolean(
    wallet.connected && buyerAddress && saleData?.saleOpen && principalWei > 0n &&
    tokenAmount > 0n && !capExceeded && !saleCapExceeded && !busy
  );

  async function buy() {
    if (!wallet.connected || !buyerAddress) {
      openConnect();
      setStatus('Connect your Asentum wallet to purchase PLAY.');
      return;
    }
    if (!saleData?.saleOpen) {
      setStatus('The on-chain presale is closed.');
      return;
    }
    if (principalWei <= 0n || tokenAmount <= 0n) {
      setStatus('Enter an ASE amount that purchases at least one base unit of PLAY.');
      return;
    }
    if (capExceeded) {
      setStatus('This purchase would exceed your cumulative on-chain wallet cap.');
      return;
    }
    if (saleCapExceeded) {
      setStatus('This purchase would exceed the remaining presale allocation.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('Approve the real testnet purchase in your Asentum wallet…');
    setTxHash('');
    try {
      const confirmed = window.confirm(
        'REAL ASENTUM TESTNET PURCHASE\\n\\n' +
        'Buyer: ' + displayWallet + '\\n' +
        'PLAY allocation: ' + formatBaseUnits(tokenAmount) + '\\n' +
        'Purchase value: ' + formatBaseUnits(principalWei) + ' ASE\\n' +
        'Additional fee: ' + formatBaseUnits(feeWei) + ' ASE\\n' +
        'Total attached ASE: ' + formatBaseUnits(totalWei) + ' ASE\\n\\n' +
        'This sends a real transaction on Asentum testnet. Continue?'
      );
      if (!confirmed) {
        setStatus('Purchase cancelled before wallet approval.');
        return;
      }
      const hash = await saleContract.call('buy', [principalWei.toString()], totalWei.toString());
      if (!hash || typeof hash !== 'string') throw new Error('Wallet did not return a transaction hash.');
      setTxHash(hash);
      setStatus('Purchase submitted. Waiting for the testnet receipt…');
      const receipt = await client.waitReceipt(hash);
      if (!receipt?.success) throw new Error(receipt?.error || 'Purchase transaction failed on-chain.');
      setStatus('Purchase confirmed. Refreshing your recorded PLAY allocation…');
      await refresh();
      setStatus('Purchase confirmed on Asentum testnet. Your PLAY allocation is recorded in the claim manager.');
    } catch (writeError) {
      console.error('[PLAY presale] Purchase transaction failed:', writeError);
      setError('The purchase could not be confirmed. Check your wallet and transaction history before trying again.');
      setStatus('Purchase status needs checking.');
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  async function claimTranche(index) {
    if (!wallet.connected || !buyerAddress) {
      openConnect();
      setStatus('Connect the buyer wallet that owns this PLAY allocation.');
      return;
    }
    if (!CLAIMS_ADDRESS) return;
    setBusy(true);
    setError('');
    setStatus('Approve the PLAY claim in your Asentum wallet…');
    setTxHash('');
    try {
      const confirmed = window.confirm('Claim PLAY tranche ' + index + ' for ' + displayWallet + '? This is a real Asentum testnet transaction.');
      if (!confirmed) { setStatus('Claim cancelled before wallet approval.'); return; }
      const hash = await claimsContract.call('claim', [String(index)]);
      if (!hash || typeof hash !== 'string') throw new Error('Wallet did not return a transaction hash.');
      setTxHash(hash);
      setStatus('Claim submitted. Waiting for the testnet receipt…');
      const receipt = await client.waitReceipt(hash);
      if (!receipt?.success) throw new Error(receipt?.error || 'PLAY claim transaction failed on-chain.');
      setStatus('PLAY claim confirmed. Refreshing your claim state…');
      await refresh();
    } catch (writeError) {
      console.error('[PLAY presale] Claim transaction failed:', writeError);
      setError('The claim could not be confirmed. Check your wallet and transaction history before trying again.');
      setStatus('Claim status needs checking.');
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const tranches = Array.isArray(claimData?.tranches) ? claimData.tranches : [];
  // The sale contract is the immediate purchase record; the claims manager
  // is the manual claims source. Use whichever reports the greater allocation so a
  // just-confirmed purchase remains visible while the claims read catches up.
  const claimsManagerAllocation = BigInt(claimData?.allocation || '0');
  const saleWalletAllocation = BigInt(saleData?.walletAllocation || '0');
  const buyerAllocation = claimsManagerAllocation > saleWalletAllocation ? claimsManagerAllocation : saleWalletAllocation;
  const totalClaimed = BigInt(claimData?.totalClaimed || '0');
  const globalClaimsOpen = isContractTrue(claimData?.globalClaimsOpen ?? claimData?.claimsOpen);
  const trancheClaimableTotal = tranches.reduce((sum, tranche) => {
    if (!globalClaimsOpen || !isContractTrue(tranche.open)) return sum;
    const entitlement = BigInt(tranche.entitlement || '0');
    const alreadyClaimed = BigInt(tranche.claimed || tranche.amountClaimed || '0');
    const amount = tranche.claimable !== undefined
      ? BigInt(tranche.claimable || '0')
      : entitlement > alreadyClaimed ? entitlement - alreadyClaimed : 0n;
    return sum + amount;
  }, 0n);
  const totalClaimableRaw = claimData?.totalClaimable !== undefined
    ? BigInt(claimData.totalClaimable || '0')
    : trancheClaimableTotal;
  const totalClaimable = globalClaimsOpen ? totalClaimableRaw : 0n;
  const stillLockedRaw = buyerAllocation - totalClaimed - totalClaimable;
  const stillLocked = stillLockedRaw > 0n ? stillLockedRaw : 0n;
  const hasAllocationSnapshot = Boolean(buyerAddress && (claimData || saleData));

  return (
    <aside className="play-v2-buy-panel">
      <div className="play-v2-buy-header">
        <div><small>LIVE ASENTUM TESTNET CONTRACT</small><h2>Token &amp; claims</h2></div>
        <span className={'play-v2-preview-pill ' + (saleData?.saleOpen ? 'live' : '')}>{saleData ? (saleData.saleOpen ? 'SALE OPEN' : 'SALE CLOSED') : loading ? 'CHECKING SALE' : 'LIVE DATA UNAVAILABLE'}</span>
      </div>
      {saleData?.migrationOpen && !saleData?.migrationFinalized ? (
        <div className="play-v2-caution"><span>!</span><p>Verified earlier buyer allocations may still be imported by ASE-PLAY. Migration can remain open while public purchases are enabled; the live sale switch below independently controls whether purchases are accepted.</p></div>
      ) : null}
      {!SALE_ADDRESS ? <div className="play-v2-caution"><span>!</span><p>Set <b>VITE_PLAY_SALE_CONTRACT_ADDRESS</b> in the Cloudflare Pages preview variables to connect the deployed testnet sale contract.</p></div> : null}
      {error ? <p className="play-v2-buy-footnote" role="status">{error}</p> : null}
      {readUnavailable && !loading ? <p className="play-v2-buy-footnote" role="status">Live sale details are temporarily unavailable. Your estimate remains visible; buying is paused until current on-chain terms can be verified.</p> : null}
      <label htmlFor="play-presale-ase">ASE amount going toward PLAY</label>
      <div className="play-v2-amount-input">
        <input id="play-presale-ase" type="number" min="0" step="0.000000000000000001" inputMode="decimal" value={aseAmount} onChange={(event) => setAseAmount(event.target.value)} disabled={busy} />
        <strong>ASE</strong>
      </div>
      <div className="play-v2-amount-chips">
        {['5', '15', '50', '500'].map((value) => <button type="button" key={value} className={aseAmount === value ? 'active' : ''} onClick={() => setAseAmount(value)} disabled={busy}>{value} ASE</button>)}
      </div>
      <div className="play-v2-estimate-lines">
        <div><span>PLAY purchase value</span><strong>{formatBaseUnits(principalWei)} ASE</strong></div>
        <div><span>Additional fee {saleData ? '(' + (Number(saleData.feeBps) / 100).toFixed(2) + '%)' : '(estimated 8%)'}</span><strong>+ {formatBaseUnits(feeWei)} ASE</strong></div>
        <div className="play-v2-estimate-total"><span>Total ASE due</span><strong>{formatBaseUnits(totalWei)} ASE</strong></div>
      </div>
      <div className="play-v2-token-estimate"><span>Estimated PLAY allocation</span><strong>{formatBaseUnits(tokenAmount)} <em>PLAY</em></strong></div>
      {saleData && tokenAmount > 0n && (capExceeded || saleCapExceeded) ? (
        <div className="play-v2-caution">
          <span>!</span>
          <p>
            This is an estimate only at the selected amount. It exceeds the current on-chain
            {capExceeded ? ' cumulative wallet cap' : ' remaining presale allocation'}.
            Principal already spent: {formatBaseUnits(walletPrincipalSpent)} ASE;
            cumulative principal cap: {formatBaseUnits(walletCapAse)} ASE.
            The admin must adjust the real sale settings before this purchase can succeed.
          </p>
        </div>
      ) : null}
      <div className="play-v2-sale-facts">
        <div><span>Current wallet allocation</span><strong>{saleData ? formatBaseUnits(saleData.walletAllocation) : '—'} PLAY</strong></div>
        <div><span>Cumulative wallet principal cap</span><strong>{saleData ? formatBaseUnits(saleData.walletCap) : '—'} ASE</strong></div>
        <div><span>Total allocated · incl. migration</span><strong>{saleData ? formatBaseUnits(saleData.totalAllocated ?? saleData.totalSold) : '—'} PLAY</strong></div>
        <div><span>Presale allocation</span><strong>{saleData ? formatBaseUnits(saleData.saleAllocation) : '—'} PLAY</strong></div>
      </div>
      <div className="play-v2-connected-wallet">
        <span className={wallet.connected ? 'connected' : ''} />
        <div><strong>{wallet.connected ? 'ASENTUM WALLET CONNECTED' : 'CONNECT ASENTUM WALLET'}</strong><small>{displayWallet ? <WalletAddress address={displayWallet} /> : 'Use your Asentum wallet on testnet.'}</small></div>
      </div>
      <button type="button" className={canBuy || (!wallet.connected && SALE_ADDRESS) ? 'play-v2-connect-button' : 'play-v2-disabled-button'} disabled={busy || !SALE_ADDRESS || (wallet.connected && (!saleData?.saleOpen || principalWei <= 0n || tokenAmount <= 0n || capExceeded || saleCapExceeded))} onClick={buy}>
        {busy ? 'WAITING FOR WALLET / RECEIPT…' : wallet.connected ? (saleData ? (saleData.saleOpen ? 'BUY PLAY · REAL TESTNET' : 'PRESALE CLOSED') : loading ? 'CHECKING LIVE TERMS' : 'LIVE DATA UNAVAILABLE') : 'CONNECT ASENTUM WALLET'}
      </button>
      {status ? <p className="play-v2-buy-footnote">{status}</p> : null}
      {txHash ? <p className="play-v2-buy-footnote">Transaction: <a href={'https://explorer.asentum.com/tx/' + txHash} target="_blank" rel="noreferrer">{txHash}</a></p> : null}
      {loading ? <p className="play-v2-buy-footnote">Refreshing on-chain sale and allocation reads…</p> : null}

      {CLAIMS_ADDRESS ? (
        <div id="play-claims-panel" className="play-v2-live-claims" aria-label="Claim your $PLAY tokens">
          <div className="play-v2-section-kicker">YOUR ON-CHAIN CLAIMS</div>
          <div className="play-v2-token-estimate"><span>Total purchased · recorded allocation</span><strong>{hasAllocationSnapshot ? formatBaseUnits(buyerAllocation) : '—'} PLAY</strong></div>
          <div className="play-v2-token-estimate"><span>Already claimed</span><strong>{claimData ? formatBaseUnits(totalClaimed) : '—'} PLAY</strong></div>
          <div className="play-v2-token-estimate"><span>Not yet released</span><strong>{claimData ? formatBaseUnits(stillLocked) : '—'} PLAY</strong></div>
          <div className="play-v2-token-estimate"><span>Available to claim now</span><strong>{claimData ? formatBaseUnits(totalClaimable) : '—'} PLAY</strong></div>
          <p className="play-v2-buy-footnote">Your full allocation is recorded on-chain. Each portion becomes claimable only when its individual release gate and the global claims switch are both open.</p>
          {tranches.length ? tranches.map((tranche) => {
            const trancheIndex = Number(tranche.index);
            const label = trancheIndex === 0 ? 'Initial release · 50%' : 'Release ' + String(trancheIndex).padStart(2, '0') + ' · 10%';
            const trancheEntitlement = BigInt(tranche.entitlement || '0');
            const trancheClaimed = BigInt(tranche.claimed || tranche.amountClaimed || '0');
            const trancheAvailable = tranche.claimable !== undefined
              ? BigInt(tranche.claimable || '0')
              : trancheEntitlement > trancheClaimed ? trancheEntitlement - trancheClaimed : 0n;
            const claimAllowed = globalClaimsOpen && isContractTrue(tranche.open) && trancheAvailable > 0n;
            return (
              <div className="play-v2-claim-row" key={tranche.index}>
                <div className="play-v2-claim-index">{String(tranche.index).padStart(2, '0')}</div>
                <div className="play-v2-claim-copy"><strong>{label} · {formatBaseUnits(tranche.entitlement)} PLAY</strong><small>{globalClaimsOpen ? (tranche.open ? 'Both gates can allow a claim' : 'Release gate closed by ASE-PLAY') : 'Global claims paused'} </small></div>
                <b>{formatBaseUnits(claimAllowed ? trancheAvailable : 0n)} PLAY</b>
                <button type="button" className="mini-button" disabled={busy || !wallet.connected || !claimAllowed} onClick={() => claimTranche(Number(tranche.index))}>Claim</button>
              </div>
            );
          }) : <p className="play-v2-buy-footnote">{wallet.connected ? 'Your release gates will appear when live claim data is available.' : 'Connect the buyer wallet to view its manual release controls.'}</p>}
          {claimData && !globalClaimsOpen ? <p className="play-v2-buy-footnote">Global claims are currently paused by ASE-PLAY administration.</p> : null}
        </div>
      ) : null}
      <small className="play-v2-buy-footnote">Instant estimate uses 0.005 ASE per PLAY and an additional 8% fee. Live contract values take precedence once the sale contract read succeeds. Purchases always use confirmed on-chain values. This is a real Asentum testnet interface, not a simulated sale.</small>
    </aside>
  );
}

export default function PlayPresale({ connected = false, walletAddress = '', openConnect = () => {}, onBack = () => {} }) {
  const [copied, setCopied] = useState(false);
  const [liveSaleData, setLiveSaleData] = useState(null);
  const hasToken = Boolean(TOKEN_ADDRESS);
  const tokenExplorerUrl = 'https://explorer.asentum.com/address/' + TOKEN_ADDRESS;
  const saleStatusLabel = liveSaleData
    ? (liveSaleData.saleOpen ? 'PRESALE LIVE · TESTNET' : 'PRESALE CLOSED · TESTNET')
    : 'SYNCING ON-CHAIN STATUS';
  const currentSalePrice = liveSaleData ? formatBaseUnits(liveSaleData.pricePerPlayWei) : '—';
  const currentSaleAllocation = liveSaleData ? formatBaseUnits(liveSaleData.saleAllocation) : '—';
  const currentWalletCap = liveSaleData ? formatBaseUnits(liveSaleData.walletCap) : '—';
  const currentSaleFee = liveSaleData ? formatNumber(Number(liveSaleData.feeBps) / 100, 2) : '—';

  async function copyTokenAddress() {
    try {
      await navigator.clipboard.writeText(TOKEN_ADDRESS);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="play-presale-page play-v2-page">
      <div className="play-presale-page-glow" aria-hidden="true" />

      <header className="play-presale-page-head" aria-label="$PLAY token introduction">
        <div>
          <div className="play-presale-kicker"><i /> ASE-PLAY / TOKEN 001</div>
          <h1>A new token<br /><span>for the games.</span></h1>
          <p>$PLAY is ASE-PLAY's community utility token for games, NFT experiences and future programmes on Asentum. It is separate from ASE, the network's native asset.</p>
          <div className="play-v2-hero-tags">
            <span>ASENTUM ARC-20</span><span>FIXED SUPPLY</span><span>ASE-PLAY ECOSYSTEM</span>
          </div>
        </div>
        <div className="play-presale-head-status"><span className={'play-presale-status-dot' + (liveSaleData?.saleOpen ? ' is-live' : '')} /> {saleStatusLabel}</div>
      </header>

      <section className="play-v2-stat-strip" aria-label="$PLAY at a glance">
        <article><small>MAXIMUM SUPPLY</small><strong>{formatNumber(TOKEN_SUPPLY, 0)} <em>PLAY</em></strong><span>Fixed supply</span></article>
        <article><small>PRESALE PRICE</small><strong>{currentSalePrice} <em>ASE</em></strong><span>Per PLAY · live contract value</span></article>
        <article><small>SALE ALLOCATION</small><strong>{liveSaleData ? currentSaleAllocation : '—'} <em>PLAY</em></strong><span>Live contract allocation</span></article>
        <article><small>ADDITIONAL FEE</small><strong>{currentSaleFee}<em>%</em></strong><span>Live contract fee · added on top</span></article>
      </section>

      <section className="play-v2-sale-grid" aria-label="Presale details and calculator">
        <div className="play-v2-sale-panel">
          <div className="play-v2-section-kicker">01 / THE PRESALE</div>
          <h2>{!liveSaleData ? 'Connecting to the live presale.' : liveSaleData.saleOpen ? 'The $PLAY presale is live.' : 'The $PLAY presale is closed.'}</h2>
          <p className="play-v2-section-lead">Choose how much native ASE to put toward PLAY. The live price and additional purchase fee below are read directly from the deployed sale contract; your full chosen amount goes toward your PLAY allocation.</p>
          <div className="play-v2-price-highlight">
            <div><small>LIVE PRESALE PRICE</small><strong>{currentSalePrice} <em>ASE</em></strong><span>for 1 PLAY · on-chain</span></div>
            <div className="play-v2-price-badge">{currentSaleFee}% fee<br/><b>on top</b></div>
          </div>
          <div className="play-v2-sale-facts">
            <div><span>Payment asset</span><strong>Native ASE</strong></div>
            <div><span>Sale allocation</span><strong>{liveSaleData ? currentSaleAllocation + ' PLAY' : 'Reading sale contract…'}</strong></div>
            <div><span>Wallet purchase limit</span><strong>{liveSaleData ? currentWalletCap + ' ASE · cumulative principal' : 'Reading sale contract…'}</strong></div>
            <div><span>Sale status</span><strong className={liveSaleData?.saleOpen ? 'play-v2-live-status-text' : ''}>{liveSaleData ? (liveSaleData.saleOpen ? 'OPEN · LIVE ON TESTNET' : 'CLOSED ON TESTNET') : 'Checking on-chain status…'}</strong></div>
          </div>
          <div className="play-v2-caution"><span>ⓘ</span><p>The cumulative wallet cap and sale status shown above are read from the deployed presale contract. The cap applies across all purchases made by the same wallet. Sale status refreshes automatically with the live contract data.</p></div>
        </div>

        <LivePresalePanel connected={connected} walletAddress={walletAddress} openConnect={openConnect} onSaleDataChange={setLiveSaleData} />
      </section>

      <section className="play-v2-allocation-section">
        <div className="play-v2-section-heading">
          <div><div className="play-v2-section-kicker">02 / TOKENOMICS</div><h2>One supply. Clear allocations.</h2></div>
          <p>$PLAY has a fixed maximum supply of 100 million tokens. The allocations below describe the current plan.</p>
        </div>
        <div className="play-v2-allocation-layout">
          <div className="play-v2-allocation-visual">
            <div className="play-v2-donut"><div><strong>100M</strong><small>PLAY TOTAL</small></div></div>
            <div className="play-v2-allocation-legend">
              <span><i className="sale" /> Presale <b>65%</b></span>
              <span><i className="team" /> Team reserve <b>20%</b></span>
              <span><i className="future" /> Future activities <b>15%</b></span>
            </div>
          </div>
          <div className="play-v2-allocation-cards">
            <article className="sale"><small>65% / SALE</small><strong>65,000,000 PLAY</strong><p>Available for presale purchases.</p></article>
            <article className="team"><small>20% / TEAM RESERVE</small><strong>{formatNumber(TEAM_RESERVE, 0)} PLAY</strong><p>Reserved for the team and project development.</p></article>
            <article className="future"><small>15% / FUTURE ACTIVITIES</small><strong>{formatNumber(FUTURE_RESERVE, 0)} PLAY</strong><p>Reserved for future ASE-PLAY activities and ecosystem development.</p></article>
          </div>
        </div>
      </section>

      <section className="play-v2-claim-release-section">
        <div className="play-v2-section-heading">
          <div><div className="play-v2-section-kicker">03 / BUYER RELEASES</div><h2>Six releases. Opened manually.</h2></div>
          <p>Every buyer follows the same six-part release structure, calculated from their original purchase allocation. ASE-PLAY manually controls when each release gate opens or closes.</p>
        </div>
        <div className="play-v2-claim-release-card">
          <div className="play-v2-claim-release-intro">
            <div className="play-v2-claim-release-big"><strong>50%</strong><span>initial release</span></div>
            <p><b>Release structure:</b> 50% in the initial portion, followed by five additional portions of 10% each. The owner opens each release gate manually; there is no timer or automatic release.</p>
          </div>
          <ClaimTimeline />
          <div className="play-v2-claim-release-rules">
            <div><b>YOU CLAIM MANUALLY</b><span>Connect your wallet and initiate each release yourself. Tokens are not sent automatically.</span></div>
            <div><b>ADMIN-CONTROLLED OPENING</b><span>Claims require the global switch and the individual release switch to be open. Either can be paused.</span></div>
            <div><b>NO EXPIRY</b><span>Missed releases accumulate. Unclaimed PLAY remains in your allocation and can be claimed when both gates are open again.</span></div>
          </div>
        </div>
      </section>


      <section className="play-v2-utility-section">
        <div className="play-v2-section-heading">
          <div><div className="play-v2-section-kicker">04 / THE ASE-PLAY ECOSYSTEM</div><h2>Utility built around the games.</h2></div>
          <p>$PLAY is designed for community participation across the ASE-PLAY ecosystem. These programmes remain proposed until their rules are published.</p>
        </div>
        <div className="play-v2-utility-grid">
          <article><span>01</span><div><small>GAMES & PROGRAMMES</small><h3>Community utility</h3><p>Planned utility across ASE-PLAY games, community programmes and future ecosystem experiences.</p></div></article>
          <article><span>02</span><div><small>NFT EXPERIENCES</small><h3>Holder benefits</h3><p>Proposed discounts on eligible ASE-PLAY NFT experiences, with qualification and discount details to be published.</p></div></article>
          <article><span>03</span><div><small>COMMUNITY POOLS</small><h3>Weekly programmes</h3><p>Potential weekly community pools and early access initiatives, subject to published eligibility and programme rules.</p></div></article>
        </div>
      </section>

      <section className="play-v2-faq-section">
        <div className="play-v2-section-heading">
          <div><div className="play-v2-section-kicker">05 / GOOD TO KNOW</div><h2>Questions, answered.</h2></div>
          <p>Key details about buying, claiming and the planned launch.</p>
        </div>
        <PresaleFaq />
      </section>

      <section className="play-v2-contract-footer">
        <div><small>ON-CHAIN REFERENCE</small><strong>$PLAY TOKEN CONTRACT</strong><span>{hasToken ? TOKEN_ADDRESS : 'Contract address will appear here after configuration.'}</span></div>
        <div className="play-v2-contract-actions">
          {hasToken ? <a href={tokenExplorerUrl} target="_blank" rel="noreferrer">VIEW ON ASENTUM EXPLORER ↗</a> : null}
          <button type="button" onClick={copyTokenAddress} disabled={!hasToken}>{copied ? 'COPIED' : 'COPY ADDRESS'}</button>
        </div>
      </section>

      <footer className="play-presale-footer play-v2-footer">
        <span>ASE-PLAY · THE HOME OF GAMING ON ASENTUM</span>
        <button type="button" onClick={onBack}>← BACK TO ASE-PLAY</button>
        <p>$PLAY is a proposed community utility token, separate from native ASE. Digital assets involve risk. Only use the official ASE-PLAY presale interface and verify the contract address before confirming a transaction. Digital assets involve risk.</p>
      </footer>
    </div>
  );
}
