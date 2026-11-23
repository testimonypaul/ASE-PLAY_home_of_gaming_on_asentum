import React, { useEffect, useMemo, useState } from 'react';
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
const SALE_ALLOCATION = String(import.meta.env.VITE_PLAY_PRESALE_ALLOCATION || '').trim();

function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function countdownTo(value, now) {
  const target = value ? new Date(value).getTime() : NaN;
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

export default function PlayPresale({ connected = false, walletAddress = '', openConnect = () => {}, onBack = () => {} }) {
  const now = useClock();
  const countdown = useMemo(() => countdownTo(PRESALE_START, now), [now]);
  const endCountdown = useMemo(() => countdownTo(PRESALE_END, now), [now]);
  const [aseAmount, setAseAmount] = useState('10');
  const numericPrice = Number(TOKEN_PRICE_ASE);
  const numericAmount = Number(aseAmount);
  const estimatedTokens = Number.isFinite(numericPrice) && numericPrice > 0 && Number.isFinite(numericAmount) && numericAmount > 0
    ? (numericAmount / numericPrice).toLocaleString(undefined, { maximumFractionDigits: 4 })
    : '—';
  const hasToken = Boolean(TOKEN_ADDRESS);
  const hasSale = Boolean(PRESALE_ADDRESS);

  return (
    <div className="play-presale-page">
      <div className="play-presale-page-glow" aria-hidden="true" />
      <header className="play-presale-page-head" aria-label="$PLAY token introduction">
        <div>
          <div className="play-presale-kicker"><i /> ASE-PLAY / TOKEN 001</div>
          <h1>The next chapter<br /><span>has a token.</span></h1>
          <p>$PLAY is a proposed community utility token for ASE-PLAY games, NFT experiences and future programmes on Asentum. It is separate from ASE, the network's native asset.</p>
        </div>
        <div className="play-presale-head-status"><span className="play-presale-status-dot" /> PRESALE SETUP PREVIEW</div>
      </header>

      <section className="play-presale-countdown-panel" aria-label="Presale countdown">
        <div>
          <small>{countdown ? (countdown.reached ? 'SCHEDULED START' : 'COUNTDOWN TO PRESALE') : 'PRESALE SCHEDULE'}</small>
          <strong>{countdown ? (countdown.reached ? 'Awaiting activation' : 'The launch window') : 'Date & time TBA'}</strong>
          <span>We will publish the exact opening time and sale terms before purchases are enabled.</span>
        </div>
        <TimeDigits countdown={countdown} />
      </section>

      <div className="play-presale-metrics">
        <article><small>TOKEN PRICE</small><strong>{TOKEN_PRICE_ASE ? `${TOKEN_PRICE_ASE} ASE` : 'TBA'}</strong><span>Final sale price to be published</span></article>
        <article><small>SALE INVENTORY LEFT</small><strong>—</strong><span>Will be read from the presale contract</span></article>
        <article><small>NETWORK</small><strong>Asentum</strong><span>Current integration environment: testnet</span></article>
      </div>

      <div className="play-presale-main-grid">
        <section className="play-presale-overview">
          <div className="play-presale-token-card">
            <div className="play-presale-token-card-top"><span>ASE-PLAY NATIVE UTILITY</span><PlayTokenWordmark className="play-token-wordmark-card-top" /></div>
            <div className="play-presale-token-mark" aria-hidden="true">
              <i className="play-presale-token-orbit play-presale-token-orbit-one" />
              <i className="play-presale-token-orbit play-presale-token-orbit-two" />
              <i className="play-presale-token-orbit play-presale-token-orbit-three" />
              <div className="play-presale-token-core"><PlayTokenWordmark className="play-token-wordmark-emblem" /></div>
            </div>
            <div className="play-presale-token-card-bottom"><div><small>ASSET</small><strong>$PLAY TOKEN</strong></div><span>BUILT ON ASENTUM</span></div>
          </div>
          <div className="play-presale-contract-grid">
            <div><small>TOKEN CONTRACT</small><strong>{hasToken ? 'ADDRESS CONFIGURED' : 'NOT CONNECTED'}</strong><span>{hasToken ? <a href={`https://explorer.asentum.com/address/${TOKEN_ADDRESS}`} target="_blank" rel="noreferrer">View on explorer ↗</a> : 'Will appear after token creation'}</span></div>
            <div><small>PRESALE CONTRACT</small><strong>{hasSale ? 'ADDRESS CONFIGURED' : 'NOT DEPLOYED'}</strong><span>{hasSale ? <a href={`https://explorer.asentum.com/address/${PRESALE_ADDRESS}`} target="_blank" rel="noreferrer">View on explorer ↗</a> : 'Purchase contract is not live'}</span></div>
            <div><small>SALE ALLOCATION</small><strong>{SALE_ALLOCATION ? `${Number(SALE_ALLOCATION).toLocaleString()} PLAY` : 'TO BE SET'}</strong><span>Remaining supply requires a live on-chain inventory read</span></div>
            <div><small>SALE CLOSES</small><strong>{PRESALE_END ? new Date(PRESALE_END).toLocaleString() : 'TBA'}</strong><span>{endCountdown?.reached ? 'Scheduled end time reached' : 'Final end time to be announced'}</span></div>
          </div>
          <div className="play-presale-note"><span>ON-CHAIN TRANSPARENCY</span><p>Once deployed, the presale page will read the token supply, sale inventory and completed purchases from Asentum. No remaining-supply figure will be estimated or manually typed into the live page.</p></div>
        </section>

        <aside className="play-presale-buy-card">
          <div className="play-presale-buy-top"><small>EARLY ACCESS</small><span>ASE PAYMENT · PLANNED</span></div>
          <h2>Get $PLAY</h2>
          <p>The purchase panel is being prepared. No payment can be sent from this preview.</p>
          <label htmlFor="play-presale-ase">YOU PAY</label>
          <div className="play-presale-amount-input"><input id="play-presale-ase" type="number" min="0" step="0.01" inputMode="decimal" value={aseAmount} onChange={(event) => setAseAmount(event.target.value)} /><strong>ASE</strong></div>
          <div className="play-presale-estimate"><span>Estimated $PLAY</span><strong>{estimatedTokens}</strong></div>
          <div className="play-presale-wallet-state">
            <span className={connected ? 'is-connected' : ''} />
            <div><strong>{connected ? 'WALLET CONNECTED' : 'WALLET NOT CONNECTED'}</strong><small>{connected ? <WalletAddress address={walletAddress} /> : 'Connect your Asentum wallet to view your address'}</small></div>
          </div>
          {!connected ? (
            <button type="button" className="play-presale-connect" onClick={openConnect}>CONNECT ASENTUM WALLET</button>
          ) : (
            <button type="button" className="play-presale-buy-disabled" disabled title="Purchases are disabled until the sale contract is deployed and verified">PRESALE NOT OPEN</button>
          )}
          <small className="play-presale-disabled-reason">Buy will activate only after the token, sale contract, inventory and published sale terms are verified on-chain.</small>
          <div className="play-presale-secure"><span>◈</span> Native Asentum wallet signing · No seed phrase requested</div>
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
        <p>Preview only. $PLAY purchases are not enabled. Token details, sale terms and eligibility rules are subject to final publication. Digital assets carry risk; do not participate until you have reviewed the final terms.</p>
      </footer>
    </div>
  );
}
