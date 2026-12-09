import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  installLangBotApiMocks,
  pipelineMetadata,
} from './fixtures/langbot-api';

test('workflow quota does not consume pipeline quota or block unrelated resources', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/system/info', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          debug: false,
          version: 'workflow-quota-test',
          edition: 'community',
          space_enabled: true,
          enable_marketplace: true,
          limitation: {
            max_bots: 1,
            max_pipelines: 1,
            max_workflows: 1,
            max_extensions: 1,
            max_knowledge_bases: 1,
          },
          wizard_status: 'completed',
        },
      },
    }),
  );
  await page.route(
    (url) => url.pathname === '/api/v1/workflows',
    (route) =>
      route.fulfill({
        json: {
          code: 0,
          data: {
            workflows: [{ uuid: 'quota-workflow', name: 'Existing workflow' }],
          },
        },
      }),
  );
  // Each list page has the create control for its kind at the end of its
  // search row; an allowed one is a link.
  for (const [path, title, name] of [
    ['/home/bots', 'Bots', 'New Bots'],
    ['/home/agents', 'Processors', 'New Processors'],
    ['/home/knowledge', 'Knowledge', 'New Knowledge'],
  ]) {
    await page.goto(path);
    await expect(
      page
        .getByRole('toolbar', { name: title, exact: true })
        .getByRole('link', { name, exact: true }),
    ).toBeVisible();
  }
  await page.goto('/home/agents?id=new');
  await page.locator('[data-processor-kind="workflow"]').click();
  await expect(
    page.getByRole('button', { name: 'Submit', exact: true }),
  ).toBeDisabled();
  await page.locator('[data-processor-kind="pipeline"]').click();
  await page.locator('#agent-create-form').getByRole('combobox').click();
  await page.getByRole('option', { name: /Local Agent/ }).click();
  await expect(
    page.getByRole('button', { name: 'Submit', exact: true }),
  ).toBeEnabled();
});

for (const failed of ['agents', 'workflows'] as const) {
  test(`processor inventory recovers ${failed} independently`, async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    const calls = { agents: 0, workflows: 0 };
    let broken = true;
    for (const source of ['agents', 'workflows'] as const) {
      await page.route('**/api/v1/' + source, (route) => {
        calls[source]++;
        if (broken && source === failed)
          return route.fulfill({ status: 503, json: { code: 503 } });
        return route.fulfill({
          json: {
            code: 0,
            data: {
              [source]: [
                {
                  uuid: source + '-record',
                  name: source + ' record',
                  kind: source === 'agents' ? 'pipeline' : 'workflow',
                },
              ],
            },
          },
        });
      });
    }
    await page.route('**/api/v1/mcp/servers', (route) =>
      route.fulfill({ status: 503, json: { code: 503 } }),
    );
    const other = failed === 'agents' ? 'workflows' : 'agents';
    await page.goto('/home/agents');
    const notice = page
      .getByRole('alert')
      .filter({ has: page.getByRole('button', { name: 'Retry' }) });
    await expect(notice).toContainText('Could not load');
    await expect(
      page.getByRole('link', { name: new RegExp(other + ' record') }),
    ).toBeVisible();
    const create = page.getByRole('link', {
      name: 'New Processors',
      exact: true,
    });
    await expect(create).toBeVisible();
    await page
      .getByRole('toolbar', { name: 'Processors' })
      .getByRole('searchbox')
      .fill('no match');
    await expect(notice).toBeVisible();
    await page
      .getByRole('button', { name: 'Clear search and filters', exact: true })
      .click();
    await expect(
      page.getByRole('link', { name: new RegExp(other + ' record') }),
    ).toBeVisible();
    const previous = calls[other];
    broken = false;
    await notice.getByRole('button', { name: 'Retry' }).click();
    await expect(
      page.getByRole('link', { name: new RegExp(failed + ' record') }),
    ).toBeVisible();
    await expect(notice).toHaveCount(0);
    expect(calls[other]).toBe(previous);
    await page
      .getByRole('link', { name: 'New Processors', exact: true })
      .click();
    const form = page.locator('#agent-create-form');
    await expect(form).toBeVisible();
    broken = true;
    await page.reload();
    const workflow = page.locator('[data-processor-kind="workflow"]');
    const pipeline = page.locator('[data-processor-kind="pipeline"]');
    await (failed === 'agents' ? workflow : pipeline).click();
    if (failed === 'workflows') {
      await form.getByRole('combobox').click();
      await page.getByRole('option', { name: /Local Agent/ }).click();
    }
    const submit = page.getByRole('button', { name: 'Submit', exact: true });
    await expect(submit).toBeEnabled();
    await (failed === 'agents' ? pipeline : workflow).click();
    await form.locator('input[name="name"]').fill('Recovery draft');
    await expect(notice).toContainText('Unable to verify');
    await expect(submit).toBeDisabled();
    const before = calls[other];
    broken = false;
    await notice.getByRole('button', { name: 'Retry' }).click();
    await expect(notice).toHaveCount(0);
    await expect(form.locator('input[name="name"]')).toHaveValue(
      'Recovery draft',
    );
    expect(calls[other]).toBe(before);
  });
}

