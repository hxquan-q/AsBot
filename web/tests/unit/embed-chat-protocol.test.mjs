import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const { tokenIsFresh, takeStreamEvents } = loadTs(
  new URL('../../src/app/embed/chat/protocol.ts', import.meta.url),
);

const NOW = 1_800_000_000;

function token(claims) {
  const part = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature`;
}

test('a token is sent only while it has time left', () => {
  assert.equal(tokenIsFresh(token({ exp: NOW + 600 }), NOW), true);
  // Expired, or about to expire on the way to the server.
  assert.equal(tokenIsFresh(token({ exp: NOW - 1 }), NOW), false);
  assert.equal(tokenIsFresh(token({ exp: NOW + 10 }), NOW), false);
  // Too little left to cover the tool calls of a whole turn.
  assert.equal(tokenIsFresh(token({ exp: NOW + 200 }), NOW), false);
});

test('a token whose expiry cannot be read is renewed', () => {
  assert.equal(tokenIsFresh('', NOW), false);
  assert.equal(tokenIsFresh('not-a-token', NOW), false);
  assert.equal(tokenIsFresh(token({ sub: '1001' }), NOW), false);
  // base64url payload: `>>>` and `???` encode to `-` and `_`.
  assert.equal(
    tokenIsFresh(token({ exp: NOW + 600, name: '>>>???' }), NOW),
    true,
  );
});

test('reply stream events are read as they complete', () => {
  const first = takeStreamEvents(
    'event: accepted\ndata: {"message_id":"in_1"}\n\n' +
      ': keepalive\n\n' +
      'event: reply\ndata: {"reply_id":"r1","text":"MO-1 ',
  );
  assert.deepEqual(first.events, [
    { event: 'accepted', data: { message_id: 'in_1' } },
  ]);

  // The rest of the split event arrives with the next chunk.
  const second = takeStreamEvents(
    first.rest + '已完工","final":true}\n\nevent: done\ndata: {}\n\n',
  );
  assert.deepEqual(second.events, [
    {
      event: 'reply',
      data: { reply_id: 'r1', text: 'MO-1 已完工', final: true },
    },
    { event: 'done', data: {} },
  ]);
  assert.equal(second.rest, '');
});
