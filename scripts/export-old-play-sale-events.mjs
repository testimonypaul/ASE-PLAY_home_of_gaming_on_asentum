import { mkdir, writeFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const SALE = 'ase1dt0h0zctll4tz8zuu5cav7xupmpccjgndztaqw';
const TEST_WALLET = 'ase1rz0h7ee6yeux05hwjnzk7urwu00v5zqm8cr2kh';
const EXPECTED_GROSS = 30906326800000000000000000n; // 30,906,326.8 PLAY, 18 decimals
const EXPECTED_TEST = 13000000000000000000n; // 13 PLAY, 18 decimals
const PAGE_SIZE = 100;
const OUT = 'migration/old-sale-event-export';

function stop(message) { throw new Error(message); }

function polymod(values) {
  const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= generators[i];
  }
  return chk >>> 0;
}
function convertBits(data) {
  let acc = 0, bits = 0;
  const out = [], maxAcc = (1 << 12) - 1;
  for (const value of data) {
    if (value < 0 || (value >>> 5) !== 0) stop('Invalid address data.');
    acc = ((acc << 5) | value) & maxAcc; bits += 5;
    while (bits >= 8) { bits -= 8; out.push((acc >>> bits) & 255); }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 255) !== 0) stop('Invalid address padding.');
  return out;
}
function ase1ToHex(address) {
  const alphabet = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const normalized = String(address).toLowerCase();
  const sep = normalized.lastIndexOf('1');
  if (sep < 1 || normalized.slice(0, sep) !== 'ase') stop('Invalid Asentum address prefix.');
  const encoded = normalized.slice(sep + 1);
  const values = [...encoded].map((char) => {
    const index = alphabet.indexOf(char);
    if (index < 0) stop('Invalid Bech32 character.');
    return index;
  });
  const hrp = 'ase';
  const expanded = [...hrp].map(c => c.charCodeAt(0) >>> 5).concat([0], [...hrp].map(c => c.charCodeAt(0) & 31));
  if (polymod(expanded.concat(values)) !== 1) stop('Invalid Asentum address checksum.');
  const bytes = convertBits(values.slice(0, -6));
  if (bytes.length !== 20) stop('Invalid Asentum address payload.');
  return '0x' + bytes.map(b => b.toString(16).padStart(2, '0')).join('');
}
function parseText(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch {}
  const start = raw.search(/[\[{]/);
  const end = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
  if (start >= 0 && end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)); } catch {}
  }
  return raw;
}
function unwrap(result, name) {
  if (result?.isError) stop(name + ': ' + (result.content || []).map(x => x.text || '').join('\n'));
  if (result?.structuredContent != null) return result.structuredContent;
  const text = (result?.content || []).filter(x => x.type === 'text').map(x => x.text).join('\n');
  return text ? parseText(text) : result;
}
function rowsOf(value) {
  if (Array.isArray(value)) return value;
  for (const path of ['rows', 'transactions', 'items']) if (Array.isArray(value?.[path])) return value[path];
  if (Array.isArray(value?.data?.rows)) return value.data.rows;
  if (Array.isArray(value?.result?.rows)) return value.result.rows;
  return null;
}
function totalOf(value) {
  const n = Number(value?.total ?? value?.totalCount ?? value?.data?.total ?? value?.result?.total);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function hashOf(row) {
  return String(row.hash ?? row.tx_hash ?? row.transactionHash ?? row.txHash ?? '').trim();
}
function findEvents(value, found = [], seen = new Set()) {
  if (!value || typeof value !== 'object') return found;
  if (Array.isArray(value)) {
    for (const item of value) findEvents(item, found, seen);
    return found;
  }
  const name = value.eventName ?? value.event ?? value.name ?? value.signature;
  if (name === 'PlayPresalePurchased') {
    let args = value.args ?? value.fields ?? value.payload ?? value.data ?? value;
    if (typeof args === 'string') args = parseText(args);
    const index = value.logIndex ?? value.eventIndex ?? found.length;
    if (args && typeof args === 'object' && !seen.has(String(index))) {
      seen.add(String(index));
      found.push({ args, logIndex: value.logIndex ?? value.eventIndex ?? null, raw: value });
    }
  }
  for (const [key, child] of Object.entries(value)) {
    if (key !== 'raw' && key !== 'source') findEvents(child, found, seen);
  }
  return found;
}
function digits(value, label) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) stop('Missing/invalid ' + label + ' in purchase event.');
  return text;
}
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  }));
  return results;
}

function format18(value) {
  const amount = BigInt(value);
  const whole = amount / 1000000000000000000n;
  const fraction = (amount % 1000000000000000000n)
    .toString().padStart(18, '0').replace(/0+$/, '');
  return whole.toLocaleString('en-US') + (fraction ? '.' + fraction : '');
}