test('workflow creation stays reachable when the processor quota is full', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/system/info', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          edition: 'community',
          version: 'workflow-quota',
          wizard_status: 'completed',
          limitation: { max_pipelines: 0, max_workflows: 1 },
        },
      },
    }),
  );
  await page.goto('/home/agents');
  await page
    .getByRole('toolbar', { name: 'Processors' })
    .getByRole('link', { name: 'New Processors' })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Processors limit (0)' }),
  ).toBeVisible();
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeDisabled();
  await page.locator('[data-processor-kind="workflow"]').click();
  await expect(submit).toBeEnabled();
});

interface Graph {
  nodes: { id: string; config: Record<string, unknown> }[];
  edges: { from: string; to: string }[];
}

const step = (id: string, type: string, config: object, x = 0, y = 0) => ({
  id,
  type,
  name: '',
  config,
  position: { x, y },
});

async function mockWorkflow(page: Page, graph: object) {
  const calls: { saved?: { graph: Graph }; tested?: Record<string, unknown> } =
    {};
  const workflow = {
    uuid: 'workflow-1',
    name: 'Community helper',
    description: '',
    is_enabled: true,
    timezone: 'UTC',
    graph,
  };
  await page.route('**/api/v1/workflows**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    let data: unknown = { workflows: [workflow] };
    if (path.endsWith('/test')) {
      calls.tested = route.request().postDataJSON();
      data = {
        execution_uuid: 'run-1',
        status: 'completed',
        replies: ['Welcome!'],
        steps: [
          {
            seq: 1,
            node_id: 'join',
            node_type: 'start',
            node_name: 'join',
            status: 'completed',
            outputs: { event: { member: { nickname: 'Ann' } } },
          },
          {
            seq: 2,
            node_id: 'welcome',
            node_type: 'reply',
            node_name: 'welcome',
            status: 'completed',
          },
        ],
      };
    } else if (path.endsWith('/executions'))
      data = { executions: [], total: 0 };
    else if (path.endsWith('/_/node-types'))
      data = {
        node_types: ['llm', 'reply', 'random'].map((type) => ({ type })),
        platform_tools: [],
      };
    else if (path.endsWith('/workflow-1')) {
      if (method === 'PUT') {
        calls.saved = route.request().postDataJSON();
        Object.assign(workflow, calls.saved);
      }
      data = { workflow, issues: [] };
    } else if (method === 'POST')
      data = {
        workflow: { ...workflow, ...route.request().postDataJSON() },
        issues: [],
      };
    await route.fulfill({ json: { code: 0, data } });
  });
  return calls;
}

const twoFlows = () => ({
  nodes: [
    step('msg', 'start', { type: 'message' }),
    step(
      'join',
      'start',
      { type: 'event', events: ['group.member_joined'] },
      400,
    ),
    step('answer', 'reply', { text: 'Hi {{ msg.sender_name }}' }, 0, 300),
    step('welcome', 'reply', { text: 'Welcome' }, 400, 340),
  ],
  edges: [
    { from: 'msg', to: 'answer' },
    { from: 'join', to: 'welcome' },
  ],
});

