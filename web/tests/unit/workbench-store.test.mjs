import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const source = (path) => new URL(`../../src/app/${path}.ts`, import.meta.url);

// A fresh browser (storage, window) and fresh modules for each test.
function load() {
  const storage = new Map([['workbench_token', 'demo-token']]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: new EventTarget(),
  });
  const deps = {
    '@/app/infra/http/backendUrl': { getBackendBaseUrl: () => '' },
    '@/app/home/agents/components/debug-execution': loadTs(
      source('home/agents/components/debug-execution'),
    ),
  };
  const api = loadTs(source('workbench/api'), deps);
  const turns = loadTs(source('workbench/turns'), deps);
  const stream = loadTs(source('workbench/stream'), { ...deps, './api': api });
  const store = loadTs(source('workbench/store'), {
    ...deps,
    './api': api,
    './stream': stream,
  });
  return { api, store, mergeTurn: turns.mergeTurn };
}

const settle = async () => {
  for (let i = 0; i < 20; i++)
    await new Promise((resolve) => setImmediate(resolve));
};

const unloadWarns = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

// Serve each run as a stream the test writes to.
function serveStreams() {
  const encoder = new TextEncoder();
  const requests = [];
  globalThis.fetch = async (url, init) => {
    const request = { url, init, aborted: false };
    requests.push(request);
    const body = new ReadableStream({
      start(controller) {
        request.push = (text) => controller.enqueue(encoder.encode(text));
        request.close = () => controller.close();
        init.signal.addEventListener('abort', () => {
          request.aborted = true;
          controller.error(init.signal.reason);
        });
      },
    });
    return new Response(body, {
      headers: { 'Content-Type': 'application/x-ndjson' },
    });
  };
  return requests;
}

const RUN = 'run-demo-0001';
const deltaLine = (sequence, content) =>
  `${JSON.stringify({
    kind: 'result',
    data: {
      type: 'message.delta',
      data: { chunk: { role: 'assistant', content, msg_sequence: sequence } },
      sequence,
      timestamp: null,
      run_id: RUN,
      usage: null,
    },
  })}\n`;
const completedLine = `${JSON.stringify({ kind: 'completed', data: { run_id: RUN } })}\n`;

test('send appends each frame to a local turn until the run completes', async () => {
  const { store, mergeTurn } = load();
  const requests = serveStreams();
  let notified = 0;
  store.subscribe(() => notified++);
  assert.equal(unloadWarns(), false);

  const sent = store.sendMessage('demo-task-a', '你好');
  let task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, true);
  assert.deepEqual(task.turns, [{ text: '你好', frames: [] }]);
  assert.equal(unloadWarns(), true);
  await settle();
  assert.equal(requests[0].url, '/api/v1/workbench/tasks/demo-task-a/messages');

  const line = deltaLine(1, '演示员工甲，');
  requests[0].push(line.slice(0, 10));
  await settle();
  assert.equal(store.getTaskState('demo-task-a').turns[0].frames.length, 0);
  requests[0].push(`${line.slice(10)}\n${deltaLine(2, '演示员工甲，你好')}`);
  await settle();
  task = store.getTaskState('demo-task-a');
  assert.equal(task.turns[0].frames.length, 2);
  assert.equal(mergeTurn(task.turns[0]).reply, '演示员工甲，你好');
  assert.deepEqual(mergeTurn(task.turns[0]).state, { status: 'running' });

  requests[0].push(completedLine);
  requests[0].close();
  await sent;
  task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.equal(task.turns[0].frames.length, 3);
  assert.deepEqual(mergeTurn(task.turns[0]).state, {
    status: 'completed',
    run_id: RUN,
  });
  assert.equal(unloadWarns(), false);
  assert.ok(notified >= 4);
  assert.equal(store.getSnapshot().tasks['demo-task-a'], task);
});

