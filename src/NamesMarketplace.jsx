import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ase1ToHex } from '@asentum/connect';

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

  const tabs = [{ id: 'explore', label: 'Explore names' }, { id: 'sell', label: 'Sell a name' }, { id: 'my', label: 'My marketplace' }];

  return (
    <main className="relative z-10 mx-auto w-full max-w-[1500px] flex-1 px-3 py-5 sm:px-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[10px] font-black uppercase tracking-[.24em] text-cyan-300">ASE-PLAY · NATIVE ASENTUM @NAMES</div>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">Names Marketplace</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">Discover, trade and collect registered Asentum names. Every name stays on the native registry; ASE-PLAY provides the marketplace.</p>
        </div>
        <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/5 px-4 py-2 text-right">
          <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Marketplace fee</div>
          <div className="text-xl font-black text-cyan-200">5%</div>
          <div className="text-[10px] text-slate-500">Completed sales only</div>
        </div>
      </div>

      <Panel className="mb-5 p-2">
        <div className="flex flex-wrap gap-2">
          {tabs.map((item) => <button key={item.id} type="button" onClick={() => { setTab(item.id); setError(''); setNotice(''); }} className={`rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${tab === item.id ? 'bg-cyan-300 text-slate-950' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}>{item.label}</button>)}
          <div className="ml-auto flex items-center px-3 text-[10px] font-bold text-slate-500">{connected ? 'WALLET CONNECTED' : 'READ-ONLY · CONNECT TO TRADE'}</div>
        </div>
      </Panel>

      {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}
      {error && <div role="alert" className="mb-4 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">{error}</div>}

      {tab === 'explore' && <>
        <div className="mb-5 flex flex-col gap-3 sm:flex-row">
          <label className="flex min-h-12 flex-1 items-center gap-3 rounded-xl border border-slate-800 bg-[#090e1a] px-4">
            <span className="text-xl text-cyan-300">⌕</span>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search registered names…" className="w-full bg-transparent text-sm text-white outline-none placeholder:text-slate-600" />
          </label>
          <button type="button" onClick={loadListings} disabled={loading} className="rounded-xl border border-slate-700 px-5 py-3 text-xs font-bold text-slate-200 hover:border-cyan-300 disabled:opacity-50">{loading ? 'Refreshing…' : '↻ Refresh listings'}</button>
        </div>
        {!MARKETPLACE_ADDRESS ? <Panel className="px-6 py-16 text-center">
          <div className="text-4xl">✧</div><h2 className="mt-4 text-xl font-black text-white">The marketplace is being prepared</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-400">Registered names will appear here once the ASE-PLAY holding contract is deployed and configured. Unregistered names cannot be listed or reserved.</p>
          <button type="button" onClick={() => setTab('sell')} className="mt-5 rounded-xl bg-cyan-300 px-5 py-3 text-xs font-black text-slate-950">Prepare a name listing</button>
        </Panel> : visibleListings.length === 0 ? <Panel className="px-6 py-14 text-center">
          <div className="text-3xl">⌕</div><h2 className="mt-3 text-lg font-black text-white">{loading ? 'Loading listings…' : 'No names listed yet'}</h2><p className="mt-2 text-sm text-slate-400">Be the first to list a registered Asentum name.</p>
        </Panel> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleListings.map((item) => <Panel key={item.id} className="overflow-hidden p-5">
            <div className="flex items-start justify-between"><span className="rounded-lg border border-cyan-400/20 bg-cyan-400/5 px-2.5 py-1 text-[9px] font-black tracking-widest text-cyan-200">REGISTERED NAME</span><span className="text-[10px] text-slate-500">#{item.id}</span></div>
            <div className="my-7 text-center"><div className="text-3xl font-black text-white">@{item.name}</div><div className="mt-2 text-[10px] text-slate-500">ASENTUM NATIVE NAME</div></div>
            <div className="flex items-center justify-between border-t border-slate-800 pt-4"><div><div className="text-[9px] uppercase tracking-widest text-slate-500">Buy now</div><div className="text-xl font-black text-emerald-300">{fromWei(item.priceWei)} ASE</div></div><button type="button" disabled={busy} onClick={() => buyNow(item)} className="rounded-xl bg-cyan-300 px-4 py-3 text-xs font-black text-slate-950 disabled:opacity-50">Buy now</button></div>
            <div className="mt-4 flex gap-2"><input value={offerPrice[item.id] || ''} onChange={(e) => setOfferPrice((v) => ({ ...v, [item.id]: e.target.value }))} inputMode="decimal" placeholder="Offer in ASE" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-cyan-300" /><button type="button" disabled={busy || !offerPrice[item.id]} onClick={() => makeOffer(item)} className="rounded-lg border border-slate-700 px-3 py-2 text-[10px] font-bold text-slate-200 hover:border-cyan-300 disabled:opacity-40">Make offer</button></div>
          </Panel>)}
        </div>}
      </>}

      {tab === 'sell' && <div className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
        <Panel className="p-5 sm:p-7">
          <div className="text-[10px] font-black tracking-[.2em] text-cyan-300">SELL A REGISTERED NAME</div>
          <h2 className="mt-2 text-2xl font-black text-white">Put your @name on the market</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">Only names already registered to your connected Asentum wallet can be listed. The name is transferred into marketplace escrow before the listing goes live.</p>
          <form onSubmit={createListing} className="mt-6 space-y-4">
            <label className="block"><span className="mb-2 block text-[10px] font-bold uppercase tracking-widest text-slate-500">Registered name</span><div className="flex items-center rounded-xl border border-slate-700 bg-slate-950 px-4"><span className="text-cyan-300">@</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="yourname" maxLength={24} className="w-full bg-transparent px-2 py-3 text-sm text-white outline-none" /></div></label>
            <label className="block"><span className="mb-2 block text-[10px] font-bold uppercase tracking-widest text-slate-500">Asking price</span><div className="flex items-center rounded-xl border border-slate-700 bg-slate-950 px-4"><input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="100" inputMode="decimal" className="w-full bg-transparent py-3 text-sm text-white outline-none" /><span className="text-xs font-black text-cyan-300">ASE</span></div></label>
            <div className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-5 text-amber-100/80">A 5% fee is deducted only when a sale completes. There is no listing fee. You receive 95% of the sale price.</div>
            <button type="submit" disabled={busy || !name || !price} className="w-full rounded-xl bg-gradient-to-r from-cyan-300 to-indigo-300 py-3.5 text-xs font-black uppercase tracking-wider text-slate-950 disabled:opacity-50">{busy ? 'Processing…' : connected ? 'Verify & list name' : 'Connect wallet to list'}</button>
            <button type="button" onClick={cancelPendingIntent} disabled={busy || !name || !connected} className="w-full rounded-xl border border-rose-400/30 py-3 text-[10px] font-bold uppercase tracking-wider text-rose-200 hover:bg-rose-400/10 disabled:opacity-40">Cancel pending listing / return escrowed name</button>
          </form>
        </Panel>
        <Panel className="p-5 sm:p-7">
          <div className="text-[10px] font-black tracking-[.2em] text-violet-300">HOW ESCROW WORKS</div>
          <div className="mt-5 space-y-5">
            {[['01','Verify ownership','We check that the name is registered to your connected wallet.'],['02','Transfer into escrow','Your wallet asks you to approve the native registry transfer to the marketplace contract.'],['03','Listing goes live','The holding contract records the name and asking price.'],['04','Sale settles','Buyer pays ASE; the contract transfers the name and splits proceeds 95% / 5%.']].map(([n,t,d]) => <div key={n} className="flex gap-4"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-300/20 bg-cyan-300/5 text-xs font-black text-cyan-200">{n}</div><div><div className="text-sm font-bold text-white">{t}</div><p className="mt-1 text-xs leading-5 text-slate-500">{d}</p></div></div>)}
          </div>
        </Panel>
      </div>}

      {tab === 'my' && <div className="space-y-5">
        <Panel className="p-5 sm:p-7">
          <div className="text-[10px] font-black tracking-[.2em] text-cyan-300">YOUR ACTIVITY</div><h2 className="mt-2 text-2xl font-black text-white">My marketplace</h2>
          {!connected ? <p className="mt-3 text-sm text-slate-400">Connect your Asentum wallet to see your listings and offers.</p> : <>
            <p className="mt-3 break-all text-xs text-slate-500">{walletDisplayAddress || 'Connected wallet'}</p>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"><div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Your listings</div><div className="mt-2 text-2xl font-black text-white">{myListings.filter((x) => x.status === 'active').length}</div></div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"><div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Offers received</div><div className="mt-2 text-2xl font-black text-white">{myOffers.filter((x) => x.direction === 'incoming' && x.status === 'open').length}</div></div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"><div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Marketplace fee</div><div className="mt-2 text-2xl font-black text-cyan-200">5%</div></div>
            </div>
          </>}
        </Panel>
        {connected && myListings.length > 0 && <Panel className="p-5">
          <h3 className="text-sm font-black text-white">Your active listings</h3>
          <div className="mt-3 divide-y divide-slate-800">{myListings.filter((x) => x.status === 'active').map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><div className="font-bold text-white">@{item.name}</div><div className="text-xs text-slate-500">{fromWei(item.priceWei)} ASE · Listing #{item.id}</div></div><button type="button" disabled={busy} onClick={() => cancelListing(item)} className="rounded-lg border border-rose-400/30 px-3 py-2 text-[10px] font-bold text-rose-200 hover:bg-rose-400/10 disabled:opacity-50">Cancel listing</button></div>)}</div>
        </Panel>}
        {connected && myOffers.length > 0 && <Panel className="p-5">
          <h3 className="text-sm font-black text-white">Offers & bids</h3>
          <div className="mt-3 divide-y divide-slate-800">{myOffers.map((offer) => <div key={offer.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><div className="font-bold text-white">@{offer.name} · {fromWei(offer.amountWei)} ASE</div><div className="text-[10px] uppercase tracking-wider text-slate-500">{offer.direction} · {offer.status}</div></div><div className="flex gap-2">{offer.direction === 'incoming' && offer.status === 'open' && <><button type="button" disabled={busy} onClick={() => offerAction('acceptOffer', offer)} className="rounded-lg bg-emerald-300 px-3 py-2 text-[10px] font-black text-slate-950 disabled:opacity-50">Accept</button><button type="button" disabled={busy} onClick={() => offerAction('rejectOffer', offer)} className="rounded-lg border border-slate-700 px-3 py-2 text-[10px] font-bold text-slate-200 disabled:opacity-50">Reject</button></>}{offer.direction === 'outgoing' && offer.status === 'open' && <button type="button" disabled={busy} onClick={() => offerAction('cancelOffer', offer)} className="rounded-lg border border-rose-400/30 px-3 py-2 text-[10px] font-bold text-rose-200 disabled:opacity-50">Cancel offer</button>}{offer.direction === 'outgoing' && offer.status === 'rejected' && <button type="button" disabled={busy} onClick={() => offerAction('withdrawOffer', offer)} className="rounded-lg border border-slate-700 px-3 py-2 text-[10px] font-bold text-slate-200 disabled:opacity-50">Claim ASE</button>}</div></div>)}</div>
        </Panel>}
        {connected && myListings.length === 0 && myOffers.length === 0 && <Panel className="p-6 text-center text-sm text-slate-400">No marketplace activity yet. List a registered name or make an offer to get started.</Panel>}
      </div>}

      <p className="mt-6 text-center text-[10px] text-slate-600">ASE-PLAY Names Marketplace · Asentum native registry · Testnet</p>
    </main>
  );
}
