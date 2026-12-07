import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const source = (path) => new URL(`../../src/app/${path}.ts`, import.meta.url);

// A fresh browser storage and fresh modules for each test.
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

// Serve each run as a stream the test writes to. `json` answers the other
// requests (history, task creation) by URL; those are not recorded. File lists,
// fetched on open and after each run, are empty unless `json` names them.
function serveStreams(json = {}) {
  const encoder = new TextEncoder();
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = url.replace('/api/v1/workbench', '').split('?')[0];
    const artifacts = /^\/tasks\/[^/]+\/artifacts$/.test(path);
    if (Object.hasOwn(json, path) || artifacts) {
      const data = Object.hasOwn(json, path) ? json[path] : { artifacts: [] };
      return new Response(
        JSON.stringify({
          code: 0,
          msg: 'ok',
          data: Array.isArray(data) ? data.shift() : data,
        }),
      );
    }
    const request = { url, init, aborted: false };
    requests.push(request);
    const body = new ReadableStream({
      start(controller) {
        request.push = (text) => controller.enqueue(encoder.encode(text));
        request.close = () => controller.close();
        // The connection drops, as a browser reports it: not a server answer.
        request.fail = () => controller.error(new TypeError('network error'));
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

  const before = Date.now();
  const sent = store.sendMessage('demo-task-a', '你好');
  let task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, true);
  // The turn keeps when it was sent; the status line counts from there.
  assert.deepEqual(task.turns, [
    { text: '你好', sent_at: task.turns[0].sent_at, frames: [] },
  ]);
  assert.ok(task.turns[0].sent_at >= before);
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

test('a send the server refuses ends the turn with its error', async () => {
  const { store, mergeTurn } = load();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ code: 'not_assigned', msg: 'bot not assigned' }),
      { status: 403 },
    );
  await store.sendMessage('demo-task-a', '演示');
  const task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.deepEqual(mergeTurn(task.turns[0]).state, {
    status: 'error',
    code: 'not_assigned',
    msg: 'bot not assigned',
  });
});

test('a broken stream is followed again from its last frame; the queue waits for the run to end', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { store, mergeTurn } = load();
  const requests = serveStreams();
  const sent = store.sendMessage('demo-task-a', '演示');
  await settle();
  requests[0].push(deltaLine(1, '一半'));
  await settle();
  store.submitMessage('demo-task-a', '下一条');
  // The connection closes without a terminal frame: the run is still going.
  requests[0].close();
  await settle();
  let task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, true);
  assert.equal(mergeTurn(task.turns[0]).state.status, 'running');
  assert.equal(task.queue.length, 1);
  assert.equal(requests.length, 1);

  t.mock.timers.tick(1000);
  await settle();
  const resumed =
    '/api/v1/workbench/tasks/demo-task-a/stream?after=1&run_id=run-demo-0001';
  assert.equal(requests[1].url, resumed);
  // A failed attempt waits twice as long before the next.
  requests[1].fail();
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(requests.length, 2);
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(requests[2].url, resumed);
  assert.equal(store.getTaskState('demo-task-a').queue.length, 1);

  requests[2].push(deltaLine(1, '一半'));
  requests[2].push(deltaLine(2, '一半，全部'));
  requests[2].push(completedLine);
  requests[2].close();
  await sent;
  await settle();
  task = store.getTaskState('demo-task-a');
  assert.equal(task.turns[0].frames.length, 3);
  assert.equal(mergeTurn(task.turns[0]).reply, '一半，全部');
  assert.equal(mergeTurn(task.turns[0]).state.status, 'completed');
  // The run ended, so the queued message goes out.
  assert.deepEqual(task.queue, []);
  assert.equal(requests[3].init.method, 'POST');
  assert.equal(JSON.parse(requests[3].init.body).text, '下一条');
  requests[3].push(completedLine);
  requests[3].close();
  await settle();
});

test('a send that broke before any frame ends with network when no run is in progress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { store, mergeTurn } = load();
  const requests = serveStreams();
  const sent = store.sendMessage('demo-task-a', '演示');
  await settle();
  requests[0].fail();
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(
    requests[1].url,
    '/api/v1/workbench/tasks/demo-task-a/stream?after=0',
  );
  requests[1].push(`${JSON.stringify({ kind: 'idle' })}\n`);
  requests[1].close();
  await sent;
  const task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  // The message stays, marked failed, instead of being replaced by history.
  assert.deepEqual(
    task.turns.map((turn) => turn.text),
    ['演示'],
  );
  assert.equal(mergeTurn(task.turns[0]).state.code, 'network');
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
});