test('one run per task: a second send while streaming is refused locally', async () => {
  const { store } = load();
  const requests = serveStreams();
  const sent = store.sendMessage('demo-task-a', '第一条');
  await assert.rejects(store.sendMessage('demo-task-a', '第二条'), {
    status: 409,
    code: 'task_busy',
  });
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(store.getTaskState('demo-task-a').turns.length, 1);
  // Another task runs at the same time.
  const parallel = store.sendMessage('demo-task-b', '另一条');
  await settle();
  assert.equal(requests.length, 2);
  for (const request of requests) {
    request.push(completedLine);
    request.close();
  }
  await Promise.all([sent, parallel]);
});

test('a refused send or a broken stream ends the turn with an error frame', async () => {
  const { store, mergeTurn } = load();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ code: 'not_assigned', msg: 'bot not assigned' }),
      { status: 403 },
    );
  await store.sendMessage('demo-task-a', '演示');
  let task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.deepEqual(mergeTurn(task.turns[0]).state, {
    status: 'error',
    code: 'not_assigned',
    msg: 'bot not assigned',
  });

  const requests = serveStreams();
  const sent = store.sendMessage('demo-task-a', '演示');
  await settle();
  requests[0].push(deltaLine(1, '一半'));
  requests[0].close();
  await sent;
  task = store.getTaskState('demo-task-a');
  assert.equal(task.turns.length, 2);
  assert.equal(mergeTurn(task.turns[1]).reply, '一半');
  assert.equal(mergeTurn(task.turns[1]).state.code, 'network');
  assert.equal(unloadWarns(), false);
});

test('history pages put older turns in front until next_before is null', async () => {
  const { store } = load();
  const turn = (text) => ({
    event_id: `wb:demo-task-a:${text}`,
    text,
    created_at: '2026-01-01T00:00:00Z',
    frames: [{ kind: 'completed', data: { run_id: `run-${text}` } }],
  });
  const pages = [
    { turns: [turn('c'), turn('d')], next_before: 'cursor-1' },
    { turns: [turn('a'), turn('b')], next_before: null },
  ];
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return new Response(
      JSON.stringify({ code: 0, msg: 'ok', data: pages.shift() }),
    );
  };
  const first = store.loadOlderTurns('demo-task-a');
  assert.equal(store.getTaskState('demo-task-a').loadingHistory, true);
  // A second call while a page is loading does nothing.
  await store.loadOlderTurns('demo-task-a');
  await first;
  assert.equal(store.getTaskState('demo-task-a').nextBefore, 'cursor-1');
  await store.loadOlderTurns('demo-task-a');
  await store.loadOlderTurns('demo-task-a');
  const task = store.getTaskState('demo-task-a');
  assert.deepEqual(
    task.turns.map((item) => item.text),
    ['a', 'b', 'c', 'd'],
  );
  assert.equal(task.nextBefore, null);
  assert.equal(task.loadingHistory, false);
  assert.deepEqual(urls, [
    '/api/v1/workbench/tasks/demo-task-a/history',
    '/api/v1/workbench/tasks/demo-task-a/history?before=cursor-1',
  ]);
});

test('clearing the token closes open streams and empties the store', async () => {
  const { api, store } = load();
  const requests = serveStreams();
  const sent = store.sendMessage('demo-task-a', '演示');
  await settle();
  requests[0].push(deltaLine(1, '一半'));
  await settle();
  api.logout();
  await sent;
  assert.equal(requests[0].aborted, true);
  assert.deepEqual(store.getSnapshot().tasks, {});
  assert.equal(unloadWarns(), false);
});

test('a 401 on the stream request clears the token and leaves no turn behind', async () => {
  const { api, store } = load();
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: -1, msg: 'invalid token' }), {
      status: 401,
    });
  await store.sendMessage('demo-task-a', '演示');
  assert.equal(api.getToken(), null);
  assert.deepEqual(store.getSnapshot().tasks, {});
  assert.equal(unloadWarns(), false);
});
