import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ase1ToHex } from '@asentum/connect';
import './NamesMarketplace.css';

const MARKETPLACE_ADDRESS = String(import.meta.env.VITE_NAMES_MARKETPLACE_CONTRACT_ADDRESS || 'ase10d2gjp9kyme40ynfsesm9xwpntnjs42m3zzfuk').trim(); // testnet Names Marketplace deployment
const MARKETPLACE_ADDRESS_HEX = MARKETPLACE_ADDRESS
  ? (MARKETPLACE_ADDRESS.toLowerCase().startsWith('ase1') ? ase1ToHex(MARKETPLACE_ADDRESS) : MARKETPLACE_ADDRESS.toLowerCase())
  : '';
const WEI = 10n ** 18n;

function toWei(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,18})?$/.test(raw)) throw new Error('Enter a valid ASE price.');
  const [whole, fraction = ''] = raw.split('.');
  return (BigInt(whole) * WEI + BigInt((fraction + '0'.repeat(18)).slice(0, 18))).toString();
}
function fromWei(value) {
  try {
    const n = BigInt(String(value || '0'));
    const whole = n / WEI;
    const fraction = String(n % WEI).padStart(18, '0').slice(0, 4).replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : String(whole);
  } catch { return '—'; }
}
function cleanName(value) {
  const name = String(value || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/.test(name) || name.includes('--')) {
    throw new Error('Names must be 3–24 characters: letters, numbers and single hyphens.');
  }
  return name;
}

function normalizeAddress(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return String(raw.toLowerCase().startsWith('ase1') ? (ase1ToHex(raw) || raw) : raw).toLowerCase();
}

function Panel({ children, className = '' }) {
  return <section className={`rounded-2xl border border-slate-800 bg-[#0b1120]/90 shadow-xl ${className}`}>{children}</section>;
}

