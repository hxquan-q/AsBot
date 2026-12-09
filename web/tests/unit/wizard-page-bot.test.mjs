import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { loadTs } from './load-ts.mjs';

const pluginEntities = loadTs(
  new URL('../../src/app/infra/entities/plugin/index.ts', import.meta.url),
);

function load(source, deps = {}, globals = {}) {
  const code = ts.transpileModule(
    fs.readFileSync(new URL('../../src/' + source, import.meta.url), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(
    (id) => {
      assert.ok(id in deps, id);
      return deps[id];
    },
    mod,
    mod.exports,
    ...Object.values(globals),
  );
  return mod.exports;
}

test('wizard Runner recovery waits for the matching plugin registration without installing twice', async () => {
  const scope = 'wizard-ai-runner';
  const pending = {
    scope,
    taskId: 12,
    pluginId: 'qa/runner',
    pluginAuthor: 'qa',
    pluginName: 'runner',
    pluginLabel: 'QA Runner',
    startedAt: -1000000,
    autoConfirmPermissions: true,
  };
  const storage = new Map([
    [`langbot-runner-install:alpha:${scope}`, JSON.stringify(pending)],
  ]);
  const calls = [],
    progress = [];
  let workspace = 'beta',
    tick = 0,
    polls = 0;
  const option = {
    name: 'plugin:qa/runner/default',
    label: { en_US: 'Registered Runner' },
  };
  const configTab = {
    name: 'ai',
    stages: [
      {
        name: 'runner',
        config: [
          {
            name: 'id',
            options: [{ name: 'plugin:qa/runner-neighbor/default' }],
          },
        ],
      },
    ],
  };
  const httpClient = {
    getAsyncTask: async (id) => {
      calls.push(['task', id]);
      return { runtime: { done: ++polls >= 2 } };
    },
    getGeneralPipelineMetadata: async () => {
      calls.push(['metadata']);
      if (calls.filter((value) => value[0] === 'metadata').length === 2)
        configTab.stages[0].config[0].options.push(option);
      return { configs: [configTab] };
    },
    installPluginFromMarketplace: async () =>
      assert.fail('recovery must not reinstall'),
  };
  const api = load(
    'app/home/agents/runner-marketplace.ts',
    {
      '@/app/infra/http/HttpClient': { httpClient },
      '@/app/infra/http': {},
      '@/app/infra/http/workspaceContext': {
        getActiveWorkspaceUuid: () => workspace,
      },
      '@/app/infra/entities/plugin': pluginEntities,
    },
    {
      window: new EventTarget(),
      CustomEvent,
      sessionStorage: {
        getItem: (key) => storage.get(key) ?? null,
        removeItem: (key) => storage.delete(key),
      },
      Date: { now: () => tick },
      setTimeout: (callback, ms) => {
        tick += ms;
        queueMicrotask(callback);
      },
    },
  );
  assert.equal(await api.resumePendingRunnerInstall(scope), null);
  workspace = 'alpha';
  assert.equal(await api.resumePendingRunnerInstall('other'), null);
  const recovered = await api.resumePendingRunnerInstall(scope, (task) =>
    progress.push(task.runtime.done),
  );
  assert.equal(recovered.runner, option);
  assert.equal(recovered.configTab, configTab);
  assert.deepEqual(progress, [false, true]);
  assert.deepEqual(calls, [
    ['task', 12],
    ['task', 12],
    ['metadata'],
    ['metadata'],
  ]);
  assert.equal(storage.size, 0);
  // A missing task is reconciled against the runner registry and releases its lock.
  const key = `langbot-runner-install:alpha:${scope}`;
  httpClient.getAsyncTask = async () => {
    throw { code: 404 };
  };
  storage.set(key, JSON.stringify(pending));
  assert.equal((await api.resumePendingRunnerInstall(scope)).runner, option);
  assert.equal(storage.size, 0);
  storage.set(key, JSON.stringify(pending));
  httpClient.getGeneralPipelineMetadata = async () => ({ configs: [] });
  await assert.rejects(
    api.resumePendingRunnerInstall(scope),
    (error) => error.code === 404,
  );
  assert.equal(storage.size, 0);

  storage.set(key, JSON.stringify(pending));
  const workspacesPolled = [];
  httpClient.getAsyncTask = async (_id, config) => {
    workspacesPolled.push(config.workspaceUuid);
    workspace = 'beta';
    return { runtime: { done: false } };
  };
  await assert.rejects(api.resumePendingRunnerInstall(scope), {
    name: 'AbortError',
  });
  assert.deepEqual(workspacesPolled, ['alpha']);
  assert.ok(storage.has(key));
  workspace = 'alpha';

  // Leaving the form aborts either in-flight read and retains the task for the next visit.
  for (const stage of ['getAsyncTask', 'getGeneralPipelineMetadata']) {
    storage.set(key, JSON.stringify(pending));
    const controller = new AbortController();
    let started;
    const observing = new Promise((resolve) => {
      started = resolve;
    });
    httpClient.getAsyncTask = async () => ({ runtime: { done: true } });
    httpClient[stage] = (...args) =>
      new Promise((_, reject) => {
        const { signal } = args.at(-1);
        assert.equal(signal, controller.signal);
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
        started();
      });
    const result = api.resumePendingRunnerInstall(
      scope,
      undefined,
      controller.signal,
    );
    await observing;
    controller.abort();
    await assert.rejects(result, { name: 'AbortError' });
    assert.ok(storage.has(key));
  }
});

test('wizard installation opts into backend confirmation while ordinary installation does not', async () => {
  for (const autoConfirmPermissions of [undefined, true]) {
    const requests = [];
    const intents = [];
    const runner = { name: 'plugin:qa/runner/default' };
    const configTab = {
      name: 'ai',
      stages: [{ name: 'runner', config: [{ name: 'id', options: [runner] }] }],
    };
    const api = load(
      'app/home/agents/runner-marketplace.ts',
      {
        '@/app/infra/http/HttpClient': {
          httpClient: {
            installPluginFromMarketplace: async (...args) => {
              requests.push(args);
              return { task_id: 12 };
            },
            getAsyncTask: async () => ({ runtime: { done: true } }),
            getGeneralPipelineMetadata: async () => ({ configs: [configTab] }),
          },
        },
        '@/app/infra/http': {},
        '@/app/infra/http/workspaceContext': {
          getActiveWorkspaceUuid: () => 'workspace',
        },
        '@/app/infra/entities/plugin': pluginEntities,
      },
      {
        window: new EventTarget(),
        CustomEvent,
        sessionStorage: {
          setItem: (_key, value) => intents.push(JSON.parse(value)),
          getItem: () => JSON.stringify(intents.at(-1)),
          removeItem: () => {},
        },
      },
    );
    const installed = await api.installMarketplaceRunner(
      { author: 'qa', name: 'runner', latest_version: '1.0' },
      { scope: 'wizard', autoConfirmPermissions },
    );
    assert.equal(installed.runner, runner);
    assert.deepEqual(requests, [
      ['qa', 'runner', '1.0', autoConfirmPermissions, undefined],
    ]);
    assert.equal(intents[0].autoConfirmPermissions, autoConfirmPermissions);
  }
});

for (const change of [
  'workspace',
  'replaced-success',
  'replaced-error',
  'missing-id',
])
  test('install acknowledgement: ' + change, async () => {
    const storage = new Map();
    let workspace = 'alpha',
      acknowledge,
      rejectInstall;
    const accepted = new Promise((resolve, reject) => {
      rejectInstall = reject;
      acknowledge = resolve;
    });
    const httpClient = {
      installBundledPlugin: async (author, name, confirm, config) => {
        assert.equal(config.workspaceUuid, 'alpha');
        return accepted;
      },
      getAsyncTask: async () => assert.fail('must not poll the new workspace'),
    };
    const api = load(
      'app/home/agents/runner-marketplace.ts',
      {
        '@/app/infra/http/HttpClient': { httpClient },
        '@/app/infra/http': {},
        '@/app/infra/http/workspaceContext': {
          getActiveWorkspaceUuid: () => workspace,
        },
        '@/app/infra/entities/plugin': pluginEntities,
      },
      {
        window: new EventTarget(),
        CustomEvent,
        sessionStorage: {
          setItem: (key, value) => storage.set(key, value),
          getItem: (key) => storage.get(key) ?? null,
          removeItem: (key) => storage.delete(key),
        },
      },
    );
    const scope = api.CREATE_RUNNER_SCOPE;
    const plugin = {
      author: 'qa',
      name: 'test',
      latest_version: '1.0',
      bundled: true,
    };
    const first = api.installMarketplaceRunner(plugin, { scope });
    assert.equal(api.readRunnerInstallIntent(scope).taskId, null);
    await assert.rejects(
      api.installMarketplaceRunner(plugin, { scope }),
      (error) => error.code === 'pending-install',
    );
    const original = api.readRunnerInstallIntent(scope);
    if (change === 'missing-id') {
      acknowledge({});
      await assert.rejects(first, (error) => error.code === 'pending-install');
      assert.deepEqual(api.readRunnerInstallIntent(scope), original);
      return;
    }
    if (change.startsWith('replaced')) {
      const newer = { ...original, submissionId: 'other-frame' };
      storage.set([...storage.keys()][0], JSON.stringify(newer));
      if (change === 'replaced-success') acknowledge({ task_id: 42 });
      else rejectInstall({ httpStatus: 403 });
      await assert.rejects(first);
      api.clearPendingRunnerInstall(scope, null, original.submissionId);
      assert.deepEqual(api.readRunnerInstallIntent(scope), newer);
      return;
    }
    workspace = 'beta';
    assert.equal(api.readRunnerInstallIntent(scope), null);
    acknowledge({ task_id: 42 });
    await assert.rejects(first, { name: 'AbortError' });
    assert.equal(api.readRunnerInstallIntent(scope), null);
    workspace = 'alpha';
    assert.equal(api.readPendingRunnerInstall(scope).taskId, 42);
  });
