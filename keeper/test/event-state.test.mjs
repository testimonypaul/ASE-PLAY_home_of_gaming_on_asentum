import test from 'node:test';
import assert from 'node:assert/strict';
import { applyContractEvents, extractEventPayload } from '../lib/event-state.mjs';

test('extracts decoded payloads from common SDK log shapes', () => {
  assert.deepEqual(extractEventPayload({ args: { flipId: '1', playId: 'abc' } }), {
    flipId: '1', playId: 'abc',
  });
  assert.deepEqual(extractEventPayload({ data: JSON.stringify({ flipId: '2', playId: 'def' }) }), {
    flipId: '2', playId: 'def',
  });
  assert.deepEqual(extractEventPayload({ event: { args: { flipId: '3', playId: 'ghi' } } }), {
    flipId: '3', playId: 'ghi',
  });
});

test('reconstructs pending plays and removes settled/refunded plays', () => {
  const state = { pending: {} };
  applyContractEvents(state, [
    { eventName: 'FlipPlayed', log: { blockNumber: 10, args: { flipId: '1', playId: 'a', autoSettleAtBlock: '13' } } },
    { eventName: 'FlipPlayed', log: { blockNumber: 11, args: { flipId: '2', playId: 'a', autoSettleAtBlock: '14' } } },
    { eventName: 'FlipAutoSettled', log: { blockNumber: 15, args: { flipId: '1', playId: 'a' } } },
    { eventName: 'FlipRefunded', log: { blockNumber: 16, args: { flipId: '2', playId: 'a' } } },
    { eventName: 'FlipPlayed', log: { blockNumber: 17, args: { flipId: '1', playId: 'b', autoSettleAtBlock: '20' } } },
  ]);
  assert.deepEqual(Object.keys(state.pending), ['1:b']);
  assert.equal(state.pending['1:b'].autoSettleAtBlock, '20');
});

test('event order does not depend on input grouping order', () => {
  const state = { pending: {} };
  applyContractEvents(state, [
    { eventName: 'FlipAutoSettled', log: { blockNumber: 23, args: { flipId: '1', playId: 'a' } } },
    { eventName: 'FlipPlayed', log: { blockNumber: 20, args: { flipId: '1', playId: 'a', autoSettleAtBlock: '23' } } },
  ]);
  assert.equal(Object.keys(state.pending).length, 0);
});