for (const width of [390, 1440]) {
  test(`dashboard opens the selected workflow run while its history is loading at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await installLangBotApiMocks(page, { authenticated: true });
    await mockWorkflow(page, twoFlows());
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const run = {
      uuid: 'older-run',
      status: 'failed',
      trigger: 'message',
      input_text: 'Inspect the original delivery',
      error: 'Receipt lookup timed out',
      steps: [],
    };
    let fail = true;
    await page.route('**/workflow-1/executions?*', async (route) => {
      await held;
      await route.fulfill({
        json: {
          code: 0,
          data: {
            executions: [
              { ...run, uuid: 'latest', input_text: 'Newer delivery' },
            ],
            total: 25,
          },
        },
      });
    });
    await page.route('**/workflow-1/executions/older-run', (r) =>
      fail
        ? r.fulfill({ status: 503, json: { code: 503 } })
        : r.fulfill({ json: { code: 0, data: { execution: run } } }),
    );
    await page.route('**/executions?*', (r) =>
      new URL(r.request().url()).searchParams.get('summary') === 'false'
        ? r.fulfill({
            json: {
              code: 0,
              data: {
                items: [
                  {
                    id: run.uuid,
                    source: 'workflow',
                    target_id: 'workflow-1',
                    target_name: 'Community helper',
                    status: 'failed',
                    status_group: 'failed',
                  },
                ],
                total: 1,
                has_more: false,
              },
            },
          })
        : r.fallback(),
    );
    await page.goto('/home/monitoring');
    await page
      .getByRole('region', { name: 'Run failures' })
      .getByRole('button', { name: /Community helper/ })
      .click();
    const detail = page.getByTestId('workflow-execution-detail');
    try {
      await expect(page).toHaveURL(/tab=logs&run=older-run/);
      const retry = page
        .getByRole('alert')
        .getByRole('button', { name: 'Retry' });
      await expect(retry).toBeVisible();
      fail = false;
      await retry.click();
      await expect(detail).toContainText(run.error);
      await expect(detail).toBeVisible();
    } finally {
      release();
    }
    if (width === 390) {
      await page.getByRole('button', { name: 'Runs', exact: true }).click();
      await expect(page.getByRole('heading', { name: /25/ })).toBeFocused();
    }
    await expect(page.getByTestId('workflow-execution-row')).toContainText(
      'Newer delivery',
    );
  });
}

test('a slower workflow detail cannot replace a later selection or a refreshed run', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkflow(page, twoFlows());
  const rows = ['a', 'b'].map((uuid) => ({
    uuid,
    status: 'failed',
    trigger: 'message',
    input_text: 'Delivery ' + uuid,
    steps: [],
  }));
  await page.route('**/workflow-1/executions?*', (r) =>
    r.fulfill({ json: { code: 0, data: { executions: rows, total: 2 } } }),
  );
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  let version = 1;
  await page.route('**/workflow-1/executions/*', async (route) => {
    const a = route.request().url().endsWith('/a');
    if (a) await held;
    await route.fulfill({
      json: {
        code: 0,
        data: {
          execution: {
            ...rows[a ? 0 : 1],
            error: a ? 'Delayed A' : 'Error B v' + version,
          },
        },
      },
    });
  });
  const waiting = page.waitForRequest((r) => r.url().endsWith('/executions/a'));
  await page.goto('/home/workflows?id=workflow-1&tab=logs');
  await waiting;
  const last = page
    .getByTestId('workflow-execution-row')
    .filter({ hasText: 'Delivery b' });
  const detail = page.getByTestId('workflow-execution-detail');
  const finished = page.waitForResponse((r) =>
    r.url().endsWith('/executions/a'),
  );
  try {
    await last.focus();
    await last.press('Enter');
    await expect(last).toBeFocused();
    await expect(detail).toContainText('Error B v1');
  } finally {
    release();
  }
  await finished;
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  version = 2;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(detail).toContainText('Error B v2');
  await expect(last).toHaveAttribute('aria-pressed', 'true');
});

test('reopening a workflow run refreshes its details and history recovers a removed last page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkflow(page, twoFlows());
  let total = 21,
    version = 1;
  const run = {
    uuid: 'first',
    input_text: 'Latest delivery',
    trigger: 'message',
    status: 'running',
    steps: [],
  };
  await page.route('**/workflow-1/executions?*', (r) => {
    const offset = Number(
      new URL(r.request().url()).searchParams.get('offset'),
    );
    return r.fulfill({
      json: {
        code: 0,
        data: {
          executions:
            offset >= total
              ? []
              : [
                  {
                    ...run,
                    uuid: offset ? 'last' : 'first',
                    input_text: offset
                      ? 'Previous delivery'
                      : 'Latest delivery',
                  },
                ],
          total,
        },
      },
    });
  });
  await page.route('**/workflow-1/executions/*', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: { execution: { ...run, input_text: 'Delivery v' + version } },
      },
    }),
  );
  await page.goto('/home/workflows?id=workflow-1&tab=logs');
  const first = page
    .getByTestId('workflow-execution-row')
    .filter({ hasText: 'Latest delivery' });
  const back = page.getByRole('button', { name: 'Runs', exact: true });
  await first.focus();
  await first.press('Enter');
  await expect(back).toBeFocused();
  await expect(page.getByTestId('workflow-execution-detail')).toContainText(
    'Delivery v1',
  );
  await back.press('Enter');
  await expect(first).toBeFocused();
  version = 2;
  await first.click();
  await expect(page.getByTestId('workflow-execution-detail')).toContainText(
    'Delivery v2',
  );
  await back.click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByTestId('workflow-execution-row')).toContainText(
    'Previous delivery',
  );
  total = 20;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(first).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Next', exact: true }),
  ).toHaveCount(0);
});

async function openEditor(page: Page) {
  await page.goto('/home/workflows?id=workflow-1');
  // The editor chunk is compiled on first use by the dev server.
  await expect(page.getByTestId('step-welcome')).toBeVisible({
    timeout: 20_000,
  });
  // Wait for the initial fit so handles stop moving.
  await page.waitForTimeout(800);
}

async function dragTo(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 20, a.y + 20, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

for (const action of ['retry', 'dismiss'] as const) {
  test(`recovers late Runner registration with ${action} without reinstalling`, async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    const scope = 'processor-create-agent',
      key = 'langbot-runner-install:workspace-playwright:' + scope;
    await page.goto('/home');
    await page.evaluate(
      ({ scope, key }) =>
        sessionStorage.setItem(
          key,
          JSON.stringify({
            taskId: 79,
            scope,
            pluginId: 'qa/late',
            pluginAuthor: 'qa',
            pluginName: 'late',
            pluginLabel: 'Late plugin',
            startedAt: Date.now(),
          }),
        ),
      { scope, key },
    );
    let reads = 0,
      registrations = 0,
      posts = 0,
      available = false;
    await page.route('**/api/v1/system/tasks/79', (route) => {
      reads++;
      return route.fulfill({
        json: {
          code: 0,
          data: {
            id: 79,
            runtime: { done: true, exception: null },
            task_context: {},
          },
        },
      });
    });
    await page.route('**/api/v1/pipelines/_/metadata', (route) => {
      registrations++;
      const meta = pipelineMetadata();
      const id = meta.configs[0].stages[0].config[0];
      if (available && 'options' in id)
        id.options.push({
          name: 'plugin:qa/late/default',
          label: { en_US: 'Late Runner', zh_Hans: 'Late Runner' },
        });
      return route.fulfill({ json: { code: 0, data: meta } });
    });
    await page.route('**/api/v1/plugins/install/**', (route) => {
      posts++;
      return route.abort();
    });
    await page.clock.install();
    await page.goto('/home/agents?id=new');
    await expect.poll(() => registrations).toBeGreaterThan(0);
    await page.clock.fastForward(62000);
    const form = page.locator('#agent-create-form'),
      stop = form.getByRole('button', { name: 'Stop checking' }),
      retry = form.getByRole('button', { name: 'Retry' });
    await expect(stop).toBeVisible();
    await page.reload();
    await expect(stop).toBeVisible();
    const name = form.locator('input[name="name"]'),
      selector = form.getByRole('combobox');
    await name.fill('Keep my draft');
    await selector.click();
    await page.getByRole('option', { name: /Local Agent/ }).click();
    const taskReads = reads;
    await retry.click();
    await expect(form.getByRole('status')).toContainText('still unavailable');
    if (action === 'retry') {
      available = true;
      await retry.click();
      await expect(stop).toHaveCount(0);
      await expect(selector).toBeFocused();
      await expect(selector).toContainText('Local Agent');
      await selector.click();
      await page.getByRole('option', { name: /Late Runner/ }).click();
      await expect(selector).toContainText('Late Runner');
    } else {
      const before = registrations;
      await stop.click();
      await expect(stop).toHaveCount(0);
      await expect(selector).toBeFocused();
      expect(registrations).toBe(before);
      await expect(selector).toContainText('Local Agent');
    }
    await expect(name).toHaveValue('Keep my draft');
    expect(
      await page.evaluate((k) => sessionStorage.getItem(k), key),
    ).toBeNull();
    expect(reads).toBe(taskReads);
    expect(posts).toBe(0);
  });
}

test('retries processor options without losing the draft or blocking workflow creation', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  let retrying = false;
  let retryRequests = 0;
  await page.route('**/api/v1/agents/_/metadata', async (route) => {
    if (!retrying) return route.fulfill({ status: 503, json: { code: 503 } });
    retryRequests++;
    await waiting;
    return route.fallback();
  });
  await page.goto('/home/agents?id=new');
  const form = page.locator('#agent-create-form');
  const name = form.locator('input[name="name"]');
  await name.fill('Keep this draft');
  const alert = form.getByRole('alert');
  await expect(alert).toContainText(
    'Could not load processor configuration options',
  );
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeDisabled();
  retrying = true;
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(alert).toHaveAttribute('aria-busy', 'true');
  await page.locator('[data-processor-kind="workflow"]').click();
  await expect(alert).toBeHidden();
  await expect(submit).toBeEnabled();
  await page.locator('[data-processor-kind="pipeline"]').click();
  await expect(submit).toBeDisabled();
  release();
  await expect(alert).toHaveCount(0);
  await form.getByRole('combobox').click();
  await page.getByRole('option', { name: /Local Agent/ }).click();
  await expect(name).toHaveValue('Keep this draft');
  await expect(submit).toBeEnabled();
  expect(retryRequests).toBe(1);
});

test('creating a workflow only asks for its name and opens the canvas', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkflow(page, {
    nodes: [step('start', 'start', { type: 'message' })],
    edges: [],
  });
  let release!: () => void;
  const pendingMetadata = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/agents/_/metadata', async (route) => {
    await pendingMetadata;
    await route.fallback();
  });
  await page.goto('/home/agents?id=new');
  await page.locator('[data-processor-kind="workflow"]').click();
  await page.locator('input[name="name"]').fill('Created workflow');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page).toHaveURL(/\/home\/workflows\?id=workflow-1/);
  release();
  await expect(page.getByTestId('workflow-template-chooser')).toBeVisible();
  await page.getByTestId('workflow-preset-intent').click();
  await expect(page.getByTestId('step-classify_1')).toBeVisible();
  await expect(page.locator('.react-flow__edge-sequence')).toHaveCount(4);
});

test('variables are lines that can be dragged, removed and undone', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const calls = await mockWorkflow(page, twoFlows());
  await openEditor(page);
  const lines = page.locator('.react-flow__edge-data');
  await expect(page.locator('.react-flow__edge-sequence')).toHaveCount(2);
  await expect(lines).toHaveCount(1);
  // Inputs sit on the left only; a reply has nothing on its right.
  await expect(
    page.getByTestId('step-answer').locator('.react-flow__handle-left'),
  ).toHaveCount(1);
  await expect(
    page.getByTestId('step-answer').locator('.react-flow__handle-right'),
  ).toHaveCount(0);
  const member = page
    .getByTestId('step-join')
    .locator('[data-handleid="out:event.group.name"]');
  const drop = (id: string) =>
    page.getByTestId(`step-${id}`).locator('[data-handleid="in:text"]');
  await dragTo(page, member, drop('welcome'));
  await expect(lines).toHaveCount(2);
  await page
    .getByTestId('variable-sources')
    .getByRole('button', { name: 'Remove this variable' })
    .click();
  await expect(lines).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(lines).toHaveCount(2);
  // A step of another flow cannot be used.
  await page.waitForTimeout(400);
  await dragTo(page, member, drop('answer'));
  await expect(lines).toHaveCount(2);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(
      () =>
        calls.saved?.graph.nodes.find((node) => node.id === 'welcome')?.config
          .text,
    )
    .toBe('Welcome {{ join.event.group.name }}');
});

test('each chosen event becomes a start, and flows can share a step', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const calls = await mockWorkflow(page, twoFlows());
  await openEditor(page);
  const chips = page.locator('[data-testid^="start-chip-"]');
  await expect(chips).toHaveCount(2);
  await page.getByTestId('add-start').click();
  await page
    .getByRole('menuitem')
    .filter({ hasText: 'Platform event' })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').nth(1).click();
  await dialog.getByRole('checkbox').nth(2).click();
  await dialog.getByRole('button', { name: 'Add 2 start(s)' }).click();
  await expect(chips).toHaveCount(4);
  await page.getByRole('button', { name: 'Step details' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Tidy up' }).click();
  await page.waitForTimeout(900);
  await dragTo(
    page,
    page.getByTestId('step-start').locator('.react-flow__handle-bottom'),
    page.getByTestId('step-welcome').locator('.react-flow__handle-top'),
  );
  await expect(page.locator('.react-flow__edge-sequence')).toHaveCount(3);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => calls.saved?.graph.edges)
    .toContainEqual({ from: 'start', to: 'welcome' });
});

test('a test run starts from the chosen start', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const calls = await mockWorkflow(page, twoFlows());
  await openEditor(page);
  await page.getByRole('button', { name: 'Test run', exact: true }).click();
  await page.getByLabel('Start from').click();
  await page.getByRole('option').nth(1).click();
  await page.getByRole('button', { name: 'Simulate event' }).click();
  await expect(page.getByTestId('test-reply')).toHaveText('Welcome!');
  expect(calls.tested).toMatchObject({
    start: 'join',
    event: { type: 'group.member_joined' },
  });
});

test('each pane has one toggle and the canvas scales with the space left', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkflow(page, twoFlows());
  await openEditor(page);
  // Where every card is, as a share of the canvas width.
  const shares = async () => {
    await page.waitForTimeout(500);
    const canvas = (await page.getByTestId('workflow-canvas').boundingBox())!;
    const cards = await Promise.all(
      ['msg', 'join', 'answer', 'welcome'].map(async (id) => {
        const box = (await page.getByTestId(`step-${id}`).boundingBox())!;
        return [
          (box.x - canvas.x) / canvas.width,
          (box.x + box.width - canvas.x) / canvas.width,
        ];
      }),
    );
    return { width: canvas.width, cards: cards.flat() };
  };
  const same = (
    a: Awaited<ReturnType<typeof shares>>,
    b: Awaited<ReturnType<typeof shares>>,
  ) => a.cards.forEach((value, i) => expect(value).toBeCloseTo(b.cards[i], 2));
  const details = page.getByRole('button', { name: 'Step details' });
  const testRun = page.getByRole('button', { name: 'Test run', exact: true });
  const closed = await shares();

  await testRun.click();
  await expect(testRun).toHaveAttribute('aria-pressed', 'true');
  const open = await shares();
  expect(open.width).toBeLessThan(closed.width - 200);
  same(open, closed);

  await testRun.click();
  await expect(testRun).toHaveAttribute('aria-pressed', 'false');
  const again = await shares();
  expect(again.width).toBeCloseTo(closed.width, 0);
  same(again, closed);

  // Choosing a step opens its details; only the button closes them.
  await page.getByTestId('step-answer').click({ position: { x: 60, y: 12 } });
  await expect(details).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('step-panel')).toBeVisible();
  await expect(
    page.getByTestId('step-panel').getByRole('button', { name: 'Close' }),
  ).toHaveCount(0);
  await details.click();
  await expect(details).toHaveAttribute('aria-pressed', 'false');
  same(await shares(), closed);
});

test('each variable has its own colour and can be traced', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const graph = twoFlows();
  graph.nodes[2].config = { text: 'Hi {{ msg.sender_name }}: {{ msg.text }}' };
  await mockWorkflow(page, graph);
  await openEditor(page);
  const lines = page.locator('.react-flow__edge-data');
  await expect(lines).toHaveCount(2);
  const paths = lines.locator('path.react-flow__edge-path');
  const strokes = await paths.evaluateAll((all) =>
    all.map((path) => getComputedStyle(path).stroke),
  );
  expect(new Set(strokes).size).toBe(2);
  // Pointing at an output leaves only its line.
  await page.getByTestId('out-msg-text').hover();
  await expect
    .poll(() =>
      paths.evaluateAll((all) =>
        all.map((path) => getComputedStyle(path).opacity).sort(),
      ),
    )
    .toEqual(['0.1', '1']);
  // Pointing at a line names it.
  const spot = await paths.first().evaluate((node) => {
    const path = node as SVGPathElement;
    const at = path.getPointAtLength(path.getTotalLength() * 0.2);
    const screen = at.matrixTransform(path.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
  await page.mouse.move(spot.x, spot.y);
  await expect(page.getByTestId('line-label')).toContainText('Sender name');
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(5, 5);
  await page.getByRole('button', { name: 'Remove this variable' }).click();
  await expect(lines).toHaveCount(1);
});

test('a yes/no variable is compared as yes or no', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const calls = await mockWorkflow(page, {
    nodes: [
      step('msg', 'start', { type: 'message' }),
      step(
        'cond',
        'condition',
        {
          cases: [
            {
              id: 'a',
              label: '',
              match: 'all',
              rules: [{ left: '{{ msg.text }}', op: 'contains', right: 'x' }],
            },
          ],
        },
        0,
        420,
      ),
      step('welcome', 'reply', { text: 'Hi' }, 0, 700),
    ],
    edges: [
      { from: 'msg', to: 'cond' },
      { from: 'cond', to: 'welcome', branch: 'a' },
    ],
  });
  await openEditor(page);
  const start = page.getByTestId('step-msg');
  await start.getByRole('button', { name: /more/i }).locator('svg').click();
  const port = page.getByTestId('out-msg-is_group');
  await expect(port.getByRole('img', { name: 'Yes/No' })).toBeVisible();
  await dragTo(
    page,
    port.locator('.react-flow__handle'),
    page
      .getByTestId('step-cond')
      .locator('[data-handleid="in:cases.0.rules.0.left"]'),
  );
  const rule = page.getByTestId('condition-rule');
  await expect(rule).toContainText('Yes/No');
  await expect(rule.getByRole('combobox')).toHaveText('is yes');
  await expect(rule.getByTestId('template-field')).toHaveCount(1);
  await rule.getByRole('combobox').click();
  await expect(page.getByRole('option')).toHaveText(['is yes', 'is no']);
  await page.getByRole('option', { name: 'is no' }).click();
  // One click empties a field, and undoing it keeps the choice just made.
  await rule.getByRole('button', { name: 'Clear' }).click();
  await expect(rule.getByTestId('template-field').first()).toHaveText('');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(
      () =>
        (
          calls.saved?.graph.nodes.find((node) => node.id === 'cond')?.config
            .cases as { rules: object[] }[]
        )?.[0].rules[0],
    )
    .toEqual({ left: '{{ msg.is_group }}', op: 'is_false', right: '' });
});

test('the selected step has quick actions beside it', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkflow(page, twoFlows());
  await openEditor(page);
  const actions = page.getByTestId('step-actions');
  await expect(actions).toHaveCount(0);
  await page.getByTestId('step-answer').click({ position: { x: 100, y: 20 } });
  await page.waitForTimeout(700);
  const card = (await page.getByTestId('step-answer').boundingBox())!;
  const bar = (await actions.boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(card.x + card.width);
  await actions.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByTestId('step-reply_1')).toBeVisible();
  await expect(page.locator('.react-flow__edge-sequence')).toHaveCount(2);
  await actions.getByRole('button', { name: 'Delete step' }).click();
  await expect(page.getByTestId('step-reply_1')).toHaveCount(0);
  await page.getByTestId('step-answer').click({ position: { x: 100, y: 20 } });
  await actions.getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.locator('.react-flow__edge-sequence')).toHaveCount(1);
  await actions.getByRole('button', { name: 'Test this flow' }).click();
  await expect(page.getByTestId('test-run')).toBeVisible();
});

test('long text stays readable and the details pane can be widened', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const graph = twoFlows();
  graph.nodes[2] = step(
    'answer',
    'http',
    {
      method: 'GET',
      url: `https://example.com/${'a-long-path/'.repeat(8)}?q={{ msg.text }}`,
    },
    0,
    300,
  );
  await mockWorkflow(page, graph);
  await openEditor(page);
  await page.getByTestId('step-answer').click({ position: { x: 100, y: 20 } });
  const field = page.getByTestId('step-panel').getByTestId('template-field');
  await expect(field).toBeVisible();
  const box = await field.evaluate((element) => ({
    hidden: element.scrollWidth - element.clientWidth,
    lines: element.clientHeight / 24,
  }));
  expect(box.hidden).toBeLessThanOrEqual(0);
  expect(box.lines).toBeGreaterThan(2);
  await page.waitForTimeout(600);
  const panel = page.getByTestId('step-panel');
  const before = (await panel.boundingBox())!;
  await page.mouse.move(before.x + 1, before.y + 300);
  await page.mouse.down();
  await page.mouse.move(before.x - 99, before.y + 300, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await panel.boundingBox())!.width)
    .toBeGreaterThan(before.width + 80);
});

