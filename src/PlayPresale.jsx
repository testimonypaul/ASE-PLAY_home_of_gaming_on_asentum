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
const TOKEN_ADDRESS = String(import.meta.env.VITE_PLAY_TOKEN_ADDRESS || 'ase1uwxr3d857ud0rw94x4e7gju0lz8sagraqkzgsx').trim();
const TOKEN_PRICE_ASE = '0.005';
const SALE_ALLOCATION = 65000000;
const TOKEN_SUPPLY = 100000000;
const TEAM_RESERVE = 20000000;
const FUTURE_RESERVE = 15000000;
const BUY_FEE_RATE = 0.08;
const TARGET_LAUNCH_RATIO_ASE = 0.0075;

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

function formatNumber(value, maximumFractionDigits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('en-US', { maximumFractionDigits });
}

function ClaimTimeline() {
  const releases = [
    { label: 'At claim opening', amount: '50%', detail: 'Initial release · available 30 minutes after the recorded public launch' },
    { label: 'Week 1', amount: '10%', detail: '7 days after launch' },
    { label: 'Week 2', amount: '10%', detail: '14 days after launch' },
    { label: 'Week 3', amount: '10%', detail: '21 days after launch' },
    { label: 'Week 4', amount: '10%', detail: '28 days after launch' },
    { label: 'Week 5', amount: '10%', detail: '35 days after launch · final release' },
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
      q: 'When do I receive my PLAY?',
      a: 'PLAY is not released immediately at purchase. Once the public token and market launch is recorded, 50% becomes eligible 30 minutes later. The remaining 50% unlocks in five weekly 10% portions. You initiate each claim from your connected wallet when the release is open.'
    },
    {
      q: 'Can I claim as soon as a release matures?',
      a: 'A release must be mature, the global claims switch must be open, and that individual release must also be opened by the ASE-PLAY admin. The on-chain claim manager checks all three conditions.'
    },
    {
      q: 'What if I miss a weekly claim?',
      a: 'It stays available. Matured, unclaimed portions accumulate; they do not expire. You can claim them later when claims are open.'
    },
    {
      q: 'How is the 8% purchase fee calculated?',
      a: 'The 8% fee is added on top of the ASE amount you choose to spend on PLAY. It is not deducted from your intended purchase amount. The checkout will show the purchase value, fee and total ASE due separately.'
    },
    {
      q: 'Does 0.0075 ASE guarantee the launch market price?',
      a: 'No. It is an intended initial liquidity ratio, not a guaranteed market price or return. The pool ratio is determined by the PLAY and ASE amounts initially supplied, and market trading can move the price.'
    },
    {
      q: 'What happens to unsold presale tokens?',
      a: 'After the sale, 50% of the unsold portion of the 65 million PLAY sale allocation is intended for the published burn address. The other 50% is reserved for liquidity. The final amounts depend on how much of the sale allocation is purchased.'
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

export default function PlayPresale({ connected = false, walletAddress = '', openConnect = () => {}, onBack = () => {} }) {
  const [aseAmount, setAseAmount] = useState('10');
  const [copied, setCopied] = useState(false);
  const purchaseAmount = Math.max(0, Number(aseAmount) || 0);
  const feeAmount = purchaseAmount * BUY_FEE_RATE;
  const totalDue = purchaseAmount + feeAmount;
  const estimatedTokens = purchaseAmount / Number(TOKEN_PRICE_ASE);
  const hasToken = Boolean(TOKEN_ADDRESS);
  const tokenExplorerUrl = 'https://explorer.asentum.com/address/' + TOKEN_ADDRESS;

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
          <h1>The next chapter<br /><span>has a token.</span></h1>
          <p>$PLAY is a proposed community utility token for ASE-PLAY games, NFT experiences and future programmes on Asentum. It is separate from ASE, the network's native asset.</p>
          <div className="play-v2-hero-tags">
            <span>ASENTUM ARC-20</span><span>FIXED SUPPLY</span><span>ASE-PLAY ECOSYSTEM</span>
          </div>
        </div>
        <div className="play-presale-head-status"><span className="play-presale-status-dot" /> PRESALE PREPARATION</div>
      </header>

      <section className="play-v2-stat-strip" aria-label="$PLAY at a glance">
        <article><small>MAXIMUM SUPPLY</small><strong>{formatNumber(TOKEN_SUPPLY, 0)} <em>PLAY</em></strong><span>Fixed supply</span></article>
        <article><small>PRESALE PRICE</small><strong>0.005 <em>ASE</em></strong><span>Per PLAY</span></article>
        <article><small>SALE ALLOCATION</small><strong>{formatNumber(SALE_ALLOCATION / 1000000, 0)}M <em>PLAY</em></strong><span>Maximum sale inventory</span></article>
        <article><small>ADDITIONAL FEE</small><strong>8<em>%</em></strong><span>Added on top of purchase</span></article>
      </section>

      <section className="play-v2-sale-grid" aria-label="Presale details and calculator">
        <div className="play-v2-sale-panel">
          <div className="play-v2-section-kicker">01 / THE PRESALE</div>
          <h2>Get ready for $PLAY.</h2>
          <p className="play-v2-section-lead">Choose how much ASE you want to put toward PLAY. The 8% purchase fee is added separately, so your full chosen amount goes toward your token allocation.</p>
          <div className="play-v2-price-highlight">
            <div><small>FIXED PRESALE PRICE</small><strong>0.005 <em>ASE</em></strong><span>for 1 PLAY</span></div>
            <div className="play-v2-price-badge">8% fee<br/><b>on top</b></div>
          </div>
          <div className="play-v2-sale-facts">
            <div><span>Payment asset</span><strong>Native ASE</strong></div>
            <div><span>Sale allocation</span><strong>Up to {formatNumber(SALE_ALLOCATION, 0)} PLAY</strong></div>
            <div><span>Wallet purchase limit</span><strong>Cumulative limit applies</strong></div>
            <div><span>Sale opening</span><strong>Date to be announced</strong></div>
          </div>
          <div className="play-v2-caution"><span>ⓘ</span><p>Your wallet's purchase limit is cumulative across transactions, not reset each time you buy. The final wallet cap and sale dates will be published with the verified sale contract.</p></div>
        </div>

        <aside className="play-v2-buy-panel">
          <div className="play-v2-buy-header"><div><small>ESTIMATOR · PREVIEW</small><h2>Calculate your purchase</h2></div><span className="play-v2-preview-pill">NOT OPEN</span></div>
          <label htmlFor="play-presale-ase">ASE amount going toward PLAY</label>
          <div className="play-v2-amount-input">
            <input id="play-presale-ase" type="number" min="0" step="0.000001" inputMode="decimal" value={aseAmount} onChange={(event) => setAseAmount(event.target.value)} />
            <strong>ASE</strong>
          </div>
          <div className="play-v2-amount-chips">
            {['10', '25', '50', '100'].map((value) => <button type="button" key={value} className={aseAmount === value ? 'active' : ''} onClick={() => setAseAmount(value)}>{value} ASE</button>)}
          </div>
          <div className="play-v2-estimate-lines">
            <div><span>PLAY purchase value</span><strong>{formatNumber(purchaseAmount, 6)} ASE</strong></div>
            <div><span>Additional 8% fee</span><strong>+ {formatNumber(feeAmount, 6)} ASE</strong></div>
            <div className="play-v2-estimate-total"><span>Total ASE required</span><strong>{formatNumber(totalDue, 6)} ASE</strong></div>
          </div>
          <div className="play-v2-token-estimate"><span>Estimated PLAY allocation</span><strong>{formatNumber(estimatedTokens, 4)} <em>PLAY</em></strong></div>
          <div className="play-v2-connected-wallet">
            <span className={connected ? 'connected' : ''} />
            <div><strong>{connected ? 'WALLET CONNECTED' : 'WALLET NOT CONNECTED'}</strong><small>{connected ? <WalletAddress address={walletAddress} /> : 'Connect your Asentum wallet when the sale opens.'}</small></div>
          </div>
          {!connected ? <button type="button" className="play-v2-connect-button" onClick={openConnect}>CONNECT ASENTUM WALLET</button> : <button type="button" className="play-v2-disabled-button" disabled title="Purchases are not enabled until the presale contract is deployed and verified">PRESALE NOT OPEN YET</button>}
          <small className="play-v2-buy-footnote">This calculator is an estimate only. No ASE is collected and no PLAY is sold from this preview.</small>
        </aside>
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
            <article className="sale"><small>65% / SALE</small><strong>65,000,000 PLAY</strong><p>Available for presale purchases. Unsold tokens are split after the sale closes: half to the published burn address and half reserved for liquidity.</p></article>
            <article className="team"><small>20% / TEAM RESERVE</small><strong>{formatNumber(TEAM_RESERVE, 0)} PLAY</strong><p>Reserved for the team and project development. The exact amount, if any, assigned to liquidity will be disclosed separately before launch.</p></article>
            <article className="future"><small>15% / FUTURE ACTIVITIES</small><strong>{formatNumber(FUTURE_RESERVE, 0)} PLAY</strong><p>Planned to be locked through AseLock at public token and market launch, with the full reserve unlocking after six months.</p></article>
          </div>
        </div>
      </section>

      <section className="play-v2-vesting-section">
        <div className="play-v2-section-heading">
          <div><div className="play-v2-section-kicker">03 / BUYER RELEASES</div><h2>Your PLAY unlocks in six steps.</h2></div>
          <p>Every buyer follows the same release schedule, calculated from their original purchase allocation.</p>
        </div>
        <div className="play-v2-vesting-card">
          <div className="play-v2-vesting-intro">
            <div className="play-v2-vesting-big"><strong>50%</strong><span>initial release</span></div>
            <p><b>First claim:</b> 30 minutes after the public token and market launch is recorded. The remaining 50% releases as five weekly portions of 10% each.</p>
          </div>
          <ClaimTimeline />
          <div className="play-v2-vesting-rules">
            <div><b>YOU CLAIM MANUALLY</b><span>Connect your wallet and initiate each release yourself. Tokens are not sent automatically.</span></div>
            <div><b>ADMIN-CONTROLLED OPENING</b><span>Claims require the global switch and the individual release switch to be open. Either can be paused.</span></div>
            <div><b>NO EXPIRY</b><span>Missed releases accumulate. Matured, unclaimed PLAY remains available for later claiming.</span></div>
          </div>
        </div>
      </section>

      <section className="play-v2-liquidity-section">
        <div className="play-v2-section-heading">
          <div><div className="play-v2-section-kicker">04 / LAUNCH & LIQUIDITY</div><h2>How the market pool is priced.</h2></div>
          <p>The opening ratio comes from the PLAY and ASE amounts placed into the initial pool. It is not a guaranteed market price.</p>
        </div>
        <div className="play-v2-liquidity-grid">
          <article className="play-v2-liquidity-target">
            <small>INTENDED INITIAL LIQUIDITY RATIO</small>
            <strong>{formatNumber(TARGET_LAUNCH_RATIO_ASE, 4)} <em>ASE</em></strong>
            <span>per PLAY · {(TARGET_LAUNCH_RATIO_ASE / Number(TOKEN_PRICE_ASE)).toFixed(1)}× the presale price as a target ratio, not a guaranteed price or return.</span>
            <div className="play-v2-pool-examples">
              <div><b>15,000,000 PLAY</b><span>+</span><b>112,500 ASE</b></div>
              <div><b>5,000,000 PLAY</b><span>+</span><b>37,500 ASE</b></div>
            </div>
          </article>
          <article className="play-v2-unsold-card">
            <small>UNSOLD SALE TOKENS · EXAMPLE</small>
            <h3>If 55M of the 65M sale allocation sells…</h3>
            <div className="play-v2-unsold-total"><strong>10,000,000 PLAY</strong><span>unsold</span></div>
            <div className="play-v2-unsold-split">
              <div><b>5M PLAY</b><span>50% to burn address</span></div>
              <div><b>5M PLAY</b><span>50% reserved for liquidity</span></div>
            </div>
            <p>The 5M liquidity portion pairs with 37,500 ASE at the intended 0.0075 ASE ratio. The pool is created through AseDex; any LP lock details will be published separately. Actual amounts depend on final sale results and funded liquidity.</p>
          </article>
        </div>
        <div className="play-v2-liquidity-note"><b>Price clarity:</b> the 0.005 ASE presale price is a fixed sale term. The 0.0075 ASE figure is a planned starting pool ratio. Once trading begins, market buys and sells can move the price up or down.</div>
      </section>

      <section className="play-v2-utility-section">
        <div className="play-v2-section-heading">
          <div><div className="play-v2-section-kicker">05 / THE ASE-PLAY ECOSYSTEM</div><h2>Utility built around the games.</h2></div>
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
          <div><div className="play-v2-section-kicker">06 / GOOD TO KNOW</div><h2>Questions, answered.</h2></div>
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
        <p>$PLAY is a proposed community utility token, separate from native ASE. Digital assets involve risk. The presale is not open in this preview. Review the final sale terms, wallet limits, contract addresses and programme rules before participating. No market price or return is guaranteed.</p>
      </footer>
    </div>
  );
}