export default function NamesMarketplace({ client, marketplaceContract, registryContract, connected, walletAddress, walletDisplayAddress, openConnect }) {
  const [tab, setTab] = useState('explore');
  const [theme, setTheme] = useState(() => {
    try {
      const saved = window.localStorage.getItem('aseplay-names-theme');
      return saved === 'light' || saved === 'dark' ? saved : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    try { window.localStorage.setItem('aseplay-names-theme', theme); } catch { /* Storage may be unavailable. */ }
  }, [theme]);
  const [search, setSearch] = useState('');
  const [listings, setListings] = useState([]);
  const [myOffers, setMyOffers] = useState([]);
  const [myListings, setMyListings] = useState([]);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [offerPrice, setOfferPrice] = useState({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadListings = useCallback(async () => {
    if (!MARKETPLACE_ADDRESS || !client?.view) { setListings([]); return; }
    setLoading(true);
    try {
      const result = await client.view(MARKETPLACE_ADDRESS, 'getListings', []);
      setListings(Array.isArray(result) ? result : []);
      setError('');
    } catch (e) {
      setError(`Marketplace data is not available yet: ${e?.message || e}`);
    } finally { setLoading(false); }
  }, [client]);

  useEffect(() => { loadListings(); }, [loadListings]);

  useEffect(() => {
    if (tab !== 'my' || !connected || !MARKETPLACE_ADDRESS || !walletAddress) return;
    let live = true;
    (async () => {
      try {
        const [mine, own] = await Promise.all([
          client.view(MARKETPLACE_ADDRESS, 'getMyOffers', [walletAddress]),
          client.view(MARKETPLACE_ADDRESS, 'getMyListings', [walletAddress]),
        ]);
        const incomingSets = await Promise.all((Array.isArray(own) ? own : []).map((item) =>
          client.view(MARKETPLACE_ADDRESS, 'getOffers', [String(item.id)]),
        ));
        if (live) {
          setMyListings(Array.isArray(own) ? own : []);
          setMyOffers([
            ...(Array.isArray(mine) ? mine.map((offer) => ({ ...offer, direction: 'outgoing' })) : []),
            ...incomingSets.flatMap((items) => Array.isArray(items) ? items.map((offer) => ({ ...offer, direction: 'incoming' })) : []),
          ]);
        }
      } catch (e) {
        if (live) setError(e?.message || String(e));
      }
    })();
    return () => { live = false; };
  }, [tab, connected, walletAddress, client]);


  const visibleListings = useMemo(() => listings.filter((item) => {
    const n = String(item.name || '').toLowerCase();
    return !search.trim() || n.includes(search.trim().replace(/^@/, '').toLowerCase());
  }), [listings, search]);

  async function waitFor(txHash) {
    if (!txHash) throw new Error('Wallet did not return a transaction hash.');
    const receipt = await client.waitReceipt(txHash, 90000);
    if (!receipt?.success) throw new Error(receipt?.error || 'Transaction failed on chain.');
    return receipt;
  }

  async function createListing(event) {
    event.preventDefault();
    setError(''); setNotice('');
    if (!connected) { openConnect(); return; }
    if (!MARKETPLACE_ADDRESS) { setError('Marketplace contract is not deployed yet. Listing is not enabled.'); return; }
    let normalized;
    let amount;
    try {
      normalized = cleanName(name);
      amount = toWei(price);
      if (BigInt(amount) <= 0n) throw new Error('Price must be greater than zero.');
    } catch (e) { setError(e.message); return; }

    setBusy(true);
    try {
      const record = await registryContract.view('get', [normalized]);
      const owner = normalizeAddress(record?.owner);
      const connectedAddress = normalizeAddress(walletAddress);
      if (!record || !owner) throw new Error(`@${normalized} is not registered.`);

      if (owner === connectedAddress) {
        // Prepare first, then the connected wallet signs the native registry transfer.
        const intentTx = await marketplaceContract.call('createListingIntent', [normalized, amount], '0');
        await waitFor(intentTx);
        const transferTx = await registryContract.call('transfer', [normalized, MARKETPLACE_ADDRESS], '0');
        await waitFor(transferTx);
      } else if (owner === String(MARKETPLACE_ADDRESS_HEX).toLowerCase()) {
        // The previous attempt deposited the name but did not finish activation.
        // Only the seller who prepared the intent can resume it.
        const intent = await client.view(MARKETPLACE_ADDRESS, 'getListingIntent', [normalized]);
        if (!intent || normalizeAddress(intent.seller) !== connectedAddress) {
          throw new Error('This name is already in marketplace escrow under a different listing intent.');
        }
        if (String(intent.priceWei) !== amount) {
          throw new Error(`A pending escrow listing already exists for ${fromWei(intent.priceWei)} ASE. Enter that exact price to finish listing it, or cancel the pending listing to recover the name.`);
        }
      } else {
        throw new Error(`@${normalized} is not owned by this connected wallet.`);
      }

      const finalizeTx = await marketplaceContract.call('finalizeListing', [normalized], '0');
      await waitFor(finalizeTx);
      setNotice(`@${normalized} is now listed for ${price} ASE.`);
      setName(''); setPrice('');
      await loadListings();
    } catch (e) {
      setError(e?.message || String(e));
    } finally { setBusy(false); }
  }

  async function cancelPendingIntent() {
    if (!connected) { openConnect(); return; }
    let normalized;
    try { normalized = cleanName(name); }
    catch (e) { setError(e.message); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const tx = await marketplaceContract.call('cancelListingIntent', [normalized], '0');
      await waitFor(tx);
      setNotice(`Pending listing for @${normalized} was cleared. If the name was already deposited, it has been returned to your wallet.`);
      await loadListings();
    } catch (e) { setError(e?.message || String(e)); }
    finally { setBusy(false); }
  }

  async function buyNow(item) {
    if (!connected) { openConnect(); return; }
    if (!MARKETPLACE_ADDRESS) return setError('Marketplace contract is not deployed yet.');
    setBusy(true); setError(''); setNotice('');
    try {
      const tx = await marketplaceContract.call('buyNow', [String(item.id)], String(item.priceWei || '0'));
      await waitFor(tx);
      setNotice(`Purchase of @${item.name} confirmed.`);
      await loadListings();
    } catch (e) { setError(e?.message || String(e)); }
    finally { setBusy(false); }
  }

  async function cancelListing(item) {
    if (!connected) { openConnect(); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const tx = await marketplaceContract.call('cancelListing', [String(item.id)], '0');
      await waitFor(tx);
      setNotice(`@ ${item.name} has been returned to your wallet.`);
      await loadListings();
    } catch (e) { setError(e?.message || String(e)); }
    finally { setBusy(false); }
  }

  async function offerAction(method, offer) {
    if (!connected) { openConnect(); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const tx = await marketplaceContract.call(method, [String(offer.id)], '0');
      await waitFor(tx);
      setNotice(method === 'acceptOffer' ? `Offer accepted for @${offer.name}.` : method === 'rejectOffer' ? 'Offer rejected.' : 'Offer cancelled and ASE returned.');
      await loadListings();
      if (tab === 'my') {
        const [mine, own] = await Promise.all([
          client.view(MARKETPLACE_ADDRESS, 'getMyOffers', [walletAddress]),
          client.view(MARKETPLACE_ADDRESS, 'getMyListings', [walletAddress]),
        ]);
        const incomingSets = await Promise.all((Array.isArray(own) ? own : []).map((item) => client.view(MARKETPLACE_ADDRESS, 'getOffers', [String(item.id)])));
        setMyListings(Array.isArray(own) ? own : []);
        setMyOffers([...(Array.isArray(mine) ? mine.map((x) => ({ ...x, direction: 'outgoing' })) : []), ...incomingSets.flatMap((items) => Array.isArray(items) ? items.map((x) => ({ ...x, direction: 'incoming' })) : [])]);
      }
    } catch (e) { setError(e?.message || String(e)); }
    finally { setBusy(false); }
  }

  async function makeOffer(item) {
    if (!connected) { openConnect(); return; }
    if (!MARKETPLACE_ADDRESS) return setError('Marketplace contract is not deployed yet.');
    let amount;
    try { amount = toWei(offerPrice[item.id]); if (BigInt(amount) <= 0n) throw new Error('Offer must be greater than zero.'); }
    catch (e) { setError(e.message); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const tx = await marketplaceContract.call('makeOffer', [String(item.id)], amount);
      await waitFor(tx);
      setNotice(`Offer sent to the owner of @${item.name}.`);
    } catch (e) { setError(e?.message || String(e)); }
    finally { setBusy(false); }
  }

  const tabs = [
    { id: 'explore', label: 'Explore' },
    { id: 'sell', label: 'Sell a name' },
    { id: 'my', label: 'My activity' },
  ];

  return (
    <main className="nm-app" data-theme={theme}>
      <div className="nm-shell">
        <header className="nm-header">
          <div className="nm-heading">
            <div className="nm-eyebrow"><span className="nm-eyebrow-mark">A</span> ASE-PLAY <span className="nm-eyebrow-divider">/</span> NATIVE ASENTUM @NAMES</div>
            <h1>Names <span>Marketplace</span></h1>
            <p>Discover, trade and collect registered Asentum names. Every name remains on the native registry, with secure escrow settlement powered by ASE-PLAY.</p>
            <div className="nm-header-badges">
              <span className="nm-network-badge"><i /> ASENTUM TESTNET</span>
              <span className="nm-assurance">Native registry · On-chain escrow</span>
            </div>
          </div>

          <div className="nm-header-tools">
            <button type="button" className="nm-theme-toggle" onClick={() => setTheme((value) => value === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
              <span className="nm-theme-icon" aria-hidden="true">{theme === 'dark' ? '☼' : '☾'}</span>
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <div className="nm-fee-card">
              <span className="nm-fee-icon" aria-hidden="true">↗</span>
              <div><small>SUCCESSFUL SALE FEE</small><strong>5<span>%</span></strong><em>Only when a sale completes</em></div>
            </div>
          </div>
        </header>

        <section className="nm-trust-row" aria-label="Marketplace features">
          <div className="nm-trust-item"><span className="nm-trust-icon">◎</span><div><strong>Native names only</strong><small>Already registered on Asentum</small></div></div>
          <div className="nm-trust-item"><span className="nm-trust-icon">◇</span><div><strong>Escrow protected</strong><small>Names held by the marketplace contract</small></div></div>
          <div className="nm-trust-item"><span className="nm-trust-icon">₳</span><div><strong>No listing charge</strong><small>5% fee on completed sales only</small></div></div>
        </section>

        <nav className="nm-tabs" aria-label="Marketplace sections">
          <div className="nm-tab-list">
            {tabs.map((item) => (
              <button key={item.id} type="button" onClick={() => { setTab(item.id); setError(''); setNotice(''); }} className={'nm-tab ' + (tab === item.id ? 'is-active' : '')} aria-current={tab === item.id ? 'page' : undefined}>
                <span className="nm-tab-indicator" />{item.label}
              </button>
            ))}
          </div>
          <div className={'nm-wallet-state ' + (connected ? 'is-connected' : '')}>
            <span className="nm-wallet-dot" />
            {connected ? 'Wallet connected' : 'Connect wallet to trade'}
          </div>
        </nav>

        {notice && <div role="status" className="nm-message nm-message-success"><span aria-hidden="true">✓</span><div>{notice}</div></div>}
        {error && <div role="alert" className="nm-message nm-message-error"><span aria-hidden="true">!</span><div>{error}</div></div>}

        {tab === 'explore' && <>
          <section className="nm-section-head">
            <div><div className="nm-kicker">THE NAME EXCHANGE</div><h2>Explore names</h2><p>Find your next identity on the Asentum network.</p></div>
            <div className="nm-result-count"><strong>{visibleListings.length}</strong><span>{visibleListings.length === 1 ? 'LISTING' : 'LISTINGS'}</span></div>
          </section>

          <div className="nm-search-bar">
            <label className="nm-search-field">
              <span className="nm-search-icon" aria-hidden="true">⌕</span>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name…" aria-label="Search marketplace listings" />
              {search && <button type="button" className="nm-clear-search" onClick={() => setSearch('')} aria-label="Clear search">×</button>}
            </label>
            <button type="button" onClick={loadListings} disabled={loading} className="nm-refresh-button"><span className={loading ? 'nm-spin' : ''} aria-hidden="true">↻</span>{loading ? 'Refreshing' : 'Refresh'}</button>
          </div>

          {!MARKETPLACE_ADDRESS ? (
            <section className="nm-empty-state">
              <div className="nm-empty-art"><span>＠</span><i /><b /></div>
              <div className="nm-kicker">COMING ONLINE</div><h3>The marketplace is being prepared</h3>
              <p>Registered names will appear here once the ASE-PLAY holding contract is deployed and configured. Unregistered names cannot be listed or reserved.</p>
              <button type="button" onClick={() => setTab('sell')} className="nm-primary-button">Prepare a name listing <span>→</span></button>
            </section>
          ) : visibleListings.length === 0 ? (
            <section className="nm-empty-state">
              <div className="nm-empty-art"><span>{search ? '⌕' : '＠'}</span><i /><b /></div>
              <div className="nm-kicker">{search ? 'NO MATCHES FOUND' : loading ? 'SYNCING MARKETPLACE' : 'FRESH INVENTORY'}</div>
              <h3>{loading ? 'Loading listings…' : search ? 'No names match that search' : 'No names listed just yet'}</h3>
              <p>{search ? 'Try another name or clear your search to browse every available listing.' : 'Be the first to list a registered Asentum name and make it available to the community.'}</p>
              {search ? <button type="button" onClick={() => setSearch('')} className="nm-secondary-button">Clear search</button> : <button type="button" onClick={() => setTab('sell')} className="nm-primary-button">List your name <span>→</span></button>}
            </section>
          ) : (
            <div className="nm-listing-grid">
              {visibleListings.map((item) => (
                <article className="nm-listing-card" key={item.id}>
                  <div className="nm-card-topline">
                    <span className="nm-verified-label"><i>✓</i> VERIFIED REGISTRATION</span>
                    <span className="nm-listing-id">#{item.id}</span>
                  </div>
                  <div className="nm-name-art">
                    <div className="nm-name-orbit nm-orbit-one" /><div className="nm-name-orbit nm-orbit-two" />
                    <span className="nm-name-at">@</span>
                    <strong>{item.name}</strong>
                    <small>ASENTUM NATIVE NAME</small>
                  </div>
                  <div className="nm-card-price-row">
                    <div><span className="nm-field-caption">BUY NOW PRICE</span><strong className="nm-price">{fromWei(item.priceWei)} <small>ASE</small></strong></div>
                    <button type="button" disabled={busy} onClick={() => buyNow(item)} className="nm-buy-button">{busy ? 'Please wait…' : 'Buy now'} <span>↗</span></button>
                  </div>
                  <div className="nm-offer-row">
                    <label className="nm-offer-input"><span>₳</span><input value={offerPrice[item.id] || ''} onChange={(e) => setOfferPrice((v) => ({ ...v, [item.id]: e.target.value }))} inputMode="decimal" placeholder="Your offer in ASE" aria-label={'Offer amount for ' + item.name} /></label>
                    <button type="button" disabled={busy || !offerPrice[item.id]} onClick={() => makeOffer(item)} className="nm-offer-button">Make offer</button>
                  </div>
                  <div className="nm-card-footnote"><span>◇</span> Secure on-chain transaction</div>
                </article>
              ))}
            </div>
          )}
        </>}

        {tab === 'sell' && <div className="nm-sell-layout">
          <section className="nm-sell-panel">
            <div className="nm-kicker">CREATE A LISTING</div>
            <h2>Give your name a new home.</h2>
            <p className="nm-panel-intro">List a name you already own on Asentum. We verify ownership first, then transfer the name into marketplace escrow before the listing goes live.</p>
            <form onSubmit={createListing} className="nm-form">
              <label className="nm-form-label"><span>REGISTERED NAME</span><div className="nm-input-wrap"><b>@</b><input value={name} onChange={(e) => setName(e.target.value)} placeholder="yourname" maxLength={24} autoComplete="off" /><small>.ASENTUM</small></div><em>Use a name already registered to your connected wallet.</em></label>
              <label className="nm-form-label"><span>ASKING PRICE</span><div className="nm-input-wrap"><input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="100" inputMode="decimal" /><b>ASE</b></div></label>
              <div className="nm-fee-explainer"><span>↗</span><div><strong>Only pay when you sell.</strong><p>There is no listing fee. A 5% marketplace fee is deducted only after a successful sale, so you receive 95% of the sale price.</p></div></div>
              <button type="submit" disabled={busy || !name || !price} className="nm-primary-button nm-wide-button">{busy ? 'Processing securely…' : connected ? 'Verify ownership & list' : 'Connect wallet to list'} <span>→</span></button>
              <button type="button" onClick={cancelPendingIntent} disabled={busy || !name || !connected} className="nm-cancel-pending">Cancel pending listing / return escrowed name</button>
            </form>
          </section>

          <aside className="nm-sell-aside">
            <div className="nm-aside-glow" />
            <div className="nm-kicker">BUILT AROUND THE NATIVE REGISTRY</div>
            <h3>From your wallet to the marketplace.</h3>
            <p className="nm-aside-intro">A transparent four-step process. You approve every on-chain action from your connected wallet.</p>
            <ol className="nm-steps">
              <li><span>01</span><div><strong>Verify ownership</strong><p>We confirm the name is registered to your connected wallet.</p></div></li>
              <li><span>02</span><div><strong>Transfer to escrow</strong><p>Your wallet requests approval for the native registry transfer.</p></div></li>
              <li><span>03</span><div><strong>Listing goes live</strong><p>The marketplace contract records the name and asking price.</p></div></li>
              <li><span>04</span><div><strong>Sale settles</strong><p>The buyer pays ASE; the contract splits proceeds 95% / 5%.</p></div></li>
            </ol>
            <div className="nm-aside-note"><span>◎</span> Your wallet remains in control. The marketplace never asks for your seed phrase.</div>
          </aside>
        </div>}

        {tab === 'my' && <div className="nm-activity">
          <section className="nm-activity-header">
            <div><div className="nm-kicker">YOUR DASHBOARD</div><h2>My marketplace</h2><p>Manage your listings and keep track of offers.</p></div>
            <span className="nm-private-badge">PRIVATE TO YOUR WALLET</span>
          </section>
          {!connected ? (
            <section className="nm-connect-panel"><div className="nm-connect-symbol">⌑</div><h3>Your marketplace, in one place.</h3><p>Connect your Asentum wallet to view your active listings, incoming offers and offer activity.</p><button type="button" onClick={openConnect} className="nm-primary-button">Connect wallet <span>→</span></button></section>
          ) : <>
            <section className="nm-wallet-card">
              <div className="nm-wallet-card-main"><span className="nm-wallet-avatar">A</span><div><small>CONNECTED ASENTUM WALLET</small><strong>{walletDisplayAddress || 'Connected wallet'}</strong></div></div>
              <span className="nm-wallet-live"><i /> LIVE</span>
            </section>
            <div className="nm-stat-grid">
              <article className="nm-stat-card"><span className="nm-stat-icon">▧</span><small>ACTIVE LISTINGS</small><strong>{myListings.filter((x) => x.status === 'active').length}</strong></article>
              <article className="nm-stat-card"><span className="nm-stat-icon nm-stat-violet">↗</span><small>OPEN OFFERS RECEIVED</small><strong>{myOffers.filter((x) => x.direction === 'incoming' && x.status === 'open').length}</strong></article>
              <article className="nm-stat-card"><span className="nm-stat-icon nm-stat-green">₳</span><small>SALE FEE</small><strong>5<span>%</span></strong></article>
            </div>
            <section className="nm-activity-panel">
              <div className="nm-panel-heading"><div><div className="nm-kicker">FOR SALE</div><h3>Your active listings</h3></div><span>{myListings.filter((x) => x.status === 'active').length} ACTIVE</span></div>
              {myListings.filter((x) => x.status === 'active').length > 0 ? <div className="nm-activity-list">{myListings.filter((x) => x.status === 'active').map((item) => <div key={item.id} className="nm-activity-row"><div className="nm-row-avatar">@</div><div className="nm-row-main"><strong>{item.name}</strong><small>Listing #{item.id} · Active</small></div><div className="nm-row-value">{fromWei(item.priceWei)} <small>ASE</small></div><button type="button" disabled={busy} onClick={() => cancelListing(item)} className="nm-row-action nm-row-danger">Cancel listing</button></div>)}</div> : <div className="nm-inline-empty">No active listings yet. Head to <button type="button" onClick={() => setTab('sell')}>Sell a name</button> to get started.</div>}
            </section>
            <section className="nm-activity-panel">
              <div className="nm-panel-heading"><div><div className="nm-kicker">OFFERS & BIDS</div><h3>Offer activity</h3></div><span>{myOffers.length} TOTAL</span></div>
              {myOffers.length > 0 ? <div className="nm-activity-list">{myOffers.map((offer) => <div key={offer.id} className="nm-activity-row"><div className="nm-row-avatar nm-row-offer">@</div><div className="nm-row-main"><strong>{offer.name}</strong><small>{offer.direction} offer · {offer.status}</small></div><div className="nm-row-value">{fromWei(offer.amountWei)} <small>ASE</small></div><div className="nm-row-actions">{offer.direction === 'incoming' && offer.status === 'open' && <><button type="button" disabled={busy} onClick={() => offerAction('acceptOffer', offer)} className="nm-row-action nm-row-accept">Accept</button><button type="button" disabled={busy} onClick={() => offerAction('rejectOffer', offer)} className="nm-row-action">Reject</button></>}{offer.direction === 'outgoing' && offer.status === 'open' && <button type="button" disabled={busy} onClick={() => offerAction('cancelOffer', offer)} className="nm-row-action nm-row-danger">Cancel offer</button>}{offer.direction === 'outgoing' && offer.status === 'rejected' && <button type="button" disabled={busy} onClick={() => offerAction('withdrawOffer', offer)} className="nm-row-action">Claim ASE</button>}</div></div>)}</div> : <div className="nm-inline-empty">No offers yet. Explore names to make or receive an offer.</div>}
            </section>
          </>}
        </div>}

        <footer className="nm-footer"><span>ASE-PLAY NAMES MARKETPLACE</span><span>Asentum native registry <i /> 5% completed-sale fee <i /> Testnet environment</span></footer>
      </div>
    </main>
  );
}
