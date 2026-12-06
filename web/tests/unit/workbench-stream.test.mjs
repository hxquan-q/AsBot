import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const source = (path) => new URL(`../../src/app/${path}.ts`, import.meta.url);

function load() {
  const storage = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
  });
  const deps = {
    '@/app/infra/http/backendUrl': { getBackendBaseUrl: () => '' },
  };
  const api = loadTs(source('workbench/api'), deps);
  return loadTs(source('workbench/stream'), { ...deps, './api': api });
}

const frames = [
  {
    kind: 'result',
    data: {
      type: 'message.delta',
      data: { chunk: { content: '演示员工甲，你好', msg_sequence: 1 } },
      sequence: 1,
      timestamp: null,
      run_id: 'run-demo-0001',
      usage: null,
    },
  },
  { kind: 'completed', data: { run_id: 'run-demo-0001' } },
];

function chunked(bytes, size) {
  return new ReadableStream({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += size)
        controller.enqueue(bytes.slice(offset, offset + size));
      controller.close();
    },
  });
}

async function collect(iterable) {
  const items = [];
  for await (const item of iterable) items.push(item);
  return items;
}

test('frames split across chunks and multi-byte characters parse once complete, keepalives skipped', async () => {
  const { readFrames } = load();
  // Keepalive blank lines before, between and after; the last line has no newline.
  const text = `\n${JSON.stringify(frames[0])}\n\n\n${JSON.stringify(frames[1])}`;
  const bytes = new TextEncoder().encode(text);
  for (const size of [1, 2, 5, 7, bytes.length]) {
    assert.deepEqual(await collect(readFrames(chunked(bytes, size))), frames);
  }
  assert.deepEqual(
    await collect(readFrames(chunked(new TextEncoder().encode('\n\n'), 1))),
    [],
  );
});

test('streamMessage posts the text and yields frames until aborted', async () => {
  const { streamMessage } = load();
  const encoder = new TextEncoder();
  let request;
  let push;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    const body = new ReadableStream({
      start(controller) {
        push = (text) => controller.enqueue(encoder.encode(text));
        init.signal.addEventListener('abort', () =>
          controller.error(init.signal.reason),
        );
      },
    });
    return new Response(body, {
      headers: { 'Content-Type': 'application/x-ndjson' },
    });
  };
  const abort = new AbortController();
  const stream = streamMessage('demo-task', '演示', abort.signal);
  const first = stream.next();
  await new Promise((resolve) => setImmediate(resolve));
  push(`${JSON.stringify(frames[0])}\n`);
  assert.deepEqual((await first).value, frames[0]);
  assert.equal(request.url, '/api/v1/workbench/tasks/demo-task/messages');
  assert.equal(request.init.method, 'POST');
  assert.deepEqual(JSON.parse(request.init.body), { text: '演示' });
  const second = stream.next();
  abort.abort();
  await assert.rejects(second, { name: 'AbortError' });
});

test('a request refused before the stream starts rejects with the server code', async () => {
  const { streamMessage } = load();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 'task_busy',
        msg: 'this task is still answering the previous message',
      }),
      { status: 409 },
    );
  await assert.rejects(collect(streamMessage('demo-task', '演示')), {
    status: 409,
    code: 'task_busy',
  });
});

test('streamTask follows the run after a sequence; another employee task is not found', async () => {
  const { streamTask } = load();
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    return new Response(`${JSON.stringify({ kind: 'idle' })}\n`, {
      headers: { 'Content-Type': 'application/x-ndjson' },
    });
  };
  assert.deepEqual(await collect(streamTask('demo-task', 4, 'run-demo-0001')), [
    { kind: 'idle' },
  ]);
  assert.equal(
    requests[0].url,
    '/api/v1/workbench/tasks/demo-task/stream?after=4&run_id=run-demo-0001',
  );
  assert.equal(requests[0].init.method, undefined);
  // Before any frame names the run, only the sequence goes.
  await collect(streamTask('demo-task', 0, undefined));
  assert.equal(
    requests[1].url,
    '/api/v1/workbench/tasks/demo-task/stream?after=0',
  );

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ code: 'task_not_found', msg: 'task not found' }),
      { status: 404 },
    );
  await assert.rejects(collect(streamTask('demo-task-other', 0, undefined)), {
    status: 404,
    code: 'task_not_found',
  });
});
