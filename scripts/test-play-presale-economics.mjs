import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const presale = readFileSync(new URL('../contracts/play-presale.js', import.meta.url), 'utf8');
const token = readFileSync(new URL('../contracts/play-token.js', import.meta.url), 'utf8');

const ASE = 10n ** 18n;
const PLAY = 10n ** 18n;

function constant(source, name) {
  const match = source.match(new RegExp('const ' + name + ' = ([^;]+);'));
  assert.ok(match, 'Missing contract constant: ' + name);
  const expression = match[1].trim();
  const factors = expression.split('*').map((factor) => factor.trim());
  let value = 1n;
  for (const factor of factors) {
    if (factor === 'ASE_UNIT') {
      value *= ASE;
      continue;
    }
    const literal = factor.match(/^([0-9_]+)n$/);
    assert.ok(literal, 'Unsupported BigInt factor for ' + name + ': ' + factor);
    value *= BigInt(literal[1].replaceAll('_', ''));
  }
  return value;
}
const total = constant(presale, 'TOTAL_SUPPLY_PLAY');
const team = constant(presale, 'TEAM_RESERVE_PLAY');
const future = constant(presale, 'FUTURE_ACTIVITIES_RESERVE_PLAY');
const liquidityPlan = constant(presale, 'INITIAL_LIQUIDITY_PLAY');
const saleAllocation = constant(presale, 'SALE_ALLOCATION_PLAY');
const priceNumerator = constant(presale, 'SALE_PRICE_NUMERATOR');
const priceDenominator = constant(presale, 'SALE_PRICE_DENOMINATOR');
const feeBps = constant(presale, 'PURCHASE_FEE_BPS');
const minBase = constant(presale, 'MIN_BASE_PURCHASE_ASE');
const maxBase = constant(presale, 'MAX_BASE_PURCHASE_ASE');
const walletGrossCap = constant(presale, 'WALLET_GROSS_CAP_ASE');
const hardCap = constant(presale, 'SALE_HARD_CAP_ASE');
const saleDuration = constant(presale, 'SALE_DURATION_MS');
const week = constant(presale, 'WEEK_MS');

const fee = (base) => (base * feeBps + 9_999n) / 10_000n;
const quote = (base) => (base * priceDenominator * PLAY) / (priceNumerator * ASE);

assert.equal(total, 100_000_000n, 'total supply must remain 100M PLAY');
assert.equal(team + future + saleAllocation, total, 'allocations must sum to total supply');
assert.equal(team, 20_000_000n, 'team reserve must remain 20M');
assert.equal(future, 15_000_000n, 'future reserve must remain 15M');
assert.equal(saleAllocation, 65_000_000n, 'presale allocation must remain 65M');
assert.equal(liquidityPlan, 2_000_000n, 'liquidity plan must remain 2M PLAY');
assert.ok(liquidityPlan <= team, 'planned LP PLAY must come from team reserve');
assert.equal(priceNumerator, 1n);
assert.equal(priceDenominator, 200n, 'price must remain 0.005 ASE per PLAY');
assert.equal(feeBps, 800n, 'fee must remain 8% on top');
assert.equal(minBase, 5n * ASE, 'minimum base buy must remain 5 ASE');
assert.equal(maxBase, 50_000n * ASE, 'per-transaction base maximum mismatch');
assert.equal(walletGrossCap, 50_000n * ASE, 'wallet lifetime gross cap mismatch');
assert.equal(hardCap, 325_000n * ASE, 'base proceeds hard cap mismatch');
assert.equal(saleDuration, 7n * 24n * 60n * 60n * 1000n, 'presale must run seven days');
assert.equal(week, 7n * 24n * 60n * 60n * 1000n, 'vesting weeks must be seven days');

const fiveAse = 5n * ASE;
assert.equal(quote(fiveAse), 1_000n * PLAY, '5 ASE must quote 1,000 PLAY');
assert.equal(fee(fiveAse), 400_000_000_000_000_000n, '5 ASE fee must be 0.4 ASE');
assert.equal(fiveAse + fee(fiveAse), 5_400_000_000_000_000_000n, '5 ASE base must require 5.4 ASE gross');
const fiveAseTokens = quote(fiveAse);
const fiveAseImmediate = fiveAseTokens / 2n;
const fiveAseLocked = fiveAseTokens - fiveAseImmediate;
assert.equal(fiveAseImmediate, 500n * PLAY, 'half of first purchase must be immediate');
assert.equal(fiveAseLocked, 500n * PLAY, 'half of first purchase must be locked');
assert.equal(fiveAseLocked / 5n, 100n * PLAY, 'each weekly tranche must equal 100 PLAY');

