// ASE-PLAY $PLAY FLIP V5 — resolver-free permissionless settlement.
// No resolver, house wallet, seed-provider wallet, or external signer is used.
// TESTNET ONLY: block timestamp/number entropy is predictable/manipulable.
// This is not VRF or cryptographically secure randomness. Do not use for
// real-value wagering or mainnet without a secure randomness redesign/audit.

const PLAY_TOKEN='0x2bda01c4e1d6d61652a1646734c9035fdd5d9783';
const PLAY_TOKEN_ASE1='ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp';
const UNIT=10n**18n, MIN_HOLDING=5000n*UNIT, MIN_STAKE=500n*UNIT;
const MAX_STAKE=10000n*UNIT, MAX_GROSS_PAYOUT=50000n*UNIT;
const ALLOWED_STAKES=['500','1000','2000','5000','10000'];
const MULTIPLIERS=[150n,200n,250n,300n,450n,500n];
const SETTLE_DELAY_BLOCKS=3n, ZERO_ADDRESS='0x'+'0'.repeat(40);

function _sha256hex(ascii) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
    0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = [];
  for (let i = 0; i < ascii.length; i++) {
    const c = ascii.charCodeAt(i);
    assert(c < 128, 'SHA-256 input must be ASCII');
    bytes.push(c);
  }
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  for (const word of [hi, bitLen >>> 0]) {
    bytes.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
  }
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let t = 0; t < 16; t++) {
      const j = off + t * 4;
      W[t] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}


const lc=v=>String(v||'').toLowerCase();
const HEX_ADDR=/^0x[0-9a-f]{40}$/;
const BECH32_CHARS='qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GEN=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3];
function _normAddr(value){
 const a=lc(value);if(HEX_ADDR.test(a))return a;
 assert(/^ase1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(a),'bad address');
 const data=[];for(let i=4;i<a.length;i++)data.push(BECH32_CHARS.indexOf(a.charAt(i)));
 const vals=[3,3,3,0,1,19,5].concat(data);let chk=1;
 for(const v of vals){const top=chk>>>25;chk=(((chk&0x1ffffff)<<5)^v)>>>0;for(let i=0;i<5;i++)if((top>>>i)&1)chk=(chk^BECH32_GEN[i])>>>0;}
 assert(chk===1,'address checksum invalid');
 let acc=0,bits=0,hex='';for(let j=0;j<32;j++){acc=(acc<<5)|data[j];bits+=5;while(bits>=8){bits-=8;hex+=((acc>>bits)&255).toString(16).padStart(2,'0');acc&=(1<<bits)-1;}}
 return '0x'+hex;
}
function _big(k){return BigInt(storage.get(k)||'0');}
function _setBig(k,v){storage.set(k,BigInt(v).toString());}
function _owner(){assert(_normAddr(msg.sender)===storage.get('owner'),'owner only');}
function _balance(){return BigInt(E(PLAY_TOKEN).balanceOf(storage.get('self')));}
function _pull(from,amount){
 const before=_balance();
 assert(E(PLAY_TOKEN).transferFrom(_normAddr(from),storage.get('self'),amount.toString())===true,'PLAY transferFrom failed; approve this contract first');
 assert(_balance()-before===amount,'non-exact PLAY transfer unsupported');
}
function _pay(to,amount){if(amount>0n)assert(E(PLAY_TOKEN).transfer(_normAddr(to),amount.toString())===true,'PLAY payout failed');}
function _round(id){const raw=storage.get('round:'+String(id));assert(raw,'unknown play');return JSON.parse(raw);}
function _save(r){storage.set('round:'+r.id,JSON.stringify(r));}
function _roll(r){
 const input='ase-play-v5|'+String(chain.blockTimestamp)+'|'+String(chain.blockNumber)+'|'+r.player+'|'+r.playerSeed+'|'+r.id;
 return BigInt('0x'+_sha256hex(input))%10000n;
}
function _settle(r){
 assert(r.status==='pending','play is not pending');
 assert(BigInt(chain.blockNumber)>=BigInt(r.settleAfterBlock),'settlement is not mature yet');
 const actual=_balance(),reserved=_big('reserved'),reserve=BigInt(r.maxPayout);
 assert(reserved>=reserve,'reserved liability underflow');
 assert(actual>=reserved,'PLAY balance below pending player reserves');
 const roll=_roll(r),won=roll<BigInt(r.winChanceBps),payout=won?reserve:0n;
 assert(actual-payout>=reserved-reserve,'payout would breach other pending reserves');
 _setBig('reserved',reserved-reserve);_setBig('pendingCount',_big('pendingCount')-1n);
 storage.delete('open:'+r.player);
 r.status=won?'won':'lost';r.won=won;r.roll=roll.toString();r.payout=payout.toString();
 r.settledAt=String(chain.blockTimestamp);r.settlementBlock=String(chain.blockNumber);
 r.settledBy=_normAddr(msg.sender);_save(r);_pay(r.player,payout);
 emit('PlaySettled',{id:r.id,player:r.player,status:r.status,won,roll:r.roll,
  winChanceBps:r.winChanceBps,stake:r.stake,multiplierHundredths:r.multiplierHundredths,
  payout:payout.toString(),settlementBlock:r.settlementBlock});
 return {id:r.id,status:r.status,won,roll:r.roll,payout:payout.toString()};
}

