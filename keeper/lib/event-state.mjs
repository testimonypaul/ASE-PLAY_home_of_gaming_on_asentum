const SETTLEMENT_EVENTS = new Set(['FlipSettled', 'FlipAutoSettled', 'FlipRefunded']);

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseJson(value) {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function hasPlayIdentity(value) {
  if (!isRecord(value)) return false;
  const flipId = value.flipId ?? value.flip_id;
  const playId = value.playId ?? value.play_id;
  return flipId !== undefined && flipId !== null && playId !== undefined && playId !== null;
}

/** Extract the emitted object from the SDK's decoded event-log variants. */
export function extractEventPayload(log) {
  const candidates = [
    log?.args,
    log?.data,
    log?.payload,
    log?.eventData,
    log?.returnValue,
    log?.values,
    log?.decoded?.args,
    log?.event?.args,
    log,
  ];

  for (const rawCandidate of candidates) {
    const candidate = parseJson(rawCandidate);
    if (hasPlayIdentity(candidate)) return candidate;
    if (isRecord(candidate)) {
      for (const nested of [candidate.args, candidate.data, candidate.payload, candidate.value]) {
        const parsedNested = parseJson(nested);
        if (hasPlayIdentity(parsedNested)) return parsedNested;
      }
    }
  }

  const keys = isRecord(log) ? Object.keys(log).join(', ') : typeof log;
  throw new Error(`Could not decode Flip event payload. SDK log fields: ${keys || '(none)'}`);
}

function normalizeId(value, field) {
  const result = String(value ?? '').trim();
  if (!result || result.length > 128) throw new Error(`Invalid ${field} in contract event`);
  return result;
}

function eventPosition(log) {
  const raw = log?.blockNumber ?? log?.block ?? 0;
  const blockNumber = Number(raw);
  const logIndex = Number(log?.logIndex ?? log?.index ?? 0);
  return {
    blockNumber: Number.isFinite(blockNumber) ? blockNumber : 0,
    logIndex: Number.isFinite(logIndex) ? logIndex : 0,
  };
}

/** Apply event logs in chain order to the keeper's reconstructed pending-play map. */
export function applyContractEvents(state, namedLogs) {
  const ordered = [...namedLogs].sort((a, b) => {
    const pa = eventPosition(a.log);
    const pb = eventPosition(b.log);
    return pa.blockNumber - pb.blockNumber || pa.logIndex - pb.logIndex;
  });

  for (const { eventName, log } of ordered) {
    const payload = extractEventPayload(log);
    const flipId = normalizeId(payload.flipId ?? payload.flip_id, 'flipId');
    const playId = normalizeId(payload.playId ?? payload.play_id, 'playId');
    const key = `${flipId}:${playId}`;

    if (eventName === 'FlipPlayed') {
      state.pending[key] = {
        flipId,
        playId,
        autoSettleAtBlock: String(payload.autoSettleAtBlock ?? payload.auto_settle_at_block ?? '0'),
        txHash: null,
        submittedAt: null,
      };
    } else if (SETTLEMENT_EVENTS.has(eventName)) {
      delete state.pending[key];
    }
  }
  return state;
}