const hundredAse = 100n * ASE;
assert.equal(quote(hundredAse), 20_000n * PLAY);
assert.equal(fee(hundredAse), 8n * ASE);
assert.equal(hundredAse + fee(hundredAse), 108n * ASE);

const maxBaseWithinWalletCap = walletGrossCap * 10_000n / (10_000n + feeBps);
assert.equal(maxBaseWithinWalletCap + fee(maxBaseWithinWalletCap), walletGrossCap, 'gross wallet cap should be reachable exactly');
assert.equal(maxBaseWithinWalletCap + 1n + fee(maxBaseWithinWalletCap + 1n), walletGrossCap + 1n, 'next wei must exceed gross wallet cap');

assert.equal(quote(hardCap), saleAllocation * PLAY, 'hard cap must buy exactly the 65M sale allocation');
assert.equal(hardCap + fee(hardCap), 351_000n * ASE, 'full-sale gross receipts must equal 351,000 ASE');

const targetPoolAse = 2_000_000n * 75n / 10_000n * ASE;
assert.equal(targetPoolAse, 15_000n * ASE, '2M PLAY at 0.0075 ASE/PLAY requires 15K ASE');

assert.match(token, /const FIXED_SUPPLY = 100_000_000n \* UNIT;/, 'PLAY token must hardcode 100M supply');
assert.match(token, /init\(name, symbol, decimals, initialSupply\)/, 'PLAY token init must match the ARC-20 standard signature');
assert.match(token, /suppliedInitialSupply === FIXED_SUPPLY/, 'PLAY token init must enforce the fixed 100M supply');
assert.match(token, /suppliedDecimals === BigInt\(TOKEN_DECIMALS\)/, 'PLAY token init must enforce fixed 18 decimals');
assert.match(token, /name === TOKEN_NAME/, 'PLAY token init must enforce the fixed name');
assert.match(token, /symbol === TOKEN_SYMBOL/, 'PLAY token init must enforce the fixed symbol');
assert.match(token, /owner\(\) \{ return storage\.get\('meta:owner'\) \|\| ''; \}/, 'PLAY token must expose its initializer owner');
assert.match(token, /supportsPlayPresaleBurn\(\)/, 'PLAY token must advertise the presale burn extension');
assert.match(token, /burn\(amountUnits\)/, 'PLAY token must implement burn(amount)');
assert.match(token, /assert\(to !== ZERO, 'transfer to zero address'\)/, 'standard transfers to zero must revert');
assert.doesNotMatch(token, /\bmint\s*\(/, 'PLAY token must not expose a mint method');

assert.match(presale, /assert\(tokenOwner === initializer, 'PLAY token and presale must use the same initialized owner wallet'\)/);
assert.match(presale, /storage\.set\('saleClosedAtMs', String\(chain\.blockTimestamp\)\)/, 'early sellout must record the real close time');
assert.match(presale, /buyerTrancheUnits:/, 'each buyer needs stable accrued weekly tranche amounts');
assert.match(presale, /const ends = effectiveSaleCloseAtMs\(\)/, 'claim timing must use the actual close time');
assert.match(presale, /const unsold = saleAllocationUnits\(\) - sold;/, 'finalizer must only count genuinely unsold presale tokens');
assert.match(presale, /token\.burn\(burnAmount\.toString\(\)\)/, 'finalizer must use the explicit token burn extension');
assert.doesNotMatch(presale, /token\.transfer\(ZERO/, 'finalizer must not use a zero-address transfer as burn');
assert.match(presale, /recipient !== msg\.contractAddress && recipient !== get\('token'\)/, 'liquidity recipient must not be either contract');
assert.match(presale, /function requireOwner\(\)/, 'owner actions need an authorization helper');
assert.match(presale, /assert\(String\(msg\.sender\)\.toLowerCase\(\) === get\('owner'\)/, 'owner checks must normalize address case');

console.log('PLAY presale source/economics checks passed.');
