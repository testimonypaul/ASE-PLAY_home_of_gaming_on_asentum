import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AsentumProvider, ConnectButton, useAsentum, useBalance, useContract, useWallet } from '@asentum/connect';
import { AseVaultWalletProvider, WalletChooser, shortAddress, useAseVault } from './aseVault.jsx';

// Wormhole City is shown as a concept preview until gameplay is ready for release.

// Set VITE_ASEBET_CONTRACT_ADDRESS to the contract you deployed from contracts/ase-flip.js.
const CONTRACT_ADDRESS = String(import.meta.env.VITE_ASEBET_CONTRACT_ADDRESS || '').trim();
const EXPLORER_BASE = 'https://explorer.asentum.com';
const WEI_PER_ASE = 10n ** 18n;
const PENDING_STORAGE_KEY = 'aseflip:v3:pending-round';
const STATS_STORAGE_KEY = 'aseflip:v3:player-stats';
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


function pageFromPath(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === '/casino') return 'casino';
  if (path === '/casino/group/aseflip') return 'aseflip';
  if (path === '/casino/game/wormhole-city') return 'wormhole';
  return 'lobby';
}

const PAGE_PATHS = {
  lobby: '/',
  casino: '/casino',
  aseflip: '/casino/group/aseflip',
  wormhole: '/casino/game/wormhole-city',
};

const SUPPORT_LINKS = {
  telegram: 'https://t.me/Pcaofweb3',
  x: 'https://x.com/Paul_cryptz',
};

function SupportLinks({ compact = false }) {
  return (
    <div className={`asecasino-social-row ${compact ? 'compact' : ''}`}>
      <a className="asecasino-social-link" href={SUPPORT_LINKS.telegram} target="_blank" rel="noopener noreferrer" aria-label="Contact the developer on Telegram" title="Telegram">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" /></svg>
        <span>Telegram</span>
      </a>
      <a className="asecasino-social-link" href={SUPPORT_LINKS.x} target="_blank" rel="noopener noreferrer" aria-label="Contact the developer on X" title="X">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
        <span>X</span>
      </a>
    </div>
  );
}