async function getReceiptWithRetry(client, hash, attempts = 5) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return unwrap(await client.callTool({
        name: 'get_receipt',
        arguments: { hash, finalizedOnly: true },
      }), 'get_receipt ' + hash);
    } catch (error) {
      lastError = error;
      const message = error?.message || String(error);
      const rateLimited = /RATE_LIMITED|rate limited|HTTP 429|\\b429\\b/i.test(message);
      if (!rateLimited || attempt === attempts - 1) throw error;
      const delayMs = 1200 * (attempt + 1);
      console.warn('[PLAY export] Rate limited for ' + hash + '; retry ' + (attempt + 1) + '/' + (attempts - 1) + ' after ' + delayMs + 'ms');
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError || new Error('Receipt retry attempts exhausted.');
}

let client, transport;
const result = {
  generatedAt: new Date().toISOString(),
  network: 'Asentum testnet',
  chainId: 1423,
  saleContract: SALE,
  testWallet: TEST_WALLET,
  transactionRows: 0,
  pagesFetched: 0,
  successfulReceipts: 0,
  revertedTransactions: [],
  unresolvedReceipts: [],
  malformedPurchaseEvents: [],
  events: [],
};

try {
  transport = new StdioClientTransport({
    command: 'npx',
    args: ['--yes', '@asentum/mcp@0.2.0'],
    stderr: 'pipe',
  });
  client = new Client({ name: 'ase-play-presale-export', version: '1.0.0' });
  await client.connect(transport);

  const toolList = await client.listTools();
  const available = new Set((toolList.tools || []).map(t => t.name));
  for (const name of ['get_chain_status', 'list_address_txs', 'get_receipt']) {
    if (!available.has(name)) stop('Missing required Asentum read tool: ' + name);
  }

  const chain = unwrap(await client.callTool({ name: 'get_chain_status', arguments: {} }), 'get_chain_status');
  result.chainStatus = chain;
  const chainString = JSON.stringify(chain);
  if (!chainString.includes('1423') && !chainString.toLowerCase().includes('0x58f')) {
    stop('The connected chain did not confirm Asentum testnet chain ID 1423.');
  }

  const txRows = [];
  let page = 1, reportedTotal = null;
  while (page <= 1000) {
    const response = unwrap(await client.callTool({
      name: 'list_address_txs',
      arguments: { address: SALE, includeStats: page === 1, page, role: 'to', size: PAGE_SIZE },
    }), 'list_address_txs page ' + page);
    const rows = rowsOf(response);
    if (!rows) stop('Unexpected list_address_txs response: ' + JSON.stringify(response).slice(0, 2000));
    if (page === 1) reportedTotal = totalOf(response);
    txRows.push(...rows);
    result.pagesFetched = page;
    if (rows.length === 0 || rows.length < PAGE_SIZE) break;
    if (reportedTotal !== null && txRows.length >= reportedTotal) break;
    page += 1;
  }
  if (page > 1000) stop('Pagination safety limit reached; export incomplete.');

  result.reportedTotal = reportedTotal;
  result.transactionRows = txRows.length;
  const uniqueRows = [...new Map(txRows.map(row => [hashOf(row).toLowerCase(), row])).values()]
    .filter(row => hashOf(row));
  result.uniqueTransactions = uniqueRows.length;

  const receipts = await mapLimit(uniqueRows, 2, async row => {
    const hash = hashOf(row);
    try {
      const receipt = await getReceiptWithRetry(client, hash);
      if (!receipt) {
        result.unresolvedReceipts.push({ hash, reason: 'Empty receipt response', blockNumber: row.block_number ?? null });
        return null;
      }
      if (receipt.success === false || receipt.status === '0x0') {
        result.revertedTransactions.push({ hash, reason: receipt.error || 'Transaction reverted', blockNumber: receipt.blockNumber ?? row.block_number ?? null });
        return null;
      }
      result.successfulReceipts += 1;
      return { row, receipt };
    } catch (error) {
      const reason = error?.message || String(error);
      const failure = { hash, reason, blockNumber: row.block_number ?? null };
      if (/contract call failed|execution reverted|transaction reverted/i.test(reason)) {
        result.revertedTransactions.push(failure);
      } else {
        result.unresolvedReceipts.push(failure);
      }
      return null;
    }
  });

  const eventKeys = new Set();
  for (const item of receipts) {
    if (!item) continue;
    const hash = hashOf(item.row);
    const events = findEvents(item.receipt);
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      try {
        const buyerInput = String(event.args.buyer ?? '').trim().toLowerCase();
        const buyer = /^0x[0-9a-f]{40}$/.test(buyerInput) ? buyerInput : ase1ToHex(buyerInput);
        if (!/^0x[0-9a-f]{40}$/.test(buyer)) stop('Invalid event buyer.');
        const buyerAsentum = buyerInput.startsWith('ase1') ? buyerInput : null;
        const playAmount = digits(event.args.playAmount, 'playAmount');
        const principalAseWei = digits(event.args.principalAseWei, 'principalAseWei');
        const feeAseWei = digits(event.args.feeAseWei, 'feeAseWei');
        const totalPaidAseWei = digits(event.args.totalPaidAseWei, 'totalPaidAseWei');
        const eventIndex = event.logIndex;
        const dedupe = hash.toLowerCase() + ':' + String(eventIndex ?? i);
        if (eventKeys.has(dedupe)) continue;
        eventKeys.add(dedupe);
        result.events.push({
          transactionHash: hash,
          blockNumber: item.receipt.blockNumber ?? item.row.block_number ?? null,
          timestamp: item.row.timestamp ?? null,
          eventIndex,
          buyer,
          buyerAsentum,
          playAmount,
          principalAseWei,
          feeAseWei,
          totalPaidAseWei,
          walletAllocation: event.args.walletAllocation == null ? null : String(event.args.walletAllocation),
          totalSold: event.args.totalSold == null ? null : String(event.args.totalSold),
          rawEvent: event.raw,
        });
      } catch (error) {
        result.malformedPurchaseEvents.push({
          transactionHash: hash,
          reason: error?.message || String(error),
          rawEvent: event.raw,
        });
      }
    }
  }

  const testWalletHex = ase1ToHex(TEST_WALLET);
  const gross = result.events.reduce((sum, e) => sum + BigInt(e.playAmount), 0n);
  const testAmount = result.events
    .filter(e => e.buyer === testWalletHex)
    .reduce((sum, e) => sum + BigInt(e.playAmount), 0n);
  const genuine = gross - testAmount;
  const principalGross = result.events.reduce((sum, event) => sum + BigInt(event.principalAseWei), 0n);
  const feesGross = result.events.reduce((sum, event) => sum + BigInt(event.feeAseWei), 0n);
  const paymentGross = result.events.reduce((sum, event) => sum + BigInt(event.totalPaidAseWei), 0n);
  const allocationMap = new Map();
  for (const event of result.events) {
    const current = allocationMap.get(event.buyer) || { amount: 0n, buyerAsentum: event.buyerAsentum };
    current.amount += BigInt(event.playAmount);
    if (!current.buyerAsentum && event.buyerAsentum) current.buyerAsentum = event.buyerAsentum;
    allocationMap.set(event.buyer, current);
  }
  const genuineBuyers = [...allocationMap.entries()]
    .filter(([buyer]) => buyer !== testWalletHex)
    .map(([buyer, record]) => ({
      buyer,
      buyerAsentum: record.buyerAsentum,
      allocation: record.amount.toString(),
    }))
    .sort((a, b) => a.buyer.localeCompare(b.buyer));

  result.reconciliation = {
    expectedOldSaleTotalBaseUnits: EXPECTED_GROSS.toString(),
    exportedGrossPlayBaseUnits: gross.toString(),
    grossMatchesOnChainSnapshot: gross === EXPECTED_GROSS,
    testWalletHex,
    expectedTestWalletAllocationBaseUnits: EXPECTED_TEST.toString(),
    exportedTestWalletAllocationBaseUnits: testAmount.toString(),
    testWalletMatchesExpected: testAmount === EXPECTED_TEST,
    genuineBuyerPlayBaseUnits: genuine.toString(),
    genuineBuyerPlay: format18(genuine),
    genuineBuyerCount: genuineBuyers.length,
    purchaseEventCount: result.events.length,
    successfulReceiptCount: result.successfulReceipts,
    revertedTransactionCount: result.revertedTransactions.length,
    unresolvedReceiptCount: result.unresolvedReceipts.length,
    malformedEventCount: result.malformedPurchaseEvents.length,
    principalAseWeiFromEvents: principalGross.toString(),
    principalASEFromEvents: format18(principalGross),
    feesAseWeiFromEvents: feesGross.toString(),
    feesASEFromEvents: format18(feesGross),
    totalPaidAseWeiFromEvents: paymentGross.toString(),
    totalPaidASEFromEvents: format18(paymentGross),
  };
  result.genuineBuyerManifest = genuineBuyers;

  await mkdir(OUT, { recursive: true });
  await writeFile(OUT + '/old-sale-purchase-events.json', JSON.stringify(result, null, 2) + '\n');
  const summary = {
    generatedAt: result.generatedAt,
    network: result.network,
    chainId: result.chainId,
    saleContract: result.saleContract,
    pagesFetched: result.pagesFetched,
    transactionRows: result.transactionRows,
    uniqueTransactions: result.uniqueTransactions,
    successfulReceipts: result.successfulReceipts,
    revertedTransactionCount: result.revertedTransactions.length,
    reconciliation: result.reconciliation,
    complete: result.unresolvedReceipts.length === 0 &&
      result.malformedPurchaseEvents.length === 0 &&
      result.events.length > 0 &&
      gross === EXPECTED_GROSS &&
      testAmount === EXPECTED_TEST,
  };
  await writeFile(OUT + '/summary.json', JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.complete) stop('Export incomplete or unreconciled. Do not import allocations yet.');
} finally {
  try { await client?.close(); } catch {}
  try { await transport?.close(); } catch {}
}