// A history turn whose run had streamed up to `sequence` when the page loaded.
const runningTurn = (sequence) => ({
  event_id: 'wb:demo-task-a:1',
  text: '查询 RN-DEMO-0001',
  created_at: '2026-01-01T00:00:00Z',
  frames: [JSON.parse(deltaLine(sequence, '正在查询'))],
});

test('opening a task with an unended turn follows its run after the last sequence', async () => {
  const { store, mergeTurn } = load();
  const ended = {
    ...runningTurn(1),
    frames: [
      JSON.parse(deltaLine(2, '正在查询 RN-DEMO-0001')),
      { kind: 'completed', data: { run_id: RUN } },
    ],
  };
  const requests = serveStreams({
    '/tasks/demo-task-a/history': [
      { turns: [runningTurn(1)], next_before: null },
      { turns: [ended], next_before: null },
    ],
  });
  const opened = store.openTask('demo-task-a');
  await settle();
  assert.equal(
    requests[0].url,
    '/api/v1/workbench/tasks/demo-task-a/stream?after=1&run_id=run-demo-0001',
  );
  assert.equal(store.getTaskState('demo-task-a').streaming, true);
  // The stream replays from its own buffer; frames already shown are dropped.
  requests[0].push(deltaLine(1, '正在查询'));
  requests[0].push(deltaLine(2, '正在查询 RN-DEMO-0001'));
  requests[0].push(deltaLine(2, '正在查询 RN-DEMO-0001'));
  requests[0].push(completedLine);
  requests[0].close();
  await opened;
  const task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.equal(task.turns.length, 1);
  assert.equal(task.turns[0].frames.length, 3);
  assert.equal(mergeTurn(task.turns[0]).reply, '正在查询 RN-DEMO-0001');
  assert.equal(mergeTurn(task.turns[0]).state.status, 'completed');

  // Opening it again reads the newest page; its ended turn is not followed.
  await store.openTask('demo-task-a');
  assert.equal(requests.length, 1);
  assert.equal(
    mergeTurn(store.getTaskState('demo-task-a').turns[0]).state.status,
    'completed',
  );
});

test('a run the task list reports is loaded and followed although the newest turn here ended', async () => {
  const { store, mergeTurn } = load();
  const ended = {
    ...runningTurn(1),
    frames: [
      JSON.parse(deltaLine(1, '已完成')),
      { kind: 'completed', data: { run_id: RUN } },
    ],
  };
  const scheduledRun = 'run-demo-0002';
  const started = JSON.parse(deltaLine(3, '定时汇总'));
  started.data.run_id = scheduledRun;
  const scheduled = {
    event_id: 'wb:demo-task-a:2',
    text: '每日汇总演示',
    created_at: '2026-01-02T00:00:00Z',
    frames: [started],
  };
  const requests = serveStreams({
    '/tasks/demo-task-a/history': [
      { turns: [ended], next_before: null },
      { turns: [ended, scheduled], next_before: null },
    ],
  });
  await store.openTask('demo-task-a');
  assert.equal(requests.length, 0);

  // The list says a run is in progress, started after these turns were read.
  const opened = store.openTask('demo-task-a', true);
  await settle();
  assert.equal(
    requests[0].url,
    `/api/v1/workbench/tasks/demo-task-a/stream?after=3&run_id=${scheduledRun}`,
  );
  requests[0].push(
    `${JSON.stringify({ kind: 'completed', data: { run_id: scheduledRun } })}\n`,
  );
  requests[0].close();
  await opened;
  const task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.deepEqual(
    task.turns.map((turn) => turn.text),
    ['查询 RN-DEMO-0001', '每日汇总演示'],
  );
  assert.equal(mergeTurn(task.turns[1]).state.status, 'completed');
});

