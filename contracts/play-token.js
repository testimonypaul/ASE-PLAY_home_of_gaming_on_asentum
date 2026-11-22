// ASE-PLAY fixed-supply $PLAY ARC-20 token with an explicit holder burn extension.
// TESTNET FIRST. Replace INITIALIZER_ADDRESS with the same owner's lowercase 0x address
// used in contracts/play-presale.js before deploying this token.
//
// Standard ARC-20 surface: name, symbol, decimals, totalSupply, balanceOf,
// allowance, transfer, approve, transferFrom and one-shot init.
// Presale extension: supportsPlayPresaleBurn() and burn(amount).
// Normal transfers to 0x0 are rejected as required by ARC-20.

const ZERO = '0x' + '0'.repeat(40);
const INITIALIZER_ADDRESS = 'REPLACE_WITH_DEPLOYER_HEX_ADDRESS';
const UNIT = 10n ** 18n;
const FIXED_SUPPLY = 100_000_000n * UNIT;
const TOKEN_NAME = 'ASE-PLAY Community Token';
const TOKEN_SYMBOL = 'PLAY';
const TOKEN_DECIMALS = 18;

function tokenAddress(value, label) {
  const address = String(value || '').toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(address), label + ' must be a 20-byte 0x address');
  return address;
}
function requireInitialized() {
  assert(Boolean(storage.get('meta:name')), 'PLAY token is not initialized');
}
function readBalance(address) {
  return BigInt(storage.get('balance:' + address) || '0');
}
function readAllowance(owner, spender) {
  return BigInt(storage.get('allowance:' + owner + ':' + spender) || '0');
}

({
  init(name, symbol, decimals, initialSupply) {
    assert(!storage.get('meta:name'), 'already initialized');
    const initializer = String(INITIALIZER_ADDRESS || '').toLowerCase();
    assert(/^0x[0-9a-f]{40}$/.test(initializer) && initializer !== ZERO, 'replace INITIALIZER_ADDRESS with the intended owner hex address before deployment');
    assert(String(msg.sender).toLowerCase() === initializer, 'only the configured initializer wallet may initialize PLAY');
    assert(typeof name === 'string' && name === TOKEN_NAME, 'token name must match the fixed PLAY metadata');
    assert(typeof symbol === 'string' && symbol === TOKEN_SYMBOL, 'token symbol must be PLAY');
    const suppliedDecimals = BigInt(String(decimals));
    const suppliedInitialSupply = BigInt(String(initialSupply));
    assert(suppliedDecimals === BigInt(TOKEN_DECIMALS), 'PLAY decimals are fixed at 18');
    assert(suppliedInitialSupply === FIXED_SUPPLY, 'PLAY initial supply is fixed at 100,000,000 tokens');
    storage.set('meta:name', TOKEN_NAME);
    storage.set('meta:owner', initializer);
    storage.set('meta:symbol', TOKEN_SYMBOL);
    storage.set('meta:decimals', String(TOKEN_DECIMALS));
    storage.set('meta:totalSupply', FIXED_SUPPLY.toString());
    storage.set('balance:' + initializer, FIXED_SUPPLY.toString());
    emit('Transfer', { from: ZERO, to: initializer, value: FIXED_SUPPLY.toString() });
    emit('PlayTokenInitialized', { owner: initializer, name: TOKEN_NAME, symbol: TOKEN_SYMBOL, decimals: String(TOKEN_DECIMALS), totalSupply: FIXED_SUPPLY.toString() });
    return true;
  },
  name() { return storage.get('meta:name') || ''; },
  owner() { return storage.get('meta:owner') || ''; },
  symbol() { return storage.get('meta:symbol') || ''; },
  decimals() { return storage.get('meta:decimals') || '0'; },
  totalSupply() { return storage.get('meta:totalSupply') || '0'; },
  balanceOf(address) {
    const wallet = tokenAddress(address, 'wallet');
    return readBalance(wallet).toString();
  },
  allowance(ownerAddress, spenderAddress) {
    const owner = tokenAddress(ownerAddress, 'owner');
    const spender = tokenAddress(spenderAddress, 'spender');
    return readAllowance(owner, spender).toString();
  },
  transfer(destination, amountUnits) {
    requireInitialized();
    const from = tokenAddress(msg.sender, 'sender');
    const to = tokenAddress(destination, 'recipient');
    assert(to !== ZERO, 'transfer to zero address');
    const amount = BigInt(String(amountUnits));
    assert(amount >= 0n, 'amount must be non-negative');
    const fromBalance = readBalance(from);
    assert(fromBalance >= amount, 'insufficient PLAY balance');
    storage.set('balance:' + from, (fromBalance - amount).toString());
    const toBalance = readBalance(to);
    storage.set('balance:' + to, (toBalance + amount).toString());
    emit('Transfer', { from, to, value: amount.toString() });
    return true;
  },
  approve(spenderAddress, amountUnits) {
    requireInitialized();
    const owner = tokenAddress(msg.sender, 'owner');
    const spender = tokenAddress(spenderAddress, 'spender');
    const amount = BigInt(String(amountUnits));
    assert(amount >= 0n, 'amount must be non-negative');
    storage.set('allowance:' + owner + ':' + spender, amount.toString());
    emit('Approval', { owner, spender, value: amount.toString() });
    return true;
  },
  transferFrom(fromAddress, destination, amountUnits) {
    requireInitialized();
    const owner = tokenAddress(fromAddress, 'owner');
    const spender = tokenAddress(msg.sender, 'spender');
    const to = tokenAddress(destination, 'recipient');
    assert(to !== ZERO, 'transfer to zero address');
    const amount = BigInt(String(amountUnits));
    assert(amount >= 0n, 'amount must be non-negative');
    const allowanceKey = 'allowance:' + owner + ':' + spender;
    const allowed = readAllowance(owner, spender);
    assert(allowed >= amount, 'allowance exceeded');
    const ownerBalance = readBalance(owner);
    assert(ownerBalance >= amount, 'insufficient PLAY balance');
    const nextAllowance = allowed - amount;
    storage.set(allowanceKey, nextAllowance.toString());
    emit('Approval', { owner, spender, value: nextAllowance.toString() });
    storage.set('balance:' + owner, (ownerBalance - amount).toString());
    const receiverBalance = readBalance(to);
    storage.set('balance:' + to, (receiverBalance + amount).toString());
    emit('Transfer', { from: owner, to, value: amount.toString() });
    return true;
  },
  supportsPlayPresaleBurn() {
    requireInitialized();
    return true;
  },
  burn(amountUnits) {
    requireInitialized();
    const holder = tokenAddress(msg.sender, 'burn holder');
    const amount = BigInt(String(amountUnits));
    assert(amount > 0n, 'burn amount must be positive');
    const balance = readBalance(holder);
    assert(balance >= amount, 'insufficient PLAY balance to burn');
    const supply = BigInt(storage.get('meta:totalSupply') || '0');
    assert(supply >= amount, 'burn exceeds total supply');
    storage.set('balance:' + holder, (balance - amount).toString());
    storage.set('meta:totalSupply', (supply - amount).toString());
    emit('Transfer', { from: holder, to: ZERO, value: amount.toString() });
    emit('PlayTokensBurned', { holder, amount: amount.toString(), totalSupply: (supply - amount).toString() });
    return true;
  },
});
