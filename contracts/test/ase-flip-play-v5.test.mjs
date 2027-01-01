import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const SOURCE=await readFile(path.join(ROOT,'ase-flip-play-v5.js'),'utf8');
const TOKEN='0x2bda01c4e1d6d61652a1646734c9035fdd5d9783';
const CONTRACT='0x'+'ab'.repeat(20),OWNER='0x'+'11'.repeat(20);
const ALICE='0x'+'33'.repeat(20),BOB='0x'+'44'.repeat(20),PLAY=10n**18n;
const storageMap=new Map(),balances=new Map(),allowances=new Map(),events=[];
const msg={sender:OWNER,value:0n,contractAddress:CONTRACT};
const chain={blockNumber:100n,blockTimestamp:1800000000000n,chainId:1423n};
const token={
 balanceOf(a){return (balances.get(String(a).toLowerCase())||0n).toString();},
 transferFrom(from,to,raw){const f=String(from).toLowerCase(),t=String(to).toLowerCase(),v=BigInt(raw),k=f+':'+CONTRACT;
  assert.ok((allowances.get(k)||0n)>=v,'allowance exceeded');assert.ok((balances.get(f)||0n)>=v,'balance too low');
  allowances.set(k,(allowances.get(k)||0n)-v);balances.set(f,(balances.get(f)||0n)-v);balances.set(t,(balances.get(t)||0n)+v);return true;},
 transfer(to,raw){const v=BigInt(raw),t=String(to).toLowerCase();assert.ok((balances.get(CONTRACT)||0n)>=v);
  balances.set(CONTRACT,(balances.get(CONTRACT)||0n)-v);balances.set(t,(balances.get(t)||0n)+v);return true;}
};
const context={
 storage:{get:k=>storageMap.get(String(k)),set:(k,v)=>storageMap.set(String(k),String(v)),delete:k=>storageMap.delete(String(k)),has:k=>storageMap.has(String(k))},
 msg,chain,E:a=>{assert.equal(String(a).toLowerCase(),TOKEN);return token;},
 emit:(name,data)=>events.push({name,data}),
 assert:(ok,message)=>{if(!ok)throw new Error(message||'assertion failed');}
};
const contract=vm.runInNewContext(SOURCE,context,{filename:'ase-flip-play-v5.js'});
function as(sender,method,args=[]){msg.sender=String(sender).toLowerCase();msg.value=0n;return contract[method](...args);}
function approve(a,v){allowances.set(String(a).toLowerCase()+':'+CONTRACT,BigInt(v));}
function directWalletTransfer(from,to,raw){
 const f=String(from).toLowerCase(),t=String(to).toLowerCase(),v=BigInt(raw);
 assert.ok((balances.get(f)||0n)>=v,'wallet balance too low');
 balances.set(f,(balances.get(f)||0n)-v);
 balances.set(t,(balances.get(t)||0n)+v);
}
const sha=s=>createHash('sha256').update(s,'ascii').digest('hex');
function seedFor(id,player,wantWin,mult=200n,targetBlock=chain.blockNumber){
 for(let i=0;i<100000;i++){const seed=i.toString(16).padStart(64,'0');
  const d=sha('ase-play-v5|'+chain.blockTimestamp+'|'+targetBlock+'|'+player+'|'+seed+'|'+id);
  const won=(BigInt('0x'+d)%10000n)<(1000000n/mult);if(won===wantWin)return seed;}
 throw new Error('unable to generate test seed');
}

balances.set(OWNER,2_100_000n*PLAY);
assert.equal(as(OWNER,'init'),'initialized');
assert.equal(as(OWNER,'getPaused'),false);
// One direct owner-wallet ARC-20 transfer funds the bankroll: no approve call.
directWalletTransfer(OWNER,CONTRACT,2_000_000n*PLAY);
assert.equal(typeof contract.fundBankroll,'undefined');
const initialAccounting=as(OWNER,'getAccounting');
assert.equal(initialAccounting.actualBalance,(2_000_000n*PLAY).toString());
assert.equal(initialAccounting.ledgerInvariantOk,true);
assert.equal(contract.getAccounting.toString().includes('storage.set'),false);
assert.equal(contract.getAccounting.toString().includes('emit('),false);
const cfg=as(OWNER,'getConfig');
assert.equal(cfg.tokenAddress,'ase190dqr38p6mtpv54pv3nnfjgrtlw4m9ur0xk7zp');
assert.equal(cfg.feeBps,'0');assert.equal(cfg.houseEdgeBps,'0');
assert.equal(typeof contract.settlePlay,'function');
assert.equal(contract.setResolver,undefined);assert.equal(contract.commitSeedHashes,undefined);
balances.set(ALICE,20_000n*PLAY);approve(ALICE,10_000n*PLAY);
balances.set(BOB,4_999n*PLAY);approve(BOB,10_000n*PLAY);
assert.throws(()=>as(BOB,'playPlay',['b'.repeat(32),'c'.repeat(32),(500n*PLAY).toString(),'200']),/at least 5,000 PLAY/);
assert.throws(()=>as(ALICE,'playPlay',['d'.repeat(32),'c'.repeat(32),(499n*PLAY).toString(),'200']),/stake must be/);
assert.throws(()=>as(ALICE,'playPlay',['d'.repeat(32),'c'.repeat(32),(500n*PLAY).toString(),'350']),/unsupported multiplier/);

const winId='a'.repeat(32),winSeed=seedFor(winId,ALICE,true,200n,103n);
const opened=as(ALICE,'playPlay',[winId,winSeed,(500n*PLAY).toString(),'200']);
assert.equal(opened.status,'pending');assert.equal(opened.settleAfterBlock,'103');
assert.equal(as(ALICE,'getPlay',[winId]).status,'pending');
assert.equal(as(BOB,'getAccounting').reserved,(1000n*PLAY).toString());
assert.throws(()=>as(BOB,'settlePlay',[winId]),/not mature/);
chain.blockNumber=103n;
const win=as(BOB,'settlePlay',[winId]);
assert.equal(win.status,'won');assert.equal(win.won,true);assert.equal(BigInt(win.payout),1000n*PLAY);
assert.equal(BigInt(token.balanceOf(ALICE)),20_500n*PLAY);
assert.equal(as(ALICE,'getPlay',[winId]).status,'won');
assert.equal(as(BOB,'getAccounting').reserved,'0');

chain.blockNumber=110n;
const lossId='e'.repeat(32),lossSeed=seedFor(lossId,ALICE,false,200n,113n);
as(ALICE,'playPlay',[lossId,lossSeed,(500n*PLAY).toString(),'200']);
chain.blockNumber=113n;
const loss=as(ALICE,'settlePlay',[lossId]);
assert.equal(loss.status,'lost');assert.equal(loss.won,false);assert.equal(BigInt(loss.payout),0n);
assert.equal(as(OWNER,'getAccounting').pendingCount,'0');
assert.equal(as(OWNER,'getAccounting').ledgerInvariantOk,true);
assert.ok(events.some(e=>e.name==='PlayOpened'));assert.ok(events.some(e=>e.name==='PlaySettled'));
assert.equal(events.some(e=>/resolver|house|seedprovider/i.test(e.name)),false);
console.log('PASS: V5 init/funding, PLAY eligibility and limits, one-call wager opening, pending liability reservation, 3-block permissionless settlement, win/loss payout, and no resolver/house/seed-provider methods.');