function AseCasinoLobby({ page, onNavigate, playerStats, pending }) {
  const [search, setSearch] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => { try { return window.localStorage.getItem('asecasino:sidebar-collapsed') === 'true'; } catch { return false; } });
  const [utilityPanel, setUtilityPanel] = useState('');
  useEffect(() => { try { window.localStorage.setItem('asecasino:sidebar-collapsed', String(sidebarCollapsed)); } catch { /* local preference only */ } }, [sidebarCollapsed]);
  const searchRef = useRef(null);
  useEffect(() => {
    const handleSlashShortcut = (event) => {
      const target = event.target;
      const editing = target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (event.key === '/' && !editing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleSlashShortcut);
    return () => window.removeEventListener('keydown', handleSlashShortcut);
  }, []);
  const games = [
    {
      id: 'aseflip',
      title: 'ASE Flip',
      status: 'AVAILABLE',
      type: 'ASENTUM ORIGINAL',
      description: 'A quick native-ASE flip game. Choose your stake and target multiplier, then follow the on-chain round flow.',
      action: 'Play now',
      tags: ['Native ASE', 'Testnet'],
    },
    {
      id: 'wormhole',
      title: 'Wormhole City',
      status: 'IN DEVELOPMENT',
      type: 'UPCOMING ORIGINAL',
      description: 'A city-swallowing adventure with growing wormholes, rival holes, and a colourful 3D city. Gameplay is still in development; this is a concept preview only.',
      action: 'View preview',
      tags: ['Concept preview', 'Coming soon'],
    },
  ];
  const query = search.trim().toLowerCase();
  const filteredGames = games.filter((game) => `${game.title} ${game.type} ${game.description} ${game.tags.join(' ')}`.toLowerCase().includes(query));

  return (
    <div className={`asecasino-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`asecasino-sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`} aria-label="AseCasino navigation">
        <div className="asecasino-sidebar-top">
          <div className="asecasino-sidebar-caption">PLATFORM</div>
          <button type="button" className="asecasino-sidebar-toggle" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? 'Expand platform sidebar' : 'Collapse platform sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{sidebarCollapsed ? '»' : '«'}</button>
        </div>
        <div className="asecasino-nav-group">
          <button type="button" title="Lobby" className={`asecasino-nav-item ${page === 'lobby' ? 'is-active' : ''}`} onClick={() => onNavigate('lobby')}>
            <span aria-hidden="true">⌂</span><span>Lobby</span>
          </button>
          <button type="button" title="All games" className={`asecasino-nav-item ${page === 'casino' ? 'is-active' : ''}`} onClick={() => onNavigate('casino')}>
            <span aria-hidden="true">▦</span><span>All games</span>
          </button>
        </div>
        <div className="asecasino-sidebar-caption">ASECASINO ORIGINALS</div>
        <div className="asecasino-nav-group">
          <button type="button" title="ASE Flip" className="asecasino-nav-item" onClick={() => onNavigate('aseflip')}>
            <span className="asecasino-nav-emoji" aria-hidden="true">🪙</span><span>ASE Flip</span><span className="asecasino-nav-dot" />
          </button>
          <button type="button" title="Wormhole City preview" className="asecasino-nav-item" onClick={() => onNavigate('wormhole')}>
            <span className="asecasino-nav-emoji" aria-hidden="true">🕳️</span><span>Wormhole City</span><span className="asecasino-nav-soon">PREVIEW</span>
          </button>
        </div>
        <div className="asecasino-sidebar-caption asecasino-support-caption">DISCOVER & SUPPORT</div>
        <div className="asecasino-nav-group asecasino-support-nav">
          <button type="button" title="Sponsorships" className="asecasino-nav-item" onClick={() => setUtilityPanel('sponsorships')}><span aria-hidden="true">✦</span><span>Sponsorships</span></button>
          <button type="button" title="Responsible Gambling" className="asecasino-nav-item" onClick={() => setUtilityPanel('responsible')}><span aria-hidden="true">🛡</span><span>Responsible Gambling</span></button>
          <button type="button" title="Live Support" className="asecasino-nav-item" onClick={() => setUtilityPanel('support')}><span aria-hidden="true">◉</span><span>Live Support</span></button>
        </div>
        <div className="asecasino-language-item" title="Current language: English"><span aria-hidden="true">文</span><span>Language: English</span></div>
        <SupportLinks compact />
        <div className="asecasino-sidebar-foot">
          <span className="asecasino-network-dot" />
          <div><strong>Asentum Testnet</strong><small>Development environment</small></div>
        </div>
      </aside>

      <main className="asecasino-content">
        <div className="asecasino-page-heading">
          <div>
            <div className="asecasino-eyebrow">THE FIRST CASINO PLATFORM ON ASENTUM CHAIN</div>
            <h2>{page === 'casino' ? 'Explore the casino' : 'Welcome to AseCasino'}</h2>
            <p>{page === 'casino' ? 'Browse games available now and discover what is coming next.' : 'A casino-style home for original games built around the Asentum ecosystem.'}</p>
          </div>
          <label className="asecasino-search">
            <span aria-hidden="true">⌕</span>
            <input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} type="search" placeholder="Search games" aria-label="Search games" />
            <kbd>/</kbd>
          </label>
        </div>

        {pending && (
          <div className="asecasino-pending-banner">
            <span aria-hidden="true">⚠</span>
            <div><strong>You have an unfinished ASE Flip round.</strong><p>Return to the game to continue the round or claim a refund if it is eligible.</p></div>
            <button type="button" onClick={() => onNavigate('aseflip')}>Continue round <span aria-hidden="true">↗</span></button>
          </div>
        )}

        {page === 'lobby' && (
          <>
          <section className="asecasino-hero" aria-label="Featured game">
            <div className="asecasino-hero-glow" aria-hidden="true" />
            <div className="asecasino-hero-copy">
              <div className="asecasino-hero-label"><span /> ASECASINO ORIGINALS <span className="asecasino-testnet-pill">TESTNET</span></div>
              <h3>Your next game<br /><em>starts here.</em></h3>
              <p>AseCasino is building the first casino platform on Asentum Chain, starting with our native ASE Flip game and a growing partner catalogue.</p>
              <div className="asecasino-hero-actions">
                <button type="button" className="asecasino-primary-button" onClick={() => onNavigate('aseflip')}>Play ASE Flip <span aria-hidden="true">→</span></button>
                <button type="button" className="asecasino-secondary-button" onClick={() => onNavigate('casino')}>Explore games</button>
              </div>
            </div>
            <div className="asecasino-hero-art" aria-hidden="true">
              <img className="asecasino-hero-logo" src="/asecasino-logo-full.png" alt="" />
              <div className="asecasino-art-label">NATIVE ASE <span>×</span> ASENTUM</div>
            </div>
          </section>

          <section className="asecasino-overview" aria-label="Platform overview">
            <div className="asecasino-overview-item"><span className="asecasino-overview-icon">▦</span><div><small>AVAILABLE NOW</small><strong>01 <span>game</span></strong></div></div>
            <div className="asecasino-overview-item"><span className="asecasino-overview-icon violet">✧</span><div><small>IN DEVELOPMENT</small><strong>01 <span>game</span></strong></div></div>
            <div className="asecasino-overview-item"><span className="asecasino-overview-icon green">⌁</span><div><small>NETWORK</small><strong>Asentum <span>Testnet</span></strong></div></div>
          </section>
          </>
        )}

        <section className="asecasino-games-section" aria-labelledby="asecasino-games-title">
          <div className="asecasino-section-heading"><div><div className="asecasino-eyebrow">{page === 'casino' ? 'GAME CATALOGUE' : 'PICK YOUR GAME'}</div><h3 id="asecasino-games-title">{page === 'casino' ? 'All Games' : 'AseCasino Originals'}</h3></div><span>{filteredGames.length} {filteredGames.length === 1 ? 'game' : 'games'}</span></div>
          <div className="asecasino-game-grid">
            {filteredGames.map((game) => (
              <button key={game.id} type="button" className={`asecasino-game-card ${game.id === 'wormhole' ? 'wormhole-card' : 'flip-card'}`} onClick={() => onNavigate(game.id === 'aseflip' ? 'aseflip' : 'wormhole')}>
                <div className={`asecasino-game-art ${game.id === 'wormhole' ? 'wormhole-art' : 'flip-art'}`} aria-hidden="true">
                  {game.id === 'aseflip' ? (
                    <><div className="asecasino-card-coin"><span>A</span></div><div className="asecasino-card-orbit" /><div className="asecasino-card-spark">✦</div><div className="asecasino-card-spark second">✧</div></>
                  ) : (
                    <><div className="asecasino-city-grid" /><div className="asecasino-city-block block-a" /><div className="asecasino-city-block block-b" /><div className="asecasino-city-block block-c" /><div className="asecasino-mini-wormhole"><span /></div></>
                  )}
                  <span className={`asecasino-status-badge ${game.id === 'aseflip' ? 'badge-live' : 'badge-soon'}`}>{game.status}</span>
                </div>
                <div className="asecasino-game-info">
                  <div className="asecasino-game-title-row"><div><small>{game.type}</small><h4>{game.title}</h4></div><span className="asecasino-card-arrow">↗</span></div>
                  <p>{game.description}</p>
                  <div className="asecasino-game-footer"><div className="asecasino-tags">{game.tags.map((tag) => <span key={tag}>{tag}</span>)}</div><strong>{game.action} <span aria-hidden="true">→</span></strong></div>
                </div>
              </button>
            ))}
          </div>
          {filteredGames.length === 0 && <div className="asecasino-empty-search">No games match “{search}”. Try another search.</div>}
        </section>

        {page === 'lobby' && (
          <>
          <section className="asecasino-player-strip" aria-label="Your local ASE Flip stats">
            <div><div className="asecasino-eyebrow">YOUR PLAYER SNAPSHOT</div><h3>Your journey so far</h3><p>ASE Flip stats saved in this browser — not a live platform-wide leaderboard.</p></div>
            <div className="asecasino-player-stat"><small>WINS</small><strong>{playerStats.wins}</strong></div>
            <div className="asecasino-player-stat"><small>LOSSES</small><strong>{playerStats.losses}</strong></div>
            <div className="asecasino-player-stat"><small>BEST STREAK</small><strong>{playerStats.bestStreak} <span>🔥</span></strong></div>
          </section>

          <div className="asecasino-lobby-note"><span aria-hidden="true">ⓘ</span> AseCasino is currently on Asentum testnet. ASE Flip is available; Wormhole City is a concept preview and remains in development.</div> 
          </>
        )}
      </main>
      {utilityPanel && (
        <div className="asecasino-utility-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setUtilityPanel(''); }}>
          <section className="asecasino-utility-dialog" role="dialog" aria-modal="true" aria-labelledby="asecasino-utility-title">
            <button type="button" className="asecasino-utility-close" onClick={() => setUtilityPanel('')} aria-label="Close panel">×</button>
            {utilityPanel === 'sponsorships' ? <>
              <div className="asecasino-eyebrow">PARTNER WITH ASECASINO</div>
              <h3 id="asecasino-utility-title">Sponsorships & game partners</h3>
              <p>We welcome conversations with game studios, ecosystem projects, brands and creators who want to reach the Asentum community.</p>
              <div className="asecasino-utility-callout"><strong>Partner options</strong><span>Featured placement · Sponsored campaigns · Game listings · Referral or revenue-share deals</span></div>
              <p className="asecasino-utility-small">Before a third-party game goes live, we will confirm the provider's permission, integration method, payout responsibilities, analytics, local availability and commercial terms.</p>
            </> : utilityPanel === 'responsible' ? <>
              <div className="asecasino-eyebrow">PLAY WITH CARE</div>
              <h3 id="asecasino-utility-title">Responsible gambling</h3>
              <p>Games should be entertainment, not a way to make money or recover losses.</p>
              <ul><li>Only play where it is legal and you meet the local age requirement.</li><li>Set a limit before you start, take breaks, and never chase losses.</li><li>Never use money you need for food, school, rent or bills.</li><li>Stop if play stops feeling fun or you feel pressured to continue.</li></ul>
              <p className="asecasino-utility-small">ASE Flip is currently marked as a testnet game. Wormhole City is an in-development concept preview, not playable yet. Third-party games will need their own clear rules and availability disclosures.</p>
            </> : <>
              <div className="asecasino-eyebrow">HELP CENTRE</div>
              <h3 id="asecasino-utility-title">Contact & support</h3>
              <p>Questions, bugs or partnership ideas? Message the developer directly on Telegram or X.</p>
              <SupportLinks />
              <div className="asecasino-utility-callout"><strong>Stay safe</strong><span>Never share your seed phrase or private keys with anyone claiming to be support. Real support never needs them. Only trust the links in this panel.</span></div>
            </>}
            <button type="button" className="asecasino-primary-button asecasino-utility-done" onClick={() => setUtilityPanel('')}>Got it</button>
          </section>
        </div>
      )}
    </div>
  );
}

function AseCasinoApp() {
  const client = useAsentum();
  const asentumContract = useContract(CONTRACT_ADDRESS);
  const asentumWallet = useWallet();
  const vault = useAseVault();
  const vaultActive = Boolean(vault.address);
  const connected = vaultActive || asentumWallet.connected;
  const address = vaultActive ? vault.address : asentumWallet.address;
  const [chooserOpen, setChooserOpen] = useState(false);
  const openConnect = () => setChooserOpen(true);
  // Reads always use the public RPC; writes go through whichever wallet is connected.
  const contract = useMemo(
    () => (vaultActive
      ? { view: (...args) => asentumContract.view(...args), call: (method, args, value) => vault.call(CONTRACT_ADDRESS, method, args, value) }
      : asentumContract),
    [vaultActive, asentumContract, vault.call],
  );
  const contractRef = useRef(contract);
  contractRef.current = contract;
  const { balance, refresh } = useBalance(vaultActive ? vault.address : undefined);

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
  const [activePage, setActivePage] = useState(() => pageFromPath(window.location.pathname));
  const [activeGame, setActiveGame] = useState(() => pageFromPath(window.location.pathname) === 'wormhole' ? 'wormhole' : 'flip');
  const [neonTheme, setNeonTheme] = useState(() => window.localStorage.getItem('aseflip:neon') === 'true');
  const [muted, setMuted] = useState(() => window.localStorage.getItem('aseflip:muted') === 'true');
  const [playerStats, setPlayerStats] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem(STATS_STORAGE_KEY)) || { wins: 0, losses: 0, streak: 0, bestStreak: 0 }; }
    catch { return { wins: 0, losses: 0, streak: 0, bestStreak: 0 }; }
  });
  const [musicUrl, setMusicUrl] = useState('');
  const [musicName, setMusicName] = useState('');
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicVolume, setMusicVolume] = useState(0.35);
  const [showConfetti, setShowConfetti] = useState(false);
  const [shakeResult, setShakeResult] = useState(false);
  const musicRef = useRef(null);
  const musicObjectUrlRef = useRef(null);

  const navigateTo = (page) => {
    const target = PAGE_PATHS[page] || '/';
    if (window.location.pathname !== target) window.history.pushState({ asecasinoPage: page }, '', target);
    setActivePage(page);
    if (page === 'wormhole') setActiveGame('wormhole');
    if (page === 'aseflip') setActiveGame('flip');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const handlePopState = () => {
      const page = pageFromPath(window.location.pathname);
      setActivePage(page);
      setActiveGame(page === 'wormhole' ? 'wormhole' : 'flip');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => () => { if (musicObjectUrlRef.current) URL.revokeObjectURL(musicObjectUrlRef.current); }, []);

  const containerRef = useRef(null);
  const [mousePos, setMousePos] = useState({ x: -1000, y: -1000 });
  const [isHovered, setIsHovered] = useState(false);
  const spinTimerRef = useRef(null);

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

  function playOutcomeSound(won) {
    if (muted) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(won ? 660 : 220, ctx.currentTime);
      if (won) osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.28);
      osc.start(); osc.stop(ctx.currentTime + 0.3);
      osc.onended = () => ctx.close();
    } catch (error) { console.debug('Outcome sound unavailable:', error); }
  }

  function finishRound(round, play) {
    stopSpin();
    const roll = Number(play.roll);
    const won = play.won === true;
    const multH = Number(play.multiplierHundredths);
    const shown = shownHundredths(roll, play.winChanceBps, multH);
    setBigText(formatX(shown));
    setCaptionText(`Needed ${(multH / 100).toFixed(2)}x or more · Fee ${formatWei(play.feeWei, 3)} ASE`);
    setLastResult({ won, shown, target: multH, payoutWei: play.payoutWei, feeWei: play.feeWei, stakeWei: play.stakeWei });
    setPlayerStats((previous) => {
      const nextStreak = won ? Math.max(0, previous.streak) + 1 : 0;
      const next = { wins: previous.wins + (won ? 1 : 0), losses: previous.losses + (won ? 0 : 1), streak: nextStreak, bestStreak: Math.max(previous.bestStreak, nextStreak) };
      try { window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    playOutcomeSound(won);
    if (won) {
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 2600);
      if (shown >= 1000) {
        setShakeResult(true);
        setTimeout(() => setShakeResult(false), 900);
      }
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
  const shareLastWin = async () => {
    if (!lastResult?.won) return;
    const shareText = `I just hit ${formatX(lastResult.shown)} on AseFlip! 🎉
Stake: ${formatWei(lastResult.stakeWei ?? 0, 2)} ASE
Play on Asentum Testnet: https://aseflipgame.pages.dev/`;
    const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
    try {
      if (navigator.share) await navigator.share({ title: 'AseFlip win', text: shareText, url: 'https://aseflipgame.pages.dev/' });
      else window.open(shareUrl, '_blank', 'noopener,noreferrer');
    } catch (error) { if (error?.name !== 'AbortError') window.open(shareUrl, '_blank', 'noopener,noreferrer'); }
  };
  const onMusicFile = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (musicObjectUrlRef.current) URL.revokeObjectURL(musicObjectUrlRef.current);
    const url = URL.createObjectURL(file);
    musicObjectUrlRef.current = url;
    setMusicUrl(url); setMusicName(file.name); setMusicPlaying(false);
  };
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
      className={`aseflip-app relative ${neonTheme ? 'aseflip-neon' : ''} ${shakeResult ? 'aseflip-shake' : ''} bg-[#05060f] text-slate-100 font-sans min-h-screen flex flex-col justify-between overflow-hidden selection:bg-indigo-500 selection:text-white`}
    >
      {showConfetti && <div className="aseflip-confetti pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">{Array.from({ length: 42 }, (_, i) => <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.08}s`, animationDuration: `${1.6 + (i % 8) * 0.14}s` }}>✦</span>)}</div>}
      <audio ref={musicRef} src={musicUrl || undefined} loop onPlay={() => setMusicPlaying(true)} onPause={() => setMusicPlaying(false)} />
      <div
        className="pointer-events-none absolute -inset-px transition-opacity duration-300 rounded-3xl"
        style={{ opacity: isHovered ? 1 : 0, background: `radial-gradient(600px circle at ${mousePos.x}px ${mousePos.y}px, rgba(99, 102, 241, 0.08), transparent 80%)` }}
      />

      <header className="asecasino-header relative z-30 border-b border-slate-900/80 bg-[#070914] px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <img src="/asecasino-logo-icon.png" alt="AseCasino logo" width="44" height="47" style={{ height: 44, width: 'auto', flexShrink: 0 }} />
          <div>
            <h1 className="font-black tracking-[0.08em] text-lg text-white leading-none">AseCasino</h1>
            <p className="text-[10px] text-indigo-400 font-semibold tracking-widest uppercase mt-1">Original games on Asentum</p>
          </div>
        </div>
        <div className="flex items-center space-x-2 sm:space-x-3">
          {(activePage !== 'lobby' && activePage !== 'casino') && <button type="button" onClick={() => navigateTo('lobby')} className="rounded-xl border border-slate-700 px-3 py-2 text-[10px] font-extrabold text-slate-200 transition hover:border-cyan-400 hover:text-cyan-200">← Lobby</button>}
          <div className="bg-[#0e1024] border border-slate-800/80 px-3 sm:px-4 py-2 rounded-xl flex items-center space-x-2 text-xs shadow-inner">
            <span className="text-slate-400 hidden sm:inline">Balance:</span>
            <span className="font-extrabold text-cyan-300 font-mono">{formattedWalletBalance} ASE</span>
          </div>
          {!connected && (
            <button
              type="button"
              onClick={openConnect}
              disabled={vault.connecting}
              className="px-5 py-2.5 rounded-xl font-bold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 transition-all shadow-lg shadow-indigo-600/30 text-xs text-white cursor-pointer disabled:opacity-60"
            >
              {vault.connecting ? 'Connecting…' : 'Connect Wallet'}
            </button>
          )}
          {/* Always mounted: the Asentum connect modal lives inside this component, so
              openConnect() does nothing if it is not rendered. Visually hidden until an
              Asentum wallet is connected (then it shows the usual address menu). */}
          <ConnectButton
            className={connected && !vaultActive ? 'px-5 py-2.5 rounded-xl font-bold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 transition-all shadow-lg shadow-indigo-600/30 text-xs text-white cursor-pointer' : undefined}
            style={connected && !vaultActive ? undefined : { position: 'absolute', width: 1, height: 1, padding: 0, overflow: 'hidden', pointerEvents: 'none', color: 'transparent', fontSize: 0 }}
            bg="transparent"
            border="none"
            radius={10}
            text={connected && !vaultActive ? 'Connect Wallet' : '\u200b'}
          />
          {vaultActive && (
            <button
              type="button"
              onClick={() => vault.disconnect()}
              title="AseVault connected — click to disconnect"
              className="px-4 py-2.5 rounded-xl font-bold border border-cyan-500/40 bg-[#0e1024] hover:border-cyan-300 transition-all text-xs text-cyan-200 cursor-pointer"
            >
              AseVault · {shortAddress(vault.address)} · Disconnect
            </button>
          )}
          {!connected && vault.error && <span className="max-w-[220px] text-[10px] text-rose-400">{vault.error}</span>}
        </div>
        {activePage === 'aseflip' && <div className="aseflip-tools flex flex-wrap items-center justify-end gap-2 mt-2 sm:mt-0">
          <button type="button" onClick={() => setNeonTheme((value) => { const next = !value; window.localStorage.setItem('aseflip:neon', String(next)); return next; })} className="rounded-lg border border-slate-700 px-2.5 py-2 text-[10px] font-bold text-slate-300 hover:border-cyan-400" title="Switch theme">{neonTheme ? '🌙 Dark' : '✨ Neon'}</button>
          <button type="button" onClick={() => setMuted((value) => { const next = !value; window.localStorage.setItem('aseflip:muted', String(next)); return next; })} className="rounded-lg border border-slate-700 px-2.5 py-2 text-[10px] font-bold text-slate-300 hover:border-cyan-400" title="Toggle result sounds">{muted ? '🔇 Muted' : '🔊 Sound'}</button>
          <label className="rounded-lg border border-slate-700 px-2.5 py-2 text-[10px] font-bold text-slate-300 hover:border-cyan-400 cursor-pointer">♫ Add music<input type="file" accept="audio/*" className="hidden" onChange={onMusicFile} /></label>
          {musicUrl && <button type="button" onClick={() => { const audio = musicRef.current; if (!audio) return; if (audio.paused) { audio.volume = musicVolume; audio.play().catch(() => {}); } else audio.pause(); }} className="rounded-lg border border-slate-700 px-2.5 py-2 text-[10px] font-bold text-cyan-200">{musicPlaying ? 'Pause music' : 'Play music'}</button>}
        </div>}
      </header>

      {activePage === 'wormhole' ? (
        <main className="relative z-10 mx-auto flex w-[calc(100%-2rem)] max-w-6xl flex-1 items-center justify-center py-8">
          <section className="relative w-full overflow-hidden rounded-3xl border border-cyan-400/20 bg-[#090d1c] p-5 shadow-2xl shadow-cyan-950/20 sm:p-9">
            <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-cyan-500/10 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-28 -left-16 h-80 w-80 rounded-full bg-violet-500/10 blur-3xl" />
            <div className="relative grid gap-8 md:grid-cols-[1.1fr_0.9fr] md:items-center">
              <div>
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-400/5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-200">
                  <span className="h-2 w-2 rounded-full bg-cyan-300" /> IN DEVELOPMENT · CONCEPT PREVIEW
                </div>
                <h2 className="max-w-xl text-4xl font-black tracking-tight text-white sm:text-5xl">Wormhole <span className="bg-gradient-to-r from-cyan-300 via-sky-300 to-violet-300 bg-clip-text text-transparent">City</span></h2>
                <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">The planned game lets you guide a wormhole through a colourful city, swallow objects to grow, and compete with rival holes. Gameplay is still being built; this page is only a preview.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <span className="rounded-lg border border-slate-700 bg-black/20 px-3 py-2 text-xs text-slate-300">🏙️ Swallow the city</span>
                  <span className="rounded-lg border border-slate-700 bg-black/20 px-3 py-2 text-xs text-slate-300">📈 Grow as you play</span>
                  <span className="rounded-lg border border-slate-700 bg-black/20 px-3 py-2 text-xs text-slate-300">⚔️ Beat rival holes</span>
                </div>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => navigateTo('lobby')} className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-indigo-900/30 transition hover:brightness-110">Back to AseCasino lobby</button>
                  <span className="text-[11px] text-slate-500">Gameplay is still in development. This page is a concept preview, not playable yet.</span>
                </div>
                {pending && <div className="mt-5 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-xs leading-5 text-amber-200">You have an unfinished ASE Flip round. Return to ASE Flip to continue or refund it when eligible. <button type="button" onClick={() => navigateTo('aseflip')} className="ml-1 font-extrabold underline">Return to Flip</button></div>}
              </div>
              <div className="relative mx-auto w-full max-w-md">
                <div className="relative aspect-square overflow-hidden rounded-3xl border border-cyan-300/20 bg-[radial-gradient(ellipse_at_50%_45%,rgba(8,145,178,0.18),transparent_55%),linear-gradient(145deg,#111a33,#070914_72%)]">
                  <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'linear-gradient(rgba(103,232,249,.18) 1px, transparent 1px), linear-gradient(90deg, rgba(103,232,249,.18) 1px, transparent 1px)', backgroundSize: '28px 28px', transform: 'perspective(350px) rotateX(18deg) scale(1.2)' }} />
                  <div className="absolute left-[12%] bottom-[18%] h-20 w-14 rounded-t-md border border-slate-500/50 bg-gradient-to-b from-slate-500/40 to-slate-800/60" />
                  <div className="absolute left-[29%] bottom-[18%] h-32 w-16 rounded-t-md border border-cyan-300/20 bg-gradient-to-b from-cyan-300/20 to-slate-900/90" />
                  <div className="absolute right-[13%] bottom-[18%] h-24 w-20 rounded-t-md border border-violet-300/20 bg-gradient-to-b from-violet-300/20 to-slate-900/90" />
                  <div className="absolute right-[34%] bottom-[18%] h-14 w-9 rounded-t-sm border border-slate-400/30 bg-slate-700/60" />
                  <div className="absolute left-[52%] top-[19%] h-3 w-3 rounded-full bg-cyan-100 shadow-[0_0_20px_7px_rgba(34,211,238,0.35)]" />
                  <div className="absolute left-[25%] top-[28%] h-2 w-2 rounded-full bg-violet-200 shadow-[0_0_14px_5px_rgba(167,139,250,0.35)]" />
                  <div className="absolute left-[42%] top-[36%] flex h-24 w-24 items-center justify-center rounded-full border border-cyan-200/60 bg-cyan-400/10 shadow-[0_0_50px_10px_rgba(6,182,212,0.18)]">
                    <div className="h-16 w-16 rounded-full border-[8px] border-cyan-300/80 bg-[#02040b] shadow-[inset_0_0_18px_rgba(34,211,238,0.35),0_0_24px_rgba(34,211,238,0.4)]" />
                  </div>
                  <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between rounded-xl border border-white/10 bg-[#050711]/80 px-3 py-2 backdrop-blur">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">City Arena</span>
                    <span className="text-[10px] font-bold text-cyan-200">PREVIEW</span>
                  </div>
                </div>
                <p className="mt-3 text-center text-[10px] text-slate-500">Concept preview only — not live gameplay.</p>
              </div>
            </div>
          </section>
        </main>
      ) : (activePage === 'lobby' || activePage === 'casino') ? (
        <AseCasinoLobby page={activePage} onNavigate={navigateTo} playerStats={playerStats} pending={pending} />
      ) : (
        <>
      <nav className="relative z-20 mx-auto mt-4 w-[calc(100%-2rem)] max-w-6xl" aria-label="Choose a game">
        <div role="tablist" aria-label="AseFlip games" className="inline-flex max-w-full flex-wrap gap-2 rounded-2xl border border-slate-800 bg-[#090b18] p-1.5 shadow-lg">
          <button
            id="aseflip-tab-flip"
            type="button"
            role="tab"
            aria-selected={activeGame === 'flip'}
            onClick={() => navigateTo('aseflip')}
            className={`rounded-xl px-4 py-2.5 text-xs font-black uppercase tracking-wider transition ${activeGame === 'flip' ? 'border border-indigo-400/40 bg-gradient-to-r from-indigo-600/30 to-cyan-500/20 text-cyan-100 shadow-md' : 'border border-transparent text-slate-400 hover:border-slate-700 hover:text-white'}`}
          >
            🪙 ASE Flip
          </button>
          <button
            id="aseflip-tab-wormhole"
            type="button"
            role="tab"
            aria-selected={activeGame === 'wormhole'}
            onClick={() => navigateTo('wormhole')}
            className={`rounded-xl px-4 py-2.5 text-xs font-black uppercase tracking-wider transition ${activeGame === 'wormhole' ? 'border border-cyan-400/40 bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-cyan-100 shadow-md' : 'border border-transparent text-slate-400 hover:border-slate-700 hover:text-white'}`}
          >
            🕳️ Wormhole City <span className="ml-1 rounded-md border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[9px] text-amber-200">PREVIEW</span>
          </button>
        </div>
      </nav>

      {activeGame === 'wormhole' ? (
        <main role="tabpanel" aria-labelledby="aseflip-tab-wormhole" className="relative z-10 mx-auto flex w-[calc(100%-2rem)] max-w-6xl flex-1 items-center justify-center py-8">
          <section className="relative w-full overflow-hidden rounded-3xl border border-cyan-400/20 bg-[#090d1c] p-5 shadow-2xl shadow-cyan-950/20 sm:p-9">
            <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-cyan-500/10 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-28 -left-16 h-80 w-80 rounded-full bg-violet-500/10 blur-3xl" />
            <div className="relative grid gap-8 md:grid-cols-[1.1fr_0.9fr] md:items-center">
              <div>
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-400/5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-200">
                  <span className="h-2 w-2 rounded-full bg-cyan-300" /> IN DEVELOPMENT · CONCEPT PREVIEW
                </div>
                <h2 className="max-w-xl text-4xl font-black tracking-tight text-white sm:text-5xl">Wormhole <span className="bg-gradient-to-r from-cyan-300 via-sky-300 to-violet-300 bg-clip-text text-transparent">City</span></h2>
                <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">The planned game lets you guide a wormhole through a colourful city, swallow objects to grow, and compete with rival holes. Gameplay is still being built; this page is only a preview.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <span className="rounded-lg border border-slate-700 bg-black/20 px-3 py-2 text-xs text-slate-300">🏙️ Swallow the city</span>
                  <span className="rounded-lg border border-slate-700 bg-black/20 px-3 py-2 text-xs text-slate-300">📈 Grow as you play</span>
                  <span className="rounded-lg border border-slate-700 bg-black/20 px-3 py-2 text-xs text-slate-300">⚔️ Beat rival holes</span>
                </div>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => navigateTo('lobby')} className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-indigo-900/30 transition hover:brightness-110">Back to AseCasino lobby</button>
                  <span className="text-[11px] text-slate-500">Gameplay is still in development. This page is a concept preview, not playable yet.</span>
                </div>
                {pending && <div className="mt-5 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-xs leading-5 text-amber-200">You have an unfinished ASE Flip round. Return to ASE Flip to continue or refund it when eligible. <button type="button" onClick={() => navigateTo('aseflip')} className="ml-1 font-extrabold underline">Return to Flip</button></div>}
              </div>
              <div className="relative mx-auto w-full max-w-md">
                <div className="relative aspect-square overflow-hidden rounded-3xl border border-cyan-300/20 bg-[radial-gradient(ellipse_at_50%_45%,rgba(8,145,178,0.18),transparent_55%),linear-gradient(145deg,#111a33,#070914_72%)]">
                  <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'linear-gradient(rgba(103,232,249,.18) 1px, transparent 1px), linear-gradient(90deg, rgba(103,232,249,.18) 1px, transparent 1px)', backgroundSize: '28px 28px', transform: 'perspective(350px) rotateX(18deg) scale(1.2)' }} />
                  <div className="absolute left-[12%] bottom-[18%] h-20 w-14 rounded-t-md border border-slate-500/50 bg-gradient-to-b from-slate-500/40 to-slate-800/60" />
                  <div className="absolute left-[29%] bottom-[18%] h-32 w-16 rounded-t-md border border-cyan-300/20 bg-gradient-to-b from-cyan-300/20 to-slate-900/90" />
                  <div className="absolute right-[13%] bottom-[18%] h-24 w-20 rounded-t-md border border-violet-300/20 bg-gradient-to-b from-violet-300/20 to-slate-900/90" />
                  <div className="absolute right-[34%] bottom-[18%] h-14 w-9 rounded-t-sm border border-slate-400/30 bg-slate-700/60" />
                  <div className="absolute left-[52%] top-[19%] h-3 w-3 rounded-full bg-cyan-100 shadow-[0_0_20px_7px_rgba(34,211,238,0.35)]" />
                  <div className="absolute left-[25%] top-[28%] h-2 w-2 rounded-full bg-violet-200 shadow-[0_0_14px_5px_rgba(167,139,250,0.35)]" />
                  <div className="absolute left-[42%] top-[36%] flex h-24 w-24 items-center justify-center rounded-full border border-cyan-200/60 bg-cyan-400/10 shadow-[0_0_50px_10px_rgba(6,182,212,0.18)]">
                    <div className="h-16 w-16 rounded-full border-[8px] border-cyan-300/80 bg-[#02040b] shadow-[inset_0_0_18px_rgba(34,211,238,0.35),0_0_24px_rgba(34,211,238,0.4)]" />
                  </div>
                  <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between rounded-xl border border-white/10 bg-[#050711]/80 px-3 py-2 backdrop-blur">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">City Arena</span>
                    <span className="text-[10px] font-bold text-cyan-200">PREVIEW</span>
                  </div>
                </div>
                <p className="mt-3 text-center text-[10px] text-slate-500">Concept preview only — not live gameplay.</p>
              </div>
            </div>
          </section>
        </main>
      ) : (
        <>
      <section className="relative z-10 max-w-6xl w-[calc(100%-2rem)] mx-auto mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Your local play stats">
        <div className="rounded-xl border border-slate-800 bg-[#0b0e1d]/80 px-3 py-2"><p className="text-[9px] uppercase tracking-widest text-slate-500">Your wins</p><p className="text-lg font-black text-emerald-300">{playerStats.wins}</p></div>
        <div className="rounded-xl border border-slate-800 bg-[#0b0e1d]/80 px-3 py-2"><p className="text-[9px] uppercase tracking-widest text-slate-500">Your losses</p><p className="text-lg font-black text-rose-300">{playerStats.losses}</p></div>
        <div className="rounded-xl border border-slate-800 bg-[#0b0e1d]/80 px-3 py-2"><p className="text-[9px] uppercase tracking-widest text-slate-500">Win streak</p><p className="text-lg font-black text-cyan-300">{playerStats.streak} 🔥</p></div>
        <div className="rounded-xl border border-slate-800 bg-[#0b0e1d]/80 px-3 py-2"><p className="text-[9px] uppercase tracking-widest text-slate-500">Best streak</p><p className="text-lg font-black text-amber-300">{playerStats.bestStreak} 🏆</p></div>
      </section>
      {musicUrl && <div className="relative z-10 max-w-6xl w-[calc(100%-2rem)] mx-auto mt-2 flex flex-wrap items-center gap-3 text-[10px] text-slate-400"><span className="max-w-[220px] truncate">♫ {musicName}</span><label className="flex items-center gap-2">Volume <input type="range" min="0" max="1" step="0.05" value={musicVolume} onChange={(e) => { const value = Number(e.target.value); setMusicVolume(value); if (musicRef.current) musicRef.current.volume = value; }} /></label></div>}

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
                <div className={`relative text-6xl md:text-8xl font-black font-mono tracking-tighter drop-shadow-2xl transition-colors duration-300 ${numberColor}`}>{showRound ? bigText : idleBig}</div>
              </div>
              {(showRound ? captionText : idleCaption) && <div className="text-[11px] font-mono text-slate-400">{showRound ? captionText : idleCaption}</div>}
              {statusText && <div aria-live="polite" className={`text-[11px] font-extrabold tracking-widest uppercase text-center ${statusColor}`}>{statusText}</div>}
              <RoundSteps phase={phase} />
            </div>

            {lastResult?.won && <button type="button" onClick={shareLastWin} className="mt-4 self-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-emerald-200 hover:bg-emerald-500/20">Share your win ↗</button>}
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

        </>
      )}

      <footer className="relative z-10 text-center px-4 py-4 text-[11px] text-slate-500 border-t border-slate-900/80 bg-[#070914]/80 backdrop-blur-md space-y-1">
        <div>
          AseCasino · Original games on Asentum · Testnet environment
          {CONTRACT_ADDRESS && (
            <>
              {' · '}
              <a href={`${EXPLORER_BASE}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer" className="text-slate-400 underline hover:text-cyan-300">View ASE Flip contract</a>
            </>
          )}
        </div>
        <div className="text-indigo-400 font-medium">
          ASE Flip uses testnet ASE · Wormhole City is in development
          {' · '}
          <button onClick={() => setShowInfo(true)} className="underline hover:text-indigo-300 cursor-pointer">How results work</button>
        </div>
      </footer>

      {showInfo && <InfoModal onClose={() => setShowInfo(false)} />}
      <span className="sr-only" aria-live="polite">{musicPlaying ? `Music playing: ${musicName}` : 'Music paused'}</span>
        </>
      )}
      <WalletChooser
        open={chooserOpen && !connected}
        busy={vault.connecting}
        onClose={() => setChooserOpen(false)}
        onAsentum={() => { setChooserOpen(false); asentumWallet.openConnect(); }}
        onAseVault={() => { setChooserOpen(false); vault.connect(); }}
      />
    </div>
  );
}

export default function App() {
  return (
    <AsentumProvider
      rpc="https://testnet.asentum.com"
      dappName="AseCasino"
      telegramBot="AsentumBot"
      persist={true}
      onConnect={(address) => console.log('Connected:', address)}
      onDisconnect={() => console.log('Disconnected')}
    >
      <AseVaultWalletProvider dappName="AseCasino">
        <AseCasinoApp />
      </AseVaultWalletProvider>
    </AsentumProvider>
  );
}
