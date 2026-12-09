import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const EMPLOYEE = { user_id: 'demo-0001', user_name: '演示员工甲' };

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
  const api = loadTs(
    new URL('../../src/app/workbench/api.ts', import.meta.url),
    { '@/app/infra/http/backendUrl': { getBackendBaseUrl: () => '' } },
  );
  return { api, storage };
}

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
const ok = (data) => json(200, { code: 0, msg: 'ok', data });

// Answer requests in order; record what was sent.
function serve(...responses) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      authorization: init.headers.get('Authorization'),
      body: init.body && JSON.parse(init.body),
    });
    return responses.shift()();
  };
  return calls;
}

const settle = async () => {
  for (let i = 0; i < 20; i++)
    await new Promise((resolve) => setImmediate(resolve));
};

// The sign-in page stores the token the login resolves with.
async function loggedIn() {
  const loaded = load();
  serve(() => ok({ token: 'demo-token', employee: EMPLOYEE }));
  loaded.storage.set(
    'token',
    await loaded.api.login('demo-0001', 'demo-password'),
  );
  return loaded;
}

test('login resolves with the token for the sign-in page, which the requests then send', async () => {
  const { api, storage } = load();
  let notified = 0;
  api.subscribeToken(() => notified++);
  const calls = serve(
    () => ok({ token: 'demo-token', employee: EMPLOYEE }),
    () => ok({ tasks: [] }),
    () => ok({ turns: [], next_before: null }),
  );
  assert.equal(await api.login('demo-0001', 'demo-password'), 'demo-token');
  assert.equal(api.getToken(), null);
  assert.equal(notified, 0);
  storage.set('token', 'demo-token');
  assert.deepEqual(await api.listTasks(), []);
  await api.getHistory('demo-task', 'cursor/one+two', 20);
  assert.deepEqual(calls, [
    {
      url: '/api/v1/workbench/auth/login',
      method: 'POST',
      authorization: null,
      body: { user_id: 'demo-0001', password: 'demo-password' },
    },
    {
      url: '/api/v1/workbench/tasks',
      method: 'GET',
      authorization: 'Bearer demo-token',
      body: undefined,
    },
    {
      url: '/api/v1/workbench/tasks/demo-task/history?before=cursor%2Fone%2Btwo&limit=20',
      method: 'GET',
      authorization: 'Bearer demo-token',
      body: undefined,
    },
  ]);
});

test('any 401 clears the token and signals the login page', async () => {
  const { api } = await loggedIn();
  let notified = 0;
  api.subscribeToken(() => notified++);
  serve(() => json(401, { code: -1, msg: 'token expired' }));
  await assert.rejects(api.getMe(), { status: 401, code: '-1' });
  assert.equal(api.getToken(), null);
  assert.equal(notified, 1);
});

test('a late response cannot supply bots or sign out a replacement session', async () => {
  for (const status of [200, 401]) {
    const { api, storage } = await loggedIn();
    let finish;
    serve(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const request = api.listBots();
    storage.set('token', 'replacement-session');
    finish(json(status, { code: 0, data: { bots: [] } }));
    await assert.rejects(request, { name: 'AbortError' });
    assert.equal(api.getToken(), 'replacement-session');
  }
});

test('a cancelled employee list request leaves its Retry-After wait and can retry', async () => {
  const { api } = await loggedIn();
  const calls = serve(
    () => json(503, { code: 'busy' }, { 'Retry-After': '90' }),
    () => ok({ bots: [] }),
  );
  const controller = new AbortController();
  const request = api.listBots(controller.signal);
  await settle();
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  assert.deepEqual(await api.listBots(), []);
  assert.equal(calls.length, 2);
});

test('401 cleanup targets the request session even if storage changes during response handling', async () => {
  const { api, storage } = await loggedIn();
  const response = json(401, { code: 'expired', msg: 'expired' });
  Object.defineProperty(response, 'status', {
    get() {
      storage.set('token', 'replacement-session');
      return 401;
    },
  });
  serve(() => response);
  await assert.rejects(api.listBots(), { status: 401 });
  assert.equal(api.getToken(), 'replacement-session');
});

test('workbench editing requires local resource management and any membership can enter administration', async () => {
  const { api } = await loggedIn();
  const entry = (source, permissions) => ({
    workspace: { source },
    permissions,
  });
  const cases = [
    [[], false, false],
    [[entry('local', ['resource.view'])], true, false],
    [[entry('local', ['resource.manage'])], true, true],
    [[entry('cloud_projection', ['resource.manage'])], true, false],
  ];
  for (const [workspaces, isMember, canManage] of cases) {
    const calls = serve(() => ok({ workspaces }));
    assert.deepEqual(await api.getWorkspaceAccess(), { isMember, canManage });
    assert.equal(calls[0].url, '/api/v1/workspaces/bootstrap');
    assert.equal(calls[0].authorization, 'Bearer demo-token');
  }
});

test('a 503 waits for Retry-After and retries with the token kept', async (t) => {
  const { api } = await loggedIn();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = serve(
    () =>
      json(
        503,
        {
          code: 'authentication_unavailable',
          msg: 'Authentication is temporarily unavailable, please retry',
        },
        { 'Retry-After': '2' },
      ),
    () => ok(EMPLOYEE),
  );
  const me = api.getMe();
  await settle();
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1999);
  await settle();
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(await me, EMPLOYEE);
  assert.equal(api.getToken(), 'demo-token');
  assert.equal(calls[1].authorization, 'Bearer demo-token');
});

test('a 503 that persists surfaces its code and keeps the token', async () => {
  const { api } = await loggedIn();
  const busy = () =>
    json(503, { code: 'busy', msg: 'busy' }, { 'Retry-After': '0' });
  const calls = serve(busy, busy, busy);
  await assert.rejects(api.listBots(), { status: 503, code: 'busy' });
  assert.equal(calls.length, 3);
  assert.equal(api.getToken(), 'demo-token');
});

test('other errors surface the code and msg of the body without retrying', async () => {
  const { api } = await loggedIn();
  const calls = serve(() =>
    json(404, { code: 'task_not_found', msg: 'task not found' }),
  );
  await assert.rejects(api.renameTask('demo-task', '演示任务'), {
    name: 'Error',
    status: 404,
    code: 'task_not_found',
    message: 'task not found',
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { title: '演示任务' });
  assert.equal(api.getToken(), 'demo-token');
});
