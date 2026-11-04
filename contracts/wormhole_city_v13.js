// Wormhole City - Asentum TESTNET v13 (competitive-only weekly + all-time leaderboards).
// V13 retains the 120-second shared competitive lobby and 120-second match, stores competitive scores in on-chain leaderboards, and uses a 30-second final score-submission window.
// V11 recovery, inventory, boost, scoring, payout and accounting rules are retained. Practice scores never enter either leaderboard.
// Players can join until the deadline or until the 16-player capacity is reached; reaching 3 players does not close the lobby.
// Practice now separates payment (payPractice) from starting a session (startPractice), so an RPC/UI failure after payment does not consume the paid session.
// Only this wallet may call init(). Change it if you deploy from another wallet.
const _ADMIN='ase1c20jzzhf79dudfj4a0wey64fw506ypavyqu47f';
const _B='qpzry9x8gf2tvdw0s3jn54khce6mua7l',_G=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3],_HRP=[3,3,3,0,1,19,5];
const _E=5000000000000000000n,_E10=10000000000000000000n,_PB=10000000000000000000n,_LS=120n,_GS=120n,_SUB=30n,_BOOST_SECONDS=30n,_BOOST_MULTIPLIER='2',_MAX=16;
function _pm(v){let c=1;for(const x of v){const t=c>>>25;c=(((c&0x1ffffff)<<5)^x)>>>0;for(let i=0;i<5;i++)if((t>>>i)&1)c=(c^_G[i])>>>0}return c>>>0}
function _n(a){a=String(a==null?'':a).trim().toLowerCase();if(/^0x[0-9a-f]{40}$/.test(a))return a;if(!/^ase1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(a))throw new Error('invalid address');const d=[];for(let i=4;i<a.length;i++)d.push(_B.indexOf(a.charAt(i)));if(_pm(_HRP.concat(d))!==1)throw new Error('bad checksum');let ac=0,b=0,h='';for(let i=0;i<32;i++){ac=(ac<<5)|d[i];b+=5;while(b>=8){b-=8;h+=((ac>>b)&255).toString(16).padStart(2,'0');ac&=(1<<b)-1}}return '0x'+h}
function _a(x){const h=_n(x),by=[];for(let i=2;i<h.length;i+=2)by.push(parseInt(h.slice(i,i+2),16));let ac=0,b=0;const d=[];for(const v of by){ac=((ac<<8)|v)&0xfff;b+=8;while(b>=5){b-=5;d.push((ac>>>b)&31)}}if(b>0)d.push((ac<<(5-b))&31);const ck=_pm(_HRP.concat(d,[0,0,0,0,0,0]))^1;const w=[];for(let i=0;i<6;i++)w.push((ck>>>(5*(5-i)))&31);return 'ase1'+d.concat(w).map(x=>_B[x]).join('')}
function _ase(w){const x=_bi(w,'w'),g=x<0n,a=g?-x:x,f=String(a%1000000000000000000n).padStart(18,'0').replace(/0+$/,'');return(g?'-':'')+String(a/1000000000000000000n)+(f?'.'+f:'')}
function _wei(s){const t=String(s==null?'':s).trim();if(!/^[0-9]+(\.[0-9]{1,18})?$/.test(t))throw new Error('amount must be ASE like 10 or 7.5');const p=t.split('.');return BigInt(p[0])*1000000000000000000n+BigInt((p[1]||'').padEnd(18,'0')||'0')}
function _bi(v,l){try{return BigInt(String(v))}catch(e){throw new Error('bad integer '+l)}}
function _now(){let t;try{if(typeof chain!=='undefined'&&chain&&chain.blockTimestamp!==undefined)t=chain.blockTimestamp}catch(e){}
if(t===undefined){try{if(msg.block&&msg.block.timestamp!==undefined)t=msg.block.timestamp}catch(e){}}
if(t===undefined)throw new Error('no timestamp');let n=_bi(t,'time');if(n>=1000000000000n)n=n/1000n;return n}
function _nv(){let v;try{v=msg.value}catch(e){}if(v!==undefined&&v!==null&&_bi(v,'value')!==0n)throw new Error('this method does not accept ASE')}
function _init(){if(storage.get('initialized')!=='true')throw new Error('call init first')}
function _own(){_init();if(_n(msg.sender)!==String(storage.get('owner')||''))throw new Error('owner only')}
function _load(m){const id=String(m==null?'':m).trim();if(!/^[1-9][0-9]*$/.test(id))throw new Error('invalid matchId');const r=storage.get('match:'+id);if(!r)throw new Error('match not found');return JSON.parse(r)}
function _pub(m){if(!m)return null;const r=JSON.parse(JSON.stringify(m));r.players=r.players.map(_a);r.order=r.order.map(_a);r.winner=r.winner?_a(r.winner):'';const p={},u={};for(const k of Object.keys(r.payouts||{}))p[_a(k)]=r.payouts[k];for(const k of Object.keys(r.runs||{}))u[_a(k)]=r.runs[k];r.payouts=p;r.runs=u;r.feeASE=_ase(r.feeWei);r.totalPotASE=_ase(r.totalPotWei);r.prizeASE=_ase(r.prizeWei);r.houseASE=_ase(r.houseWei);const q={};for(const k of Object.keys(p))q[k]=_ase(p[k]);r.payoutsASE=q;return r}
function _inv(p){const r=storage.get('inv:'+p);return r?JSON.parse(r):{b:0,c:[0],r:[0],boostStartedAt:'0',boostActiveUntil:'0'}}
// UTC Monday-based week key so every player shares the same competitive week.
function _weekKey(now){return String((_bi(now,'time')+259200n)/604800n)}
function _upsertTop3(rows,candidate){
const list=Array.isArray(rows)?rows.slice():[];
const index=list.findIndex((row)=>String(row.wallet||'').toLowerCase()===String(candidate.wallet||'').toLowerCase());
if(index>=0){if(Number(candidate.score)<=Number(list[index].score))return{rows:list,changed:false};list[index]=candidate}
else{if(list.length>=3&&Number(candidate.score)<=Number(list.slice().sort((a,b)=>Number(b.score)-Number(a.score))[2].score))return{rows:list,changed:false};list.push(candidate)}
list.sort((a,b)=>Number(b.score)-Number(a.score)||Number(a.achievedAt)-Number(b.achievedAt)||String(a.wallet).localeCompare(String(b.wallet)));
return{rows:list.slice(0,3),changed:true}}
function _recordLeaderboards(m,now){
// Attribute every lobby to the UTC week in which the competitive room opened, even if final score submission crosses midnight.
const weekKey=_weekKey(m.createdAt||now),weeklyKey='leaderboard:weekly:'+weekKey;
let weekly=JSON.parse(storage.get(weeklyKey)||'[]'),allTime=JSON.parse(storage.get('leaderboard:alltime')||'[]');
let weeklyChanged=false,allTimeChanged=false;
for(const p of m.players){const run=m.runs[p];if(!run)continue;const score=Number(run.s);if(!Number.isSafeInteger(score)||score<0)continue;
const candidate={wallet:_a(p),name:String(run.n||'Player').slice(0,18),score,matchId:String(m.id),achievedAt:String(run.t||now),weekKey};
const w=_upsertTop3(weekly,candidate);weekly=w.rows;weeklyChanged=weeklyChanged||w.changed;
const a=_upsertTop3(allTime,candidate);allTime=a.rows;allTimeChanged=allTimeChanged||a.changed}
if(weeklyChanged)storage.set(weeklyKey,JSON.stringify(weekly));
if(allTimeChanged)storage.set('leaderboard:alltime',JSON.stringify(allTime));
let weeks=JSON.parse(storage.get('leaderboard:weeks')||'[]');if(!weeks.includes(weekKey)){weeks.push(weekKey);weeks.sort((a,b)=>Number(b)-Number(a));storage.set('leaderboard:weeks',JSON.stringify(weeks))}
emit('LeaderboardsUpdated',{matchId:String(m.id),weekKey,weeklyTop3:weekly,allTimeTop3:allTime});
return{weekKey,weeklyTop3:weekly,allTimeTop3:allTime}}
// Decides what a lobby has become. Mutates m only when it is final. Returns wait | refund | settled.
function _fin(m,now){
if(now<_bi(m.lobbyEndsAt,'l'))return 'wait';
const pot=_bi(m.totalPotWei,'p');
const refund=()=>{m.status='refunding';m.prizeWei='0';m.houseWei='0';m.payouts={};for(const q of m.players)m.payouts[q]=m.feeWei;m.settledAt=String(now);return 'refund'};
if(m.players.length<m.minP)return refund();
if(!(m.order.length>=m.players.length||now>_bi(m.submitEndsAt,'s')))return 'wait';
if(!m.order.length)return refund();
let w=m.order[0];for(const q of m.order)if(m.runs[q].s>m.runs[w].s)w=q;
const prize=pot/2n;m.payouts={};m.payouts[w]=String(prize);m.winner=w;m.prizeWei=String(prize);m.houseWei=String(pot-prize);m.status='settled';m.settledAt=String(now);return 'settled'}
({
init(){_nv();if(storage.get('initialized')==='true')throw new Error('already initialized');if(_n(msg.sender)!==_n(_ADMIN))throw new Error('only the deployer wallet can initialize');const o=_n(msg.sender),on=_a(o);
storage.set('initialized','true');storage.set('owner',o);storage.set('ownerNative',on);storage.set('treasury',o);storage.set('treasuryNative',on);storage.set('paused','false');storage.set('nextMatchId','1');storage.set('currentMatchId','0');storage.set('openLobbyId','0');storage.set('trackedFundsWei','0');storage.set('reservedPayoutWei','0');storage.set('totalMatches','0');storage.set('totalEntrants','0');storage.set('maxScore','1000000');storage.set('entryFee',String(_E10));storage.set('practiceFee',String(_E));storage.set('minPlayers','3');storage.set('lobbySeconds',String(_LS));storage.set('leaderboard:alltime','[]');storage.set('leaderboard:weeks','[]');
emit('WormholeCityInitialized',{owner:on});return 'initialized'},

joinMatch(){_init();if(storage.get('paused')==='true')throw new Error('paused');
const p=_n(msg.sender),now=_now(),val=_bi(msg.value==null?0:msg.value,'value');
const tr=_bi(storage.get('trackedFundsWei')||'0','t'),rs=_bi(storage.get('reservedPayoutWei')||'0','r'),en=_bi(storage.get('totalEntrants')||'0','e');
let c=null;const oid=String(storage.get('openLobbyId')||'0');
if(oid!=='0'){c=_load(oid);if(c.status!=='lobby'||now>=_bi(c.lobbyEndsAt,'l')||c.players.length>=_MAX)c=null}
if(c){const f=_bi(c.feeWei,'f');if(val!==f)throw new Error('entry fee for this lobby is exactly '+_ase(f)+' ASE');if(c.players.includes(p))throw new Error('already entered');
c.players.push(p);c.totalPotWei=String(_bi(c.totalPotWei,'p')+f);storage.set('match:'+c.id,JSON.stringify(c));storage.set('trackedFundsWei',String(tr+f));storage.set('reservedPayoutWei',String(rs+f));storage.set('totalEntrants',String(en+1n));
emit('PlayerJoined',{matchId:c.id,player:_a(p),playerCount:String(c.players.length)});return String(c.id)}
const f=_bi(storage.get('entryFee')||String(_E10),'f');if(val!==f)throw new Error('entry fee is exactly '+_ase(f)+' ASE');
const id=_bi(storage.get('nextMatchId')||'1','n'),lobbyDuration=_bi(storage.get('lobbySeconds')||String(_LS),'lobbySeconds'),le=now+lobbyDuration,ee=le+_GS;
const m={id:String(id),status:'lobby',createdAt:String(now),lobbyEndsAt:String(le),endsAt:String(ee),submitEndsAt:String(ee+_SUB),feeWei:String(f),minP:Number(storage.get('minPlayers')||'3'),players:[p],totalPotWei:String(f),prizeWei:'0',houseWei:'0',payouts:{},winner:'',runs:{},order:[],settledAt:'0',leaderboardRecorded:false};
storage.set('match:'+m.id,JSON.stringify(m));storage.set('currentMatchId',m.id);storage.set('openLobbyId',m.id);storage.set('nextMatchId',String(id+1n));storage.set('trackedFundsWei',String(tr+f));storage.set('reservedPayoutWei',String(rs+f));storage.set('totalMatches',String(_bi(storage.get('totalMatches')||'0','m')+1n));storage.set('totalEntrants',String(en+1n));
emit('LobbyOpened',{matchId:m.id,firstPlayer:_a(p),lobbyEndsAt:m.lobbyEndsAt,entryFeeWei:m.feeWei,minPlayers:String(m.minP)});return m.id},

// Claimed-score mode: the contract trusts the submitted score. Later this call can carry a replay proof (3rd argument).
submitScore(matchId,score,displayName){_nv();_init();const m=_load(matchId);if(m.status!=='lobby')throw new Error('match is closed');
const p=_n(msg.sender);if(!m.players.includes(p))throw new Error('wallet not in match');const now=_now();
if(m.players.length<m.minP)throw new Error('lobby had too few players');
if(now<_bi(m.endsAt,'e'))throw new Error('round not finished');if(now>_bi(m.submitEndsAt,'s'))throw new Error('submission window closed');
if(m.runs[p])throw new Error('score already submitted');
const s=Number(score),mx=Number(storage.get('maxScore')||'1000000');if(!Number.isInteger(s)||s<0||s>mx)throw new Error('invalid score');
const display=String(displayName==null?'Player':displayName).replace(/[^A-Za-z0-9 _-]/g,'').trim().slice(0,18)||'Player';m.runs[p]={s:s,t:String(now),n:display};m.order.push(p);
// When every entrant has submitted, finalize and record competitive leaderboards in the same transaction.
if(m.order.length>=m.players.length){const k=_fin(m,now);if(k==='settled'){
const rs=_bi(storage.get('reservedPayoutWei')||'0','r')-_bi(m.totalPotWei,'p')+_bi(m.prizeWei,'z');
if(m.leaderboardRecorded!==true){_recordLeaderboards(m,now);m.leaderboardRecorded=true}
storage.set('reservedPayoutWei',String(rs));emit('MatchSettled',{matchId:m.id,winner:m.winner?_a(m.winner):'',prizeWei:m.prizeWei});
}}
storage.set('match:'+m.id,JSON.stringify(m));
emit('ScoreSubmitted',{matchId:m.id,player:_a(p),score:String(s)});return String(s)},

// Finishes the match the first time anyone calls it after the result is ready, then pays the caller if owed.
claimPrize(matchId){_nv();_init();const m=_load(matchId);const p=_n(msg.sender);if(!m.players.includes(p))throw new Error('wallet not in match');const now=_now();
const tr=_bi(storage.get('trackedFundsWei')||'0','t');let rs=_bi(storage.get('reservedPayoutWei')||'0','r');
if(m.status==='lobby'){const k=_fin(m,now);if(k==='wait')throw new Error('result not ready yet');
if(k==='settled'){rs=rs-_bi(m.totalPotWei,'p')+_bi(m.prizeWei,'z');if(m.leaderboardRecorded!==true){_recordLeaderboards(m,now);m.leaderboardRecorded=true}}
storage.set('reservedPayoutWei',String(rs));storage.set('match:'+m.id,JSON.stringify(m));
emit(k==='settled'?'MatchSettled':'MatchRefundable',{matchId:m.id,winner:m.winner?_a(m.winner):'',prizeWei:m.prizeWei})}
const a=_bi(m.payouts[p]||'0','a');if(a<=0n)return '0';
if(tr<a||rs<a)throw new Error('accounting invariant');
m.payouts[p]='0';storage.set('trackedFundsWei',String(tr-a));storage.set('reservedPayoutWei',String(rs-a));storage.set('match:'+m.id,JSON.stringify(m));
transfer(p,a);emit('PrizeClaimed',{matchId:m.id,player:_a(p),amountWei:String(a),amountASE:_ase(a)});return _ase(a)},

payPractice(){_init();if(storage.get('paused')==='true')throw new Error('paused');
const pf=_bi(storage.get('practiceFee')||String(_E),'pf');if(_bi(msg.value==null?0:msg.value,'value')!==pf)throw new Error('practice fee is exactly '+_ase(pf)+' ASE');
const p=_n(msg.sender),now=_now(),key='practice:'+p;
const o=JSON.parse(storage.get(key)||'{"n":0,"t":"0","credits":"0","started":"0","activeSessionId":"0","activeStartedAt":"0","activeEndsAt":"0"}');
if(_bi(o.activeEndsAt||'0','activeEnd')>now)throw new Error('a practice session is already active; resume it instead of paying again');
o.n=Number(o.n||0)+1;o.t=String(now);o.credits=String(_bi(o.credits||'0','credits')+1n);
storage.set(key,JSON.stringify(o));storage.set('trackedFundsWei',String(_bi(storage.get('trackedFundsWei')||'0','t')+pf));
emit('PracticePaid',{player:_a(p),count:String(o.n),availableCredits:o.credits});return JSON.stringify({sessions:String(o.n),availableCredits:o.credits})},

// Starts an already-paid practice credit. It charges no ASE. An active session has an on-chain end time,
// allowing the frontend to resume it after a reload/RPC hiccup without charging again.
startPractice(){_nv();_init();const p=_n(msg.sender),now=_now(),key='practice:'+p;
const o=JSON.parse(storage.get(key)||'{"n":0,"t":"0","credits":"0","started":"0","activeSessionId":"0","activeStartedAt":"0","activeEndsAt":"0"}');
const activeEnd=_bi(o.activeEndsAt||'0','activeEnd');
if(activeEnd>now)throw new Error('a practice session is already active; resume it from getPractice');
const credits=_bi(o.credits||'0','credits');if(credits<=0n)throw new Error('no paid practice credit available; payPractice first');
o.credits=String(credits-1n);o.started=String(_bi(o.started||'0','started')+1n);o.activeSessionId=o.started;o.activeStartedAt=String(now);o.activeEndsAt=String(now+_GS);
storage.set(key,JSON.stringify(o));emit('PracticeStarted',{player:_a(p),sessionId:o.activeSessionId,startedAt:o.activeStartedAt,endsAt:o.activeEndsAt,availableCredits:o.credits});
return JSON.stringify({sessionId:o.activeSessionId,startedAt:o.activeStartedAt,endsAt:o.activeEndsAt,availableCredits:o.credits})},

buyBoost(){_init();if(_bi(msg.value==null?0:msg.value,'value')!==_PB)throw new Error('boost costs exactly 10 ASE');const p=_n(msg.sender),v=_inv(p);v.b+=1;
storage.set('inv:'+p,JSON.stringify(v));storage.set('trackedFundsWei',String(_bi(storage.get('trackedFundsWei')||'0','t')+_PB));emit('BoostBought',{player:_a(p),boosts:String(v.b)});return String(v.b)},

// Consume one owned boost and set an on-chain 30-second active window. This is a zero-ASE action.
// The frontend must read getInventory() and apply the 2x movement multiplier while boostActive is true.
activateBoost(){_nv();_init();const p=_n(msg.sender),now=_now(),v=_inv(p);
const until=_bi(v.boostActiveUntil||'0','boostActiveUntil');if(until>now)throw new Error('speed boost is already active');
if(Number(v.b||0)<1)throw new Error('no speed boost owned; buyBoost first');
v.b=Number(v.b)-1;v.boostStartedAt=String(now);v.boostActiveUntil=String(now+_BOOST_SECONDS);
storage.set('inv:'+p,JSON.stringify(v));emit('SpeedBoostActivated',{player:_a(p),startedAt:v.boostStartedAt,endsAt:v.boostActiveUntil,durationSeconds:String(_BOOST_SECONDS),speedMultiplier:_BOOST_MULTIPLIER,boostsRemaining:String(v.b)});
return JSON.stringify({active:true,startedAt:v.boostStartedAt,endsAt:v.boostActiveUntil,durationSeconds:String(_BOOST_SECONDS),speedMultiplier:_BOOST_MULTIPLIER,boostsRemaining:String(v.b)})},
buyColor(id){_init();if(_bi(msg.value==null?0:msg.value,'value')!==_E)throw new Error('a colour costs exactly 5 ASE');const k=Number(id),p=_n(msg.sender),v=_inv(p);
if(!Number.isInteger(k)||k<1||k>7)throw new Error('colour id must be 1 to 7');if(v.c.includes(k))throw new Error('colour already owned');v.c.push(k);
storage.set('inv:'+p,JSON.stringify(v));storage.set('trackedFundsWei',String(_bi(storage.get('trackedFundsWei')||'0','t')+_E));emit('ColorBought',{player:_a(p),colorId:String(k)});return String(k)},
buyRim(id){_init();if(_bi(msg.value==null?0:msg.value,'value')!==_E)throw new Error('a rim design costs exactly 5 ASE');const k=Number(id),p=_n(msg.sender),v=_inv(p);
if(!Number.isInteger(k)||k<1||k>4)throw new Error('rim id must be 1 to 4');if(v.r.includes(k))throw new Error('rim already owned');v.r.push(k);
storage.set('inv:'+p,JSON.stringify(v));storage.set('trackedFundsWei',String(_bi(storage.get('trackedFundsWei')||'0','t')+_E));emit('RimBought',{player:_a(p),rimId:String(k)});return String(k)},

withdrawSurplus(to,amountASE){_nv();_own();const r=_n(to);if(r!==String(storage.get('treasury')||''))throw new Error('recipient must be treasury');const a=_wei(amountASE);if(a<=0n)throw new Error('amount must be positive');
const tr=_bi(storage.get('trackedFundsWei')||'0','t'),rs=_bi(storage.get('reservedPayoutWei')||'0','r');if(tr<rs)throw new Error('accounting invariant');const av=tr-rs;if(av<a)throw new Error('exceeds available surplus');
storage.set('trackedFundsWei',String(tr-a));transfer(r,a);emit('SurplusWithdrawn',{to:_a(r),amountWei:String(a),amountASE:_ase(a)});return _ase(av-a)},
setPaused(x){_nv();_own();let p;if(x===true||String(x).toLowerCase()==='true')p=true;else if(x===false||String(x).toLowerCase()==='false')p=false;else throw new Error('true or false');storage.set('paused',p?'true':'false');emit('PauseChanged',{paused:p});return p},
setTreasury(x){_nv();_own();const h=_n(x),n=_a(h);storage.set('treasury',h);storage.set('treasuryNative',n);emit('TreasuryChanged',{treasury:n});return n},
setEntryFee(ase){_nv();_own();const f=_wei(ase);if(f<1000000000000000000n||f>1000000000000000000000n)throw new Error('entry fee must be 1 to 1000 ASE');storage.set('entryFee',String(f));return _ase(f)},
setPracticeFee(ase){_nv();_own();const f=_wei(ase);if(f<1000000000000000000n||f>1000000000000000000000n)throw new Error('practice fee must be 1 to 1000 ASE');storage.set('practiceFee',String(f));return _ase(f)},
setMinPlayers(x){_nv();_own();const n=Number(x);if(!Number.isInteger(n)||n<2||n>_MAX)throw new Error('minimum players must be 2 to 16');storage.set('minPlayers',String(n));return String(n)},
setLobbySeconds(seconds){_nv();_own();const s=_bi(seconds,'lobbySeconds');if(s<60n||s>300n)throw new Error('lobby duration must be between 60 and 300 seconds');storage.set('lobbySeconds',String(s));emit('LobbyDurationChanged',{lobbySeconds:String(s)});return String(s)},
setMaxScore(x){_nv();_own();const s=Number(x);if(!Number.isInteger(s)||s<1)throw new Error('bad max score');storage.set('maxScore',String(s));return String(s)},

getOwner(){return storage.get('ownerNative')||null},
getTreasury(){return storage.get('treasuryNative')||null},
getPolicy(){return{initialized:storage.get('initialized')==='true',owner:storage.get('ownerNative')||null,treasury:storage.get('treasuryNative')||null,entryFeeASE:_ase(storage.get('entryFee')||String(_E10)),practiceFeeASE:_ase(storage.get('practiceFee')||String(_E)),boostPriceASE:_ase(_PB),colorPriceASE:_ase(_E),rimPriceASE:_ase(_E),entryFeeWei:storage.get('entryFee')||String(_E10),practiceFeeWei:storage.get('practiceFee')||String(_E),lobbySeconds:String(storage.get('lobbySeconds')||String(_LS)),roundSeconds:String(_GS),submitSeconds:String(_SUB),minimumPlayers:storage.get('minPlayers')||'3',maximumPlayers:String(_MAX),winnerSharePercent:'50%',houseSharePercent:'50%',maxScore:storage.get('maxScore')||'1000000',scoreMode:'claimed score (trusted, testnet only)',leaderboardVersion:'2',leaderboardScope:'competitive lobby only',practiceRecoveryVersion:'1',boostActivationMethod:'activateBoost',boostDurationSeconds:String(_BOOST_SECONDS),boostSpeedMultiplier:_BOOST_MULTIPLIER,paused:storage.get('paused')==='true'}},
getOpenLobby(){const o=String(storage.get('openLobbyId')||'0');if(o==='0')return null;const m=_load(o);return(m.status==='lobby'&&_now()<_bi(m.lobbyEndsAt,'l'))?_pub(m):null},
getLatestMatchId(){return String(storage.get('currentMatchId')||'0')},
getMatch(matchId){return _pub(_load(matchId))},
getMatchResult(matchId){const m=_load(matchId);const now=_now();let k=m.status;if(k==='lobby')k=_fin(m,now);
const r=_pub(m);r.phase=k==='wait'?(now<_bi(m.lobbyEndsAt,'l')?'lobby':(now<_bi(m.endsAt,'e')?'playing':'submitting')):(k==='refund'?'refunding':k);r.submitted=m.order.length;return r},
getPayout(matchId,player){const m=_load(matchId);return _ase(m.payouts[_n(player)]||'0')},
getLeaderboards(){_init();const weekKey=_weekKey(_now());return{weekKey,weeklyTop3:JSON.parse(storage.get('leaderboard:weekly:'+weekKey)||'[]'),allTimeTop3:JSON.parse(storage.get('leaderboard:alltime')||'[]'),scope:'competitive lobby only'}},
getWeeklyLeaderboard(weekKey){_init();const key=String(weekKey||'').trim();if(!/^[0-9]{1,12}$/.test(key))throw new Error('invalid week key');return{weekKey:key,top3:JSON.parse(storage.get('leaderboard:weekly:'+key)||'[]')}},
getLeaderboardWeeks(){_init();return JSON.parse(storage.get('leaderboard:weeks')||'[]')},
getInventory(player){const v=_inv(_n(player)),now=_now(),until=_bi(v.boostActiveUntil||'0','boostActiveUntil'),active=until>now;return{boosts:v.b,colors:v.c,rims:v.r,boostActive:active,boostStartedAt:String(v.boostStartedAt||'0'),boostEndsAt:active?String(until):'0',boostRemainingSeconds:active?String(until-now):'0',speedMultiplier:active?_BOOST_MULTIPLIER:'1'}},
getPractice(player){const p=_n(player),o=JSON.parse(storage.get('practice:'+p)||'{"n":0,"t":"0","credits":"0","started":"0","activeSessionId":"0","activeStartedAt":"0","activeEndsAt":"0"}');
const now=_now(),end=_bi(o.activeEndsAt||'0','activeEnd'),active=String(o.activeSessionId||'0')!=='0'&&end>now;
return{sessions:String(o.n||0),lastPaidAt:String(o.t||'0'),availableCredits:String(o.credits||'0'),credits:String(o.credits||'0'),startedSessions:String(o.started||'0'),activeSessionId:active?String(o.activeSessionId):'0',activeStartedAt:active?String(o.activeStartedAt||'0'):'0',activeEndsAt:active?String(o.activeEndsAt||'0'):'0',active,remainingSeconds:active?String(end-now):'0',practiceRecoveryVersion:'1'}},
getAccounting(matchId){const tr=_bi(storage.get('trackedFundsWei')||'0','t'),rs=_bi(storage.get('reservedPayoutWei')||'0','r');const id=String(matchId||storage.get('currentMatchId')||'0');let m=null;if(id!=='0'){const r=storage.get('match:'+id);if(r)m=JSON.parse(r)}
return{trackedASE:_ase(tr),reservedASE:_ase(rs),availableSurplusASE:_ase(tr>=rs?tr-rs:0n),trackedFundsWei:String(tr),reservedPayoutWei:String(rs),availableSurplusWei:String(tr>=rs?tr-rs:0n),invariantOk:tr>=rs,totalMatches:String(storage.get('totalMatches')||'0'),totalEntrants:String(storage.get('totalEntrants')||'0'),matchId:m?m.id:null,matchStatus:m?m.status:null,matchTotalPotWei:m?m.totalPotWei:'0',paused:storage.get('paused')==='true'}},
});