test('the canvas gets all the room below one bar', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkflow(page, twoFlows());
  await openEditor(page);
  const surface = (await page
    .locator('[data-slot="app-surface"]')
    .boundingBox())!;
  const canvas = (await page.getByTestId('workflow-canvas').boundingBox())!;
  // Below the 53px page header.
  expect(canvas.y - surface.y).toBeLessThanOrEqual(53);
  expect(surface.y + surface.height - canvas.y - canvas.height).toBeLessThan(4);
  expect(surface.x + surface.width - canvas.x - canvas.width).toBeLessThan(4);
  // The name, the views and saving share the bar.
  const header = page.locator('header').first();
  await expect(header).toContainText('Community helper');
  await expect(header.getByRole('tab')).toHaveCount(2);
  await expect(header.getByRole('button', { name: 'Save' })).toBeVisible();
  await header.getByRole('button', { name: 'Workflow settings' }).click();
  await expect(page.getByTestId('workflow-settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await header.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  // The record view keeps its tabs and gets padding instead of the canvas.
  await header.getByRole('tab').nth(1).click();
  await expect(page.getByTestId('workflow-canvas')).toBeHidden();
  await expect(header.getByRole('tab')).toHaveCount(2);
});

test.describe('on a phone', () => {
  test.use({
    viewport: { width: 390, height: 780 },
    hasTouch: true,
    isMobile: true,
  });

  test('panes open below the canvas and ports connect by tapping', async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    await mockWorkflow(page, twoFlows());
    await openEditor(page);
    const canvas = page.getByTestId('workflow-canvas');
    const details = page.getByRole('button', { name: 'Step details' });
    const testRun = page.getByRole('button', { name: 'Test run', exact: true });
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
    const full = (await canvas.boundingBox())!;
    expect(full.height).toBeGreaterThan(640);
    expect(full.width).toBe(390);
    for (const name of ['Save', 'Workflow actions', 'More'])
      for (const control of await page
        .locator('header')
        .first()
        .getByRole('button', { name, exact: true })
        .all()) {
        const box = (await control.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(390);
      }

    // Tapping a port connects instead of opening the step.
    const lines = page.locator('.react-flow__edge-data');
    await expect(lines).toHaveCount(1);
    await page
      .getByTestId('step-msg')
      .locator('[data-handleid="out:sender_id"]')
      .tap();
    await expect(details).toHaveAttribute('aria-pressed', 'false');
    await page
      .getByTestId('step-answer')
      .locator('[data-handleid="in:text"]')
      .tap();
    await expect(lines).toHaveCount(2);

    await expect(details).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(700);
    const above = (await canvas.boundingBox())!;
    const panel = (await page.getByTestId('step-panel').boundingBox())!;
    expect(above.width).toBeCloseTo(full.width, 0);
    expect(panel.y).toBeGreaterThanOrEqual(above.y + above.height - 1);
    const card = (await page.getByTestId('step-answer').boundingBox())!;
    expect(card.y).toBeGreaterThanOrEqual(above.y);
    expect(card.y).toBeLessThan(above.y + above.height);

    // One pane at a time.
    await testRun.tap();
    await expect(testRun).toHaveAttribute('aria-pressed', 'true');
    await expect(details).toHaveAttribute('aria-pressed', 'false');
    await testRun.tap();
    await page.waitForTimeout(400);
    expect((await canvas.boundingBox())!.height).toBeCloseTo(full.height, 0);
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
});