test('a reported run not yet in the history is waited for through the ended turn', async () => {
  const { store, mergeTurn } = load();
  const ended = {
    ...runningTurn(1),
    frames: [
      JSON.parse(deltaLine(1, '已完成')),
      { kind: 'completed', data: { run_id: RUN } },
    ],
  };
  const scheduledRun = 'run-demo-0002';
  const started = JSON.parse(deltaLine(3, '定时汇总'));
  started.data.run_id = scheduledRun;
  const scheduled = {
    event_id: 'wb:demo-task-a:2',
    text: '每日汇总演示',
    created_at: '2026-01-02T00:00:00Z',
    frames: [started],
  };
  const requests = serveStreams({
    '/tasks/demo-task-a/history': [
      { turns: [ended], next_before: null },
      { turns: [ended], next_before: null },
      { turns: [ended, scheduled], next_before: null },
    ],
  });
  await store.openTask('demo-task-a');

  // The list reports the run before the history has it.
  const opened = store.openTask('demo-task-a', true);
  await settle();
  assert.equal(
    requests[0].url,
    `/api/v1/workbench/tasks/demo-task-a/stream?after=1&run_id=${RUN}`,
  );
  // The server answers once the new run has sent its first frame.
  requests[0].push(`${JSON.stringify({ kind: 'idle' })}\n`);
  requests[0].close();
  await settle();
  assert.equal(
    requests[1].url,
    `/api/v1/workbench/tasks/demo-task-a/stream?after=3&run_id=${scheduledRun}`,
  );
  requests[1].push(
    `${JSON.stringify({ kind: 'completed', data: { run_id: scheduledRun } })}\n`,
  );
  requests[1].close();
  await opened;
  // The newer turn is followed on its own, after the first stream's end.
  await settle();
  const task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.deepEqual(
    task.turns.map((turn) => turn.text),
    ['查询 RN-DEMO-0001', '每日汇总演示'],
  );
  assert.equal(mergeTurn(task.turns[1]).state.status, 'completed');
});

test('an idle stream reloads the newest turns from history', async () => {
  const { store, mergeTurn } = load();
  const ended = {
    ...runningTurn(1),
    frames: [
      JSON.parse(deltaLine(1, '已完成')),
      { kind: 'completed', data: { run_id: RUN } },
    ],
  };
  const requests = serveStreams({
    '/tasks/demo-task-a/history': [
      { turns: [runningTurn(1)], next_before: null },
      { turns: [ended], next_before: null },
    ],
  });
  const opened = store.openTask('demo-task-a');
  await settle();
  requests[0].push(`${JSON.stringify({ kind: 'idle' })}\n`);
  requests[0].close();
  await opened;
  const task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.equal(task.turns.length, 1);
  assert.equal(mergeTurn(task.turns[0]).state.status, 'completed');
  assert.equal(mergeTurn(task.turns[0]).reply, '已完成');
});

test('a reconnect that finds another run reloads history and follows the newer turn', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { store, mergeTurn } = load();
  const otherRun = 'run-demo-0002';
  const otherLine = (sequence, content) => {
    const frame = JSON.parse(deltaLine(sequence, content));
    frame.data.run_id = otherRun;
    return `${JSON.stringify(frame)}\n`;
  };
  const first = {
    event_id: 'wb:demo-task-a:1',
    text: '演示',
    created_at: '2026-01-01T00:00:00Z',
    frames: [
      JSON.parse(deltaLine(1, '一半')),
      JSON.parse(deltaLine(2, '一半，全部')),
      { kind: 'completed', data: { run_id: RUN } },
    ],
  };
  const second = {
    event_id: 'wb:demo-task-a:2',
    text: '每日汇总演示',
    created_at: '2026-01-01T00:01:00Z',
    frames: [JSON.parse(otherLine(1, '定时'))],
  };
  const requests = serveStreams({
    '/tasks/demo-task-a/history': { turns: [first, second], next_before: null },
  });
  const sent = store.sendMessage('demo-task-a', '演示');
  await settle();
  requests[0].push(deltaLine(1, '一半'));
  requests[0].close();
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(
    requests[1].url,
    '/api/v1/workbench/tasks/demo-task-a/stream?after=1&run_id=run-demo-0001',
  );
  // The first run ended while the connection was down and a scheduled one
  // started. The server answers idle then; should frames of the other run
  // still arrive, the client's own check catches them.
  requests[1].push(otherLine(1, '定时'));
  await sent;
  await settle();
  // Its frames stay out of the first turn and its connection is closed.
  assert.equal(requests[1].aborted, true);

  let task = store.getTaskState('demo-task-a');
  assert.deepEqual(
    task.turns.map((turn) => turn.text),
    ['演示', '每日汇总演示'],
  );
  assert.equal(mergeTurn(task.turns[0]).reply, '一半，全部');
  assert.equal(mergeTurn(task.turns[0]).state.status, 'completed');
  assert.equal(task.streaming, true);
  assert.equal(
    requests[2].url,
    `/api/v1/workbench/tasks/demo-task-a/stream?after=1&run_id=${otherRun}`,
  );
  requests[2].push(otherLine(2, '定时汇总'));
  requests[2].push(
    `${JSON.stringify({ kind: 'completed', data: { run_id: otherRun } })}\n`,
  );
  requests[2].close();
  await settle();
  task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.equal(mergeTurn(task.turns[1]).reply, '定时汇总');
  assert.equal(mergeTurn(task.turns[1]).state.status, 'completed');
});

