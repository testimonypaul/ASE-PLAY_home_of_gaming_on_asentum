// ASEBET V2 - Asentum testnet wagering contract (address-normalization fix).
// Object-literal contract format verified in the Asentum IDE.
//
// IMPORTANT: This uses an authorized, operator-trusted resolver. It is NOT
// provably fair. The resolver may choose/censor outcomes; disclose this to users.
// Testnet-only starter. Do not deploy to mainnet or accept real-value wagers.
//
// ADDRESS FORMAT (confirmed by on-chain probe): the runtime's msg.sender is a
// 0x hex string; the IDE/explorer merely DISPLAY it as ase1. Source literals stay
// ase1 strings. So all comparisons are done after normalizing to 0x hex.
// Owner and resolver are pinned to public addresses. Changing them requires
// deploying a new contract. These are public addresses, never private keys.

({
  init(resolverAddress) {
    if (storage.get('initialized') === 'true') {
      throw new Error('already initialized');
    }

    const toHex = (addr) => {
      // Runtime msg.sender is 0x hex; IDE/explorer show ase1. Normalize both to 0x hex.
      const a = String(addr || '').toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(a)) return a;
      if (!/^ase1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(a)) throw new Error('invalid address format');
      const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
      const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
      const data = [];
      for (let i = 4; i < a.length; i++) data.push(CH.indexOf(a.charAt(i)));
      const vals = [3, 3, 3, 0, 1, 19, 5].concat(data);
      let chk = 1;
      for (let j = 0; j < vals.length; j++) {
        const top = chk >>> 25;
        chk = (((chk & 0x1ffffff) << 5) ^ vals[j]) >>> 0;
        for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ G[i]) >>> 0;
      }
      if (chk !== 1) throw new Error('address checksum invalid');
      let acc = 0, bits = 0, hex = '';
      for (let j = 0; j < 32; j++) {
        acc = (acc << 5) | data[j];
        bits += 5;
        while (bits >= 8) {
          bits -= 8;
          hex += ((acc >> bits) & 255).toString(16).padStart(2, '0');
          acc &= (1 << bits) - 1;
        }
      }
      return '0x' + hex;
    };

    const EXPECTED_OWNER = toHex('ase1c20jzzhf79dudfj4a0wey64fw506ypavyqu47f');
    const EXPECTED_RESOLVER = toHex('ase1xkjwcjdhlzf54ceewz9sc679j3p5j489ep3st7');
    const caller = toHex(msg.sender);
    const resolver = toHex(resolverAddress);

    if (caller !== EXPECTED_OWNER) {
      throw new Error('only the configured owner wallet may initialize');
    }
    if (resolver !== EXPECTED_RESOLVER) {
      throw new Error('resolver address does not match the configured resolver wallet');
    }

    storage.set('initialized', 'true');
    storage.set('owner', caller);
    storage.set('resolver', resolver);
    storage.set('paused', 'false');
    storage.set('trackedFundsWei', '0');
    storage.set('reservedPayoutWei', '0');
    storage.set('totalPlays', '0');
    storage.set('totalSettled', '0');

    emit('AseBetInitialized', {
      owner: caller,
      resolver,
      refundDelayBlocks: '300',
      policy: 'testnet-v2-guarded',
    });
    return 'initialized';
  },

  // Owner funds the house bankroll by attaching native ASE to this call.
  fundBankroll() {
    if (storage.get('initialized') !== 'true') throw new Error('contract not initialized');
    if (String(msg.sender || '').toLowerCase() !== storage.get('owner')) {
      throw new Error('owner only');
    }

    const amount = BigInt(msg.value || 0n);
    if (amount <= 0n) throw new Error('attach a positive ASE amount');

    const tracked = BigInt(storage.get('trackedFundsWei') || '0');
    const nextTracked = tracked + amount;
    storage.set('trackedFundsWei', String(nextTracked));

    emit('BankrollFunded', {
      from: String(msg.sender).toLowerCase(),
      amountWei: String(amount),
      trackedFundsWei: String(nextTracked),
    });
    return String(nextTracked);
  },

  // One play = one player-signed call with actual stake attached as msg.value.
  // multiplierHundredths: 200 means 2.00x; 5000 means 50.00x.
  playRound(playId, multiplierHundredths) {
    if (storage.get('initialized') !== 'true') throw new Error('contract not initialized');
    if (storage.get('paused') === 'true') throw new Error('new plays are paused');

    const id = String(playId || '');
    if (!/^[a-f0-9]{32,64}$/.test(id)) {
      throw new Error('play ID must be 32-64 lowercase hexadecimal characters');
    }
    const key = 'play:' + id;
    if (storage.has(key)) throw new Error('play ID already used');

    const stake = BigInt(msg.value || 0n);
    const MIN_STAKE = 100000000000000000n; // 0.1 ASE
    const MAX_STAKE = 10000000000000000000n; // 10 ASE
    const MAX_GROSS_PAYOUT = 100000000000000000000n; // 100 ASE

    if (stake < MIN_STAKE) throw new Error('minimum stake is 0.1 ASE');
    if (stake > MAX_STAKE) throw new Error('maximum stake is 10 ASE');

    const multiplier = BigInt(String(multiplierHundredths));
    if (multiplier < 105n || multiplier > 5000n) {
      throw new Error('multiplier must be between 1.05x and 50.00x');
    }

    const maxPayout = (stake * multiplier) / 100n;
    if (maxPayout <= 0n) throw new Error('payout rounds to zero');
    if (maxPayout > MAX_GROSS_PAYOUT) {
      throw new Error('maximum gross payout is 100 ASE');
    }

    // tracked includes previously accounted bankroll plus this attached stake.
    // The new play is accepted only when every maximum gross payout remains backed.
    const tracked = BigInt(storage.get('trackedFundsWei') || '0') + stake;
    const reserved = BigInt(storage.get('reservedPayoutWei') || '0');
    const nextReserved = reserved + maxPayout;
    if (tracked < nextReserved) {
      throw new Error('house bankroll cannot cover this maximum payout');
    }

    const player = String(msg.sender || '').toLowerCase();
    const createdBlock = BigInt(String(chain.blockNumber));
    const play = {
      playId: id,
      player,
      stakeWei: String(stake),
      multiplierHundredths: String(multiplier),
      maxPayoutWei: String(maxPayout),
      status: 'pending',
      won: null,
      payoutWei: '0',
      createdBlock: String(createdBlock),
      refundAvailableAtBlock: String(createdBlock + 300n),
      settlementBlock: null,
      settledBy: null,
    };

    storage.set('trackedFundsWei', String(tracked));
    storage.set('reservedPayoutWei', String(nextReserved));
    storage.set(key, JSON.stringify(play));
    storage.set('totalPlays', String(BigInt(storage.get('totalPlays') || '0') + 1n));

    emit('PlayRequested', {
      playId: id,
      player,
      stakeWei: String(stake),
      multiplierHundredths: String(multiplier),
      maxPayoutWei: String(maxPayout),
      createdBlock: String(createdBlock),
      refundAvailableAtBlock: String(createdBlock + 300n),
    });

    return {
      playId: id,
      status: 'pending',
      stakeWei: String(stake),
      maxPayoutWei: String(maxPayout),
      refundAvailableAtBlock: String(createdBlock + 300n),
    };
  },

  // Operator-trusted result: only the configured resolver can settle.
  // The contract enforces accounting; it cannot prove result fairness.
  settlePlay(playId, wonInput) {
    if (storage.get('initialized') !== 'true') throw new Error('contract not initialized');
    if (String(msg.sender || '').toLowerCase() !== storage.get('resolver')) {
      throw new Error('resolver only');
    }

    const id = String(playId || '');
    const key = 'play:' + id;
    const raw = storage.get(key);
    if (!raw) throw new Error('unknown play');

    const play = JSON.parse(raw);
    if (play.status !== 'pending') throw new Error('play is not pending');

    let won;
    if (wonInput === true || wonInput === 'true' || wonInput === 'win') won = true;
    else if (wonInput === false || wonInput === 'false' || wonInput === 'loss') won = false;
    else throw new Error('result must be win or loss');

    const tracked = BigInt(storage.get('trackedFundsWei') || '0');
    const reserved = BigInt(storage.get('reservedPayoutWei') || '0');
    const maxPayout = BigInt(play.maxPayoutWei);
    const stake = BigInt(play.stakeWei);
    const payout = won ? maxPayout : 0n;

    if (reserved < maxPayout) throw new Error('reserved liability underflow');
    if (tracked < reserved) throw new Error('bankroll accounting invariant failed');
    if (tracked < payout) throw new Error('bankroll cannot cover payout');

    const nextReserved = reserved - maxPayout;
    const nextTracked = tracked - payout;
    if (nextTracked < nextReserved) throw new Error('payout would under-collateralize pending plays');

    play.status = 'settled';
    play.won = won;
    play.payoutWei = String(payout);
    play.settledBy = String(msg.sender).toLowerCase();
    play.settlementBlock = String(chain.blockNumber);

    storage.set('reservedPayoutWei', String(nextReserved));
    storage.set('trackedFundsWei', String(nextTracked));
    storage.set('play:' + id, JSON.stringify(play));
    storage.set('totalSettled', String(BigInt(storage.get('totalSettled') || '0') + 1n));

    // If transfer fails, the transaction must revert atomically. This must be
    // confirmed with a live testnet payout before the contract is used for wagers.
    if (payout > 0n) transfer(play.player, payout);

    emit('PlaySettled', {
      playId: id,
      player: play.player,
      won,
      stakeWei: String(stake),
      payoutWei: String(payout),
      status: play.status,
    });

    return { playId: id, status: play.status, won, payoutWei: String(payout) };
  },

  // Recovery only after 300 blocks from play creation; this is NOT game timing.
  // It gives the resolver time to settle, while providing an escape if it is offline.
  refundPendingPlay(playId) {
    if (storage.get('initialized') !== 'true') throw new Error('contract not initialized');
    if (String(msg.sender || '').toLowerCase() !== storage.get('owner')) {
      throw new Error('owner only');
    }

    const id = String(playId || '');
    const key = 'play:' + id;
    const raw = storage.get(key);
    if (!raw) throw new Error('unknown play');

    const play = JSON.parse(raw);
    if (play.status !== 'pending') throw new Error('play is not pending');

    const currentBlock = BigInt(String(chain.blockNumber));
    const refundAt = BigInt(String(play.refundAvailableAtBlock));
    if (currentBlock < refundAt) {
      throw new Error('refund is available only after the recovery block');
    }

    const tracked = BigInt(storage.get('trackedFundsWei') || '0');
    const reserved = BigInt(storage.get('reservedPayoutWei') || '0');
    const stake = BigInt(play.stakeWei);
    const maxPayout = BigInt(play.maxPayoutWei);

    if (tracked < stake || reserved < maxPayout) throw new Error('accounting invariant failed');

    const nextTracked = tracked - stake;
    const nextReserved = reserved - maxPayout;
    if (nextTracked < nextReserved) throw new Error('refund would under-collateralize pending plays');

    play.status = 'refunded';
    play.payoutWei = '0';
    play.refundedBlock = String(currentBlock);
    storage.set('trackedFundsWei', String(nextTracked));
    storage.set('reservedPayoutWei', String(nextReserved));
    storage.set(key, JSON.stringify(play));

    // Must be confirmed that transfer failure reverts state writes before use.
    transfer(play.player, stake);

    emit('PlayRefunded', {
      playId: id,
      player: play.player,
      stakeWei: String(stake),
      refundedBlock: String(currentBlock),
    });
    return { playId: id, status: 'refunded', refundWei: String(stake) };
  },

  setResolver(nextResolver) {
    if (storage.get('initialized') !== 'true') throw new Error('contract not initialized');
    if (String(msg.sender || '').toLowerCase() !== storage.get('owner')) throw new Error('owner only');

    const toHex = (addr) => {
      // Runtime msg.sender is 0x hex; IDE/explorer show ase1. Normalize both to 0x hex.
      const a = String(addr || '').toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(a)) return a;
      if (!/^ase1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(a)) throw new Error('invalid address format');
      const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
      const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
      const data = [];
      for (let i = 4; i < a.length; i++) data.push(CH.indexOf(a.charAt(i)));
      const vals = [3, 3, 3, 0, 1, 19, 5].concat(data);
      let chk = 1;
      for (let j = 0; j < vals.length; j++) {
        const top = chk >>> 25;
        chk = (((chk & 0x1ffffff) << 5) ^ vals[j]) >>> 0;
        for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ G[i]) >>> 0;
      }
      if (chk !== 1) throw new Error('address checksum invalid');
      let acc = 0, bits = 0, hex = '';
      for (let j = 0; j < 32; j++) {
        acc = (acc << 5) | data[j];
        bits += 5;
        while (bits >= 8) {
          bits -= 8;
          hex += ((acc >> bits) & 255).toString(16).padStart(2, '0');
          acc &= (1 << bits) - 1;
        }
      }
      return '0x' + hex;
    };

    const resolver = toHex(nextResolver);
    storage.set('resolver', resolver);
    emit('ResolverChanged', { resolver });
    return resolver;
  },

  setPaused(pausedInput) {
    if (storage.get('initialized') !== 'true') throw new Error('contract not initialized');
    if (String(msg.sender || '').toLowerCase() !== storage.get('owner')) throw new Error('owner only');
    let paused;
    if (pausedInput === true || pausedInput === 'true') paused = true;
    else if (pausedInput === false || pausedInput === 'false') paused = false;
    else throw new Error('paused must be true or false');
    storage.set('paused', paused ? 'true' : 'false');
    emit('PauseChanged', { paused });
    return paused;
  },

  withdrawSurplus(to, amountWei) {
    if (storage.get('initialized') !== 'true') throw new Error('contract not initialized');
    if (String(msg.sender || '').toLowerCase() !== storage.get('owner')) throw new Error('owner only');

    const toHex = (addr) => {
      // Runtime msg.sender is 0x hex; IDE/explorer show ase1. Normalize both to 0x hex.
      const a = String(addr || '').toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(a)) return a;
      if (!/^ase1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(a)) throw new Error('invalid address format');
      const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
      const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
      const data = [];
      for (let i = 4; i < a.length; i++) data.push(CH.indexOf(a.charAt(i)));
      const vals = [3, 3, 3, 0, 1, 19, 5].concat(data);
      let chk = 1;
      for (let j = 0; j < vals.length; j++) {
        const top = chk >>> 25;
        chk = (((chk & 0x1ffffff) << 5) ^ vals[j]) >>> 0;
        for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ G[i]) >>> 0;
      }
      if (chk !== 1) throw new Error('address checksum invalid');
      let acc = 0, bits = 0, hex = '';
      for (let j = 0; j < 32; j++) {
        acc = (acc << 5) | data[j];
        bits += 5;
        while (bits >= 8) {
          bits -= 8;
          hex += ((acc >> bits) & 255).toString(16).padStart(2, '0');
          acc &= (1 << bits) - 1;
        }
      }
      return '0x' + hex;
    };

    const recipient = toHex(to);
    const amount = BigInt(String(amountWei));
    if (amount <= 0n) throw new Error('withdrawal amount must be positive');

    const tracked = BigInt(storage.get('trackedFundsWei') || '0');
    const reserved = BigInt(storage.get('reservedPayoutWei') || '0');
    if (tracked < reserved) throw new Error('bankroll accounting invariant failed');
    const available = tracked - reserved;
    if (available < amount) throw new Error('withdrawal would consume reserved bankroll');

    storage.set('trackedFundsWei', String(tracked - amount));
    transfer(recipient, amount);
    emit('SurplusWithdrawn', { to: recipient, amountWei: String(amount) });
    return String(tracked - amount);
  },

  getOwner() {
    return storage.get('owner') || null;
  },

  getResolver() {
    return storage.get('resolver') || null;
  },

  getPaused() {
    return storage.get('paused') === 'true';
  },

  getPlay(playId) {
    const raw = storage.get('play:' + String(playId || ''));
    return raw ? JSON.parse(raw) : null;
  },

  getAccounting() {
    const tracked = BigInt(storage.get('trackedFundsWei') || '0');
    const reserved = BigInt(storage.get('reservedPayoutWei') || '0');
    return {
      initialized: storage.get('initialized') === 'true',
      trackedFundsWei: String(tracked),
      reservedPayoutWei: String(reserved),
      availableSurplusWei: String(tracked - reserved),
      invariantOk: tracked >= reserved,
      totalPlays: storage.get('totalPlays') || '0',
      totalSettled: storage.get('totalSettled') || '0',
      paused: storage.get('paused') === 'true',
      refundDelayBlocks: '300',
    };
  },

  getPolicy() {
    return {
      minStakeWei: '100000000000000000',
      maxStakeWei: '10000000000000000000',
      minMultiplierHundredths: '105',
      maxMultiplierHundredths: '5000',
      maxGrossPayoutWei: '100000000000000000000',
      payoutIncludesStake: true,
      outcomeMode: 'authorized-operator-resolver-not-provably-fair',
    };
  },
});