({
 init(){
  assert(!storage.get('initialized'),'already initialized');
  const owner=_normAddr(msg.sender),self=_normAddr(msg.contractAddress);
  assert(owner!==ZERO_ADDRESS&&self!==ZERO_ADDRESS,'invalid owner or contract address');
  storage.set('initialized','1');storage.set('owner',owner);storage.set('self',self);
  storage.set('paused','0');storage.set('reserved','0');storage.set('pendingCount','0');storage.set('rounds','0');
  emit('PlayFlipV5Initialized',{owner,token:PLAY_TOKEN_ASE1,resolver:null,house:null,seedProvider:null,
   feeBps:'0',houseEdgeBps:'0',randomness:'block-timestamp-number-sha256-testnet-only'});
  return 'initialized';
 },
 playPlay(playId,playerSeed,amount,multiplierHundredths){
  assert(storage.get('initialized')==='1','not initialized');
  assert(storage.get('paused')!=='1','new PLAY wagers are paused');
  assert(BigInt(msg.value||0n)===0n,'PLAY wager does not accept native ASE');
  const player=_normAddr(msg.sender);
  assert(BigInt(E(PLAY_TOKEN).balanceOf(player))>=MIN_HOLDING,'wallet must hold at least 5,000 PLAY');
  const id=String(playId||''),seed=lc(playerSeed);
  assert(/^[0-9a-f]{32,64}$/.test(id),'playId must be 32..64 lowercase hex');
  assert(/^[0-9a-f]{16,128}$/.test(seed),'playerSeed must be 16..128 lowercase hex');
  assert(!storage.get('round:'+id),'playId already used');
  assert(!storage.get('open:'+player),'settle your existing PLAY round first');
  const stake=BigInt(amount),mult=BigInt(multiplierHundredths);
  assert(stake>=MIN_STAKE&&stake<=MAX_STAKE&&stake%UNIT===0n&&ALLOWED_STAKES.includes((stake/UNIT).toString()),
   'stake must be 500, 1,000, 2,000, 5,000 or 10,000 PLAY');
  assert(MULTIPLIERS.includes(mult),'unsupported multiplier');
  const maxPayout=stake*mult/100n;
  assert(maxPayout>0n&&maxPayout<=MAX_GROSS_PAYOUT,'maximum payout exceeds 50,000 PLAY');
  const reserved=_big('reserved'),before=_balance();
  assert(before>=reserved,'PLAY balance below existing reserves');
  assert(before+stake>=reserved+maxPayout,'PLAY bankroll cannot cover maximum payout');
  _pull(player,stake);
  const after=_balance();assert(after>=reserved+maxPayout,'bankroll cannot cover this round');
  const created=BigInt(chain.blockNumber),settleAt=created+SETTLE_DELAY_BLOCKS;
  const r={id,player,playerSeed:seed,stake:stake.toString(),multiplierHundredths:mult.toString(),
   winChanceBps:(1000000n/mult).toString(),maxPayout:maxPayout.toString(),
   createdBlock:created.toString(),settleAfterBlock:settleAt.toString(),refundAfterBlock:'0',
   status:'pending',payout:'0',won:null};
  _setBig('reserved',reserved+maxPayout);_setBig('pendingCount',_big('pendingCount')+1n);
  _setBig('rounds',_big('rounds')+1n);storage.set('open:'+player,id);_save(r);
  emit('PlayOpened',{id,player,token:PLAY_TOKEN_ASE1,stake:r.stake,
   multiplierHundredths:r.multiplierHundredths,winChanceBps:r.winChanceBps,
   maxPayout:r.maxPayout,createdBlock:r.createdBlock,settleAfterBlock:r.settleAfterBlock});
  return {id,status:'pending',settleAfterBlock:r.settleAfterBlock,refundAfterBlock:'0'};
 },
 // Permissionless: player or any caller may settle; no privileged wallet exists.
 settlePlay(playId){return _settle(_round(playId));},
 getPlay(playId){const raw=storage.get('round:'+String(playId));return raw?JSON.parse(raw):null;},
 getAccounting(){
  // Self-contained read-only method: no storage writes and no events.
  const actual=BigInt(E(PLAY_TOKEN).balanceOf(storage.get('self')));
  const reserved=BigInt(storage.get('reserved')||'0');
  return {initialized:storage.get('initialized')==='1',paused:storage.get('paused')==='1',
   actualBalance:actual.toString(),contractBalance:actual.toString(),
   trackedBalanceBaseUnits:actual.toString(),trackedBank:actual.toString(),
   reservedPayoutBaseUnits:reserved.toString(),reserved:reserved.toString(),
   ledgerInvariantOk:actual>=reserved,accountingInvariantOk:actual>=reserved,
   pendingCount:storage.get('pendingCount')||'0',totalRounds:storage.get('rounds')||'0',
   tokenAddress:PLAY_TOKEN_ASE1,feeBps:'0',houseEdgeBps:'0',
   randomness:'block-timestamp-number-sha256-testnet-only',settleDelayBlocks:SETTLE_DELAY_BLOCKS.toString()};
 },
 getConfig(){return {tokenAddress:PLAY_TOKEN_ASE1,minHolding:MIN_HOLDING.toString(),
  minStake:MIN_STAKE.toString(),maxStake:MAX_STAKE.toString(),maxGrossPayout:MAX_GROSS_PAYOUT.toString(),
  allowedMultipliers:MULTIPLIERS.map(String),settleDelayBlocks:SETTLE_DELAY_BLOCKS.toString(),
  feeBps:'0',houseEdgeBps:'0',randomness:'block-timestamp-number-sha256-testnet-only'};},
 getOwner(){return storage.get('owner')||null;},
 getPaused(){return storage.get('paused')==='1';},
 setPaused(paused){_owner();assert(paused===true||paused===false,'paused must be boolean');
  storage.set('paused',paused?'1':'0');emit('PauseChanged',{paused});return paused;},
 // Bankroll funding is a direct ARC-20 transfer from the owner's wallet to this
 // contract address. The dApp sends token.transfer(contractAddress, amount) once;
 // no allowance, transferFrom, or second game-contract transaction is required.
 syncBankroll(){const actual=_balance(),reserved=_big('reserved');assert(actual>=reserved,'PLAY balance below reserves');
  emit('BankrollSynced',{actualBalance:actual.toString(),reserved:reserved.toString()});return actual.toString();},
 emergencyRecover(to,amount){_owner();assert(storage.get('paused')==='1','pause wagering before recovery');
  const value=BigInt(amount),actual=_balance(),reserved=_big('reserved');
  assert(value>0n&&actual>=reserved&&value<=actual-reserved,'cannot recover reserved PLAY');
  _pay(to,value);emit('SurplusRecovered',{to:_normAddr(to),amount:value.toString()});return _balance().toString();},
 getOpenPlay(player){return storage.get('open:'+_normAddr(player))||null;}
});