test('a run that ended unseen ends its turn with network when history fails', async () => {
  const { store, mergeTurn } = load();
  const requests = serveStreams({
    '/tasks/demo-task-a/history': [
      { turns: [runningTurn(1)], next_before: null },
    ],
  });
  const opened = store.openTask('demo-task-a');
  await settle();
  // The history request after the idle frame fails.
  globalThis.fetch = async () => {
    throw new TypeError('network error');
  };
  requests[0].push(`${JSON.stringify({ kind: 'idle' })}\n`);
  requests[0].close();
  await opened;
  const task = store.getTaskState('demo-task-a');
  assert.equal(task.streaming, false);
  assert.deepEqual(mergeTurn(task.turns[0]).state, {
    status: 'error',
    code: 'network',
    msg: 'the connection to the server was lost',
  });
});

test('messages typed during a run queue, can be withdrawn and go out after it', async () => {
  const { store } = load();
  const requests = serveStreams();
  const sent = store.sendMessage('demo-task-a', '第一条');
  await settle();
  store.submitMessage('demo-task-a', '第二条');
  store.submitMessage('demo-task-a', '第三条');
  let task = store.getTaskState('demo-task-a');
  assert.deepEqual(
    task.queue.map((item) => item.text),
    ['第二条', '第三条'],
  );
  store.withdrawQueued('demo-task-a', task.queue[0].id);
  assert.deepEqual(
    store.getTaskState('demo-task-a').queue.map((item) => item.text),
    ['第三条'],
  );
  assert.equal(requests.length, 1);

  requests[0].push(completedLine);
  requests[0].close();
  await sent;
  await settle();
  task = store.getTaskState('demo-task-a');
  assert.deepEqual(task.queue, []);
  assert.equal(task.streaming, true);
  assert.equal(requests.length, 2);
  assert.equal(JSON.parse(requests[1].init.body).text, '第三条');
  assert.deepEqual(
    task.turns.map((turn) => turn.text),
    ['第一条', '第三条'],
  );
  requests[1].push(completedLine);
  requests[1].close();
  await settle();
  assert.equal(store.getTaskState('demo-task-a').streaming, false);
});

test('startTask shows the message under a draft at once and moves it to the new task', async () => {
  const { store } = load();
  const created = {
    uuid: 'demo-task-new',
    bot_uuid: 'demo-bot',
    title: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const requests = serveStreams({ '/tasks': created });
  const upserted = [];
  const key = store.startTask('demo-bot', '查询 DM-0001 演示零件', (task) =>
    upserted.push(task),
  );
  assert.equal(store.isDraft(key), true);
  let draft = store.getTaskState(key);
  assert.equal(draft.streaming, true);
  assert.deepEqual(
    draft.turns.map((turn) => turn.text),
    ['查询 DM-0001 演示零件'],
  );

  await settle();
  draft = store.getTaskState(key);
  assert.equal(draft.movedTo, 'demo-task-new');
  assert.deepEqual(upserted, [created]);
  const task = store.getTaskState('demo-task-new');
  assert.equal(task.streaming, true);
  assert.equal(task.turns.length, 1);
  assert.equal(
    requests[0].url,
    '/api/v1/workbench/tasks/demo-task-new/messages',
  );
  requests[0].push(completedLine);
  requests[0].close();
  await settle();
  assert.equal(store.getTaskState('demo-task-new').streaming, false);
});
