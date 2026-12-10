import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
  type Route,
} from '@playwright/test';
import type { ScheduledTask } from '@/app/infra/entities/schedule';
import {
  installLangBotApiMocks,
  makeWorkspaceEntry,
} from './fixtures/langbot-api';

const api = '/api/v1/schedules';
const path = '/home/schedules';
const warning = 'DST transition skips a local occurrence.';
const pluginAction = {
  type: 'plugin_handler',
  installation_uuid: 'cleaner-installation',
  handler_key: 'cleanup',
  payload: { keep_days: 7 },
};
const schedules: ScheduledTask[] = [
  {
    uuid: 'summary',
    name: 'Morning summary',
    enabled: true,
    owner_type: 'user',
    status: 'active',
    schedule_type: 'cron',
    cron_expression: '0 9 * * 1-5',
    timezone: 'UTC',
    action_type: 'agent',
    action_spec: {
      type: 'agent',
      agent_uuid: 'writer',
      prompt_template: 'Summarize',
      conversation_mode: 'isolated',
    },
    recent_runs_json: [
      'completed',
      'failed',
      'running',
      'interrupted',
      'completed',
    ].map((status) => ({ status })),
  },
  {
    uuid: 'cleanup',
    name: 'Hourly cleanup',
    enabled: false,
    owner_type: 'plugin',
    owner_ref: 'cleaner-installation',
    status: 'paused',
    schedule_type: 'interval',
    interval_seconds: 3600,
    timezone: 'UTC',
    action_type: 'plugin_handler',
    action_spec: pluginAction,
    recent_runs_json: [{ status: 'completed' }],
  },
  {
    uuid: 'export',
    name: 'Annual export',
    enabled: true,
    owner_type: 'workflow',
    owner_ref: 'report',
    status: 'active',
    circuit_state: 'open',
    schedule_type: 'once',
    run_at: '2030-04-01T12:00:00Z',
    timezone: 'Asia/Tokyo',
    next_run_at: '2030-04-01T12:00:00Z',
    action_type: 'workflow',
    action_spec: {
      type: 'workflow',
      workflow_uuid: 'report',
      start_step_id: 'start',
    },
    recent_runs_json: [],
  },
];
const previewDates = {
  daily: [
    '2030-03-09T07:30:00Z',
    '2030-03-11T06:30:00Z',
    '2030-03-12T06:30:00Z',
  ],
  interval: [
    '2030-03-09T07:00:00Z',
    '2030-03-09T07:15:00Z',
    '2030-03-09T07:30:00Z',
  ],
  once: ['2030-04-01T12:00:00Z'],
};

function reply(route: Route, data: unknown) {
  return route.fulfill({
    json: { code: 0, message: 'ok', data, timestamp: Date.now() },
  });
}

async function openSchedules(
  page: Page,
  readOnly = false,
  initialTasks = schedules,
) {
  const workspace = makeWorkspaceEntry(
    'workspace-playwright',
    'Playwright Workspace',
    'local',
  );
  if (readOnly) {
    workspace.membership.role = 'viewer';
    workspace.permissions = ['workspace.view', 'resource.view'];
  }
  await installLangBotApiMocks(page, {
    authenticated: true,
    workspaces: [workspace],
  });
  await page.route('**/api/v1/agents', (route) =>
    reply(route, {
      agents: [{ uuid: 'writer', name: 'Summary writer', kind: 'agent' }],
    }),
  );

  let tasks = structuredClone(initialTasks);
  const requests: Request[] = [];
  await page.route(
    (url) => url.pathname === api || url.pathname.startsWith(api + '/'),
    (route) => {
      const request = route.request();
      requests.push(request);
      const { pathname, searchParams } = new URL(request.url());
      const [id, operation] = pathname.slice(api.length + 1).split('/');
      const method = request.method();
      if (!id && method === 'GET') {
        return reply(route, {
          schedules: tasks.filter(
            (task) =>
              task.status !== 'archived' ||
              searchParams.get('include_archived') === 'true',
          ),
        });
      }
      if (id === 'preview' && method === 'POST') {
        const draft = request.postDataJSON();
        const configured = {
          daily:
            draft.schedule_type === 'cron' &&
            draft.cron_expression === '30 2 * * *' &&
            draft.timezone === 'America/New_York',
          interval:
            draft.schedule_type === 'interval' &&
            draft.interval_seconds === 900,
          once:
            draft.schedule_type === 'once' &&
            draft.run_at === '2030-04-01T12:00:00.000Z',
        };
        const kind = (
          Object.keys(configured) as Array<keyof typeof configured>
        ).find((key) => configured[key]);
        return reply(route, {
          next_runs: kind ? previewDates[kind] : [],
          warning: kind === 'daily' ? warning : null,
        });
      }
      if (!id && method === 'POST') {
        const created = {
          ...request.postDataJSON(),
          uuid: 'created',
          owner_type: 'user',
          enabled: true,
          status: 'active',
        };
        tasks.push(created);
        return reply(route, created);
      }
      const task = tasks.find((item) => item.uuid === id);
      if (task) {
        if (!operation && method === 'GET') return reply(route, task);
        if (!operation && method === 'PUT') {
          Object.assign(task, request.postDataJSON());
          return reply(route, task);
        }
        if (!operation && method === 'DELETE') {
          tasks = tasks.filter((item) => item !== task);
          return reply(route, { deleted: true });
        }
        if (
          method === 'POST' &&
          ['pause', 'resume', 'archive'].includes(operation)
        ) {
          task.status =
            operation === 'pause'
              ? 'paused'
              : operation === 'resume'
                ? 'active'
                : 'archived';
          return reply(route, task);
        }
        if (method === 'POST' && operation === 'trigger') {
          return reply(route, {
            uuid: 'triggered',
            task_uuid: id,
            status: 'running',
          });
        }
        if (method === 'GET' && operation === 'runs') {
          return reply(route, {
            runs: [
              {
                uuid: 'run-summary',
                task_uuid: id,
                status: 'completed',
                trigger_source: 'schedule',
                targets: [
                  {
                    target_index: 0,
                    target_type: 'group',
                    target_id: 'engineering',
                    status: 'sent',
                  },
                  {
                    target_index: 1,
                    target_type: 'user',
                    target_id: 'oncall',
                    status: 'failed',
                  },
                ],
              },
            ],
          });
        }
      }
      throw new Error(
        'Unexpected schedule request: ' + method + ' ' + pathname,
      );
    },
  );
  await page.goto(path);
  await expect(row(page, 'Morning summary')).toBeVisible();
  return requests;
}

function row(page: Page, name: string) {
  return page.getByTestId('schedule-row').filter({ hasText: name });
}

async function menu(page: Page, item: Locator, action: string) {
  await item.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: action }).click();
}

async function choose(
  scope: Locator,
  page: Page,
  label: string,
  option: string,
) {
  await scope.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

function callsTo(requests: Request[], method: string, suffix: string) {
  return requests.filter(
    (request) =>
      request.method() === method &&
      new URL(request.url()).pathname === api + suffix,
  );
}

function runReads(requests: Request[]) {
  return requests.filter(
    (request) =>
      request.method() === 'GET' &&
      new URL(request.url()).pathname.endsWith('/runs'),
  );
}

// Preview times are shown in the schedule's own time zone.
const shown = (date: string, timeZone = 'UTC') =>
  new Date(date).toLocaleString('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

test.use({ timezoneId: 'UTC', locale: 'en-US' });

test('list reads cadences and five-dot histories without fetching runs per row', async ({
  page,
}) => {
  const requests = await openSchedules(page);
  for (const [name, cadence, dots] of [
    [
      'Morning summary',
      'Weekdays at 09:00',
      ['completed', 'failed', 'running', 'interrupted', 'completed'],
    ],
    [
      'Hourly cleanup',
      'Every hour',
      ['empty', 'empty', 'empty', 'empty', 'completed'],
    ],
    ['Annual export', 'Once at', ['empty', 'empty', 'empty', 'empty', 'empty']],
  ] as const) {
    const item = row(page, name);
    await expect(item.getByText(cadence, { exact: false })).toBeVisible();
    const strip = item.getByLabel('Recent runs').getByRole('listitem');
    await expect(strip).toHaveCount(5);
    expect(
      await strip.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('aria-label')),
      ),
    ).toEqual(dots);
  }
  await expect(
    row(page, 'Annual export').getByText('Cooling down'),
  ).toBeVisible();
  await expect(
    row(page, 'Annual export').getByText('Workflow', { exact: true }),
  ).toBeVisible();
  expect(runReads(requests)).toHaveLength(0);
});

test('an operator in UTC sees the saved task time zone in the list, overview and run history', async ({
  page,
}) => {
  await openSchedules(page);
  const taskRow = row(page, 'Annual export');
  const instant = '2030-04-01T12:00:00Z';
  const expected = shown(instant, 'Asia/Tokyo');
  await expect(taskRow).toContainText(expected);
  await expect(taskRow).toContainText('Asia/Tokyo');
  await expect(taskRow.getByTitle(expected)).toHaveCount(1);
  await page.route('**' + api + '/export/runs**', (route) =>
    reply(route, {
      runs: [
        { uuid: 'export-history', status: 'completed', started_at: instant },
      ],
    }),
  );
  await taskRow.getByRole('button', { name: /Annual export/ }).click();
  const sheet = page.getByRole('dialog', { name: /Annual export/ });
  await expect(
    sheet.getByText('Next run', { exact: true }).locator('..'),
  ).toContainText(expected);
  await sheet.getByRole('tab', { name: 'Runs' }).click();
  await expect(sheet.getByTestId('schedule-run')).toContainText(expected);
});

for (const failed of ['agent', 'channel'] as const) {
  test(`task details resolve the other name when the ${failed} directory fails`, async ({
    page,
  }) => {
    await openSchedules(page, false, [
      {
        ...schedules[0],
        action_type: 'conversation',
        action_spec: {
          type: 'conversation',
          bot_uuid: 'desk-42',
          processor: { mode: 'agent', agent_uuid: 'writer-18' },
          target: { target_type: 'group', target_id: 'receiving' },
        },
      },
    ]);
    for (const source of ['channel', 'agent'] as const) {
      await page.route(
        source === 'agent' ? '**/api/v1/agents' : '**/api/v1/platform/bots',
        (route) =>
          source === failed
            ? route.fulfill({ status: 503, json: { code: 503 } })
            : reply(
                route,
                source === 'agent'
                  ? { agents: [{ uuid: 'writer-18', name: 'Summary writer' }] }
                  : { bots: [{ uuid: 'desk-42', name: 'Receiving desk' }] },
              ),
      );
    }
    await row(page, 'Morning summary')
      .getByRole('button', { name: 'Morning summary', exact: true })
      .click();
    const sheet = page.getByRole('dialog', { name: /Morning summary/ });
    await expect(
      sheet.getByText(
        failed === 'agent' ? 'Receiving desk' : 'Summary writer',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      sheet.getByText(failed === 'agent' ? 'writer-18' : 'desk-42', {
        exact: true,
      }),
    ).toBeVisible();
  });
}

test('archiving the last live schedule points to the archive and a new task', async ({
  page,
}) => {
  await openSchedules(
    page,
    false,
    schedules.map((task) =>
      task.uuid === 'summary' ? task : { ...task, status: 'archived' },
    ),
  );
  await menu(page, row(page, 'Morning summary'), 'Archive');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Archive' })
    .click();
  const empty = page.getByRole('status').filter({
    hasText: 'All schedules are archived',
  });
  await expect(empty).toBeVisible();
  await expect(
    empty.getByRole('button', { name: 'New schedule', exact: true }),
  ).toBeVisible();
  await empty.getByRole('button', { name: 'Archived', exact: true }).click();
  const archivedTab = page.getByRole('tab', { name: /Archived/ });
  await expect(archivedTab).toHaveAttribute('data-state', 'active');
  await expect(archivedTab).toBeFocused();
  await expect(row(page, 'Morning summary')).toBeVisible();
});
test('views, source filter and search narrow the list', async ({ page }) => {
  await openSchedules(page);
  await page.getByRole('tab', { name: /Paused/ }).click();
  await expect(row(page, 'Hourly cleanup')).toBeVisible();
  await expect(row(page, 'Morning summary')).toHaveCount(0);
  await page.getByRole('tab', { name: /Needs attention/ }).click();
  await expect(row(page, 'Annual export')).toBeVisible();
  await expect(row(page, 'Hourly cleanup')).toHaveCount(0);
  await page.getByRole('tab', { name: /All/ }).click();
  await choose(page.locator('body'), page, 'Source', 'Plugin');
  await expect(row(page, 'Hourly cleanup')).toBeVisible();
  await expect(row(page, 'Morning summary')).toHaveCount(0);
  await choose(page.locator('body'), page, 'Source', 'Workflow');
  await page.getByPlaceholder('Search schedules').fill('  CleAn  ');
  await expect(
    page.getByText('No schedules match these filters.'),
  ).toBeVisible();
  await choose(page.locator('body'), page, 'Source', 'All sources');
  await expect(row(page, 'Hourly cleanup')).toBeVisible();
  await expect(row(page, 'Annual export')).toHaveCount(0);
  await expect(row(page, 'Morning summary')).toHaveCount(0);
});

for (const unavailable of ['agent', 'channel'] as const) {
  test(`recovers the ${unavailable} selector without resetting the task draft`, async ({
    page,
  }) => {
    await openSchedules(page);
    const reads = { agent: 0, channel: 0 };
    let recovered = false;
    for (const source of ['agent', 'channel'] as const) {
      await page.route(
        source === 'agent' ? '**/api/v1/agents' : '**/api/v1/platform/bots',
        (route) => {
          reads[source]++;
          if (source === unavailable && !recovered)
            return route.fulfill({ status: 503, json: { code: 503 } });
          return reply(
            route,
            source === 'agent'
              ? {
                  agents: [
                    { uuid: 'writer', kind: 'agent', name: 'Summary writer' },
                  ],
                }
              : {
                  bots: [
                    {
                      uuid: 'desk',
                      adapter: 'demo-chat',
                      name: 'Receiving desk',
                    },
                  ],
                },
          );
        },
      );
    }
    await page.getByRole('button', { name: 'New schedule' }).click();
    const dialog = page.getByRole('dialog', { name: 'New schedule' });
    await dialog.getByLabel('Name').fill('Shift handover');
    const background = dialog.getByRole('radio', {
      name: /Run in the background/,
    });
    const chat = dialog.getByRole('radio', { name: /Speak in a chat/ });
    const agentFailed = unavailable === 'agent';
    await (agentFailed ? chat : background).click();
    await choose(
      dialog,
      page,
      agentFailed ? 'Bot' : 'Agent',
      agentFailed ? 'Receiving desk' : 'Summary writer',
    );
    await (agentFailed ? background : chat).click();
    await expect(dialog.getByRole('alert')).toContainText(
      agentFailed ? 'Agent' : 'Bot',
    );
    const before = { ...reads };
    recovered = true;
    await dialog.getByRole('button', { name: 'Retry' }).click();
    await choose(
      dialog,
      page,
      agentFailed ? 'Agent' : 'Bot',
      agentFailed ? 'Summary writer' : 'Receiving desk',
    );
    await expect(dialog.getByLabel('Name')).toHaveValue('Shift handover');
    await (agentFailed ? chat : background).click();
    await expect(
      dialog.getByRole('combobox', {
        name: agentFailed ? 'Bot' : 'Agent',
        exact: true,
      }),
    ).toContainText(agentFailed ? 'Receiving desk' : 'Summary writer');
    expect(reads).toEqual({
      ...before,
      [unavailable]: before[unavailable] + 1,
    });
  });
}

test('a late preview cannot replace the current error or retried run times', async ({
  page,
}) => {
  await openSchedules(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let recovered = false;
  const path = api + '/preview';
  const first = '5 8 * * *';
  const second = '10 8 * * *';
  await page.route('**' + path, async (route) => {
    const cron = route.request().postDataJSON().cron_expression;
    if (cron === '0 8 * * *')
      return reply(route, { next_runs: previewDates.interval });
    if (cron === '15 8 * * *')
      return route.fulfill({ status: 400, json: { code: 400 } });
    if (cron === first) {
      await held;
      return reply(route, {
        next_runs: previewDates.daily,
        warning: 'Old preview',
      });
    }
    if (cron !== second) return route.fallback();
    if (!recovered) return route.fulfill({ status: 503, json: { code: 503 } });
    return reply(route, { next_runs: previewDates.once });
  });
  await page.getByRole('button', { name: 'New schedule' }).click();
  const dialog = page.getByRole('dialog', { name: 'New schedule' });
  const preview = dialog.getByTestId('schedule-preview');
  const time = dialog.getByLabel('At', { exact: true });
  await time.fill('08:00');
  await expect(preview.getByRole('listitem')).toHaveCount(3);
  const pending = page.waitForRequest(
    (r) => r.url().endsWith(path) && r.postDataJSON().cron_expression === first,
  );
  await time.fill('08:05');
  const oldRequest = await pending;
  try {
    await expect(preview.getByRole('listitem')).toHaveCount(0);
    await time.fill('08:10');
    await expect(preview.getByRole('alert')).toContainText('Next runs');
  } finally {
    release();
  }
  await (await oldRequest.response())?.finished();
  recovered = true;
  await preview.getByRole('button', { name: 'Retry' }).click();
  await expect(preview.getByRole('listitem')).toHaveText(
    previewDates.once.map((date) => shown(date, 'UTC')),
  );
  await expect(preview.getByText('Old preview')).toHaveCount(0);
  await expect(time).toHaveValue('08:10');
  await time.fill('08:15');
  await expect(preview.getByRole('status')).toContainText('not valid');
  await expect(preview.getByRole('button', { name: 'Retry' })).toHaveCount(0);
});

for (const kind of ['daily', 'interval', 'once'] as const) {
  test(`previews and creates a ${kind} Agent schedule`, async ({ page }) => {
    const requests = await openSchedules(page);
    let releaseDefault!: () => void;
    const held = new Promise<void>((resolve) => {
      releaseDefault = resolve;
    });
    const timezoneRoute = '**/api/v1/workspaces/current/timezone';
    await page.route(timezoneRoute, async (route) => {
      await held;
      await reply(route, { configured: true, timezone: 'Asia/Tokyo' });
    });
    await page.getByRole('button', { name: 'New schedule' }).click();
    const dialog = page.getByRole('dialog', { name: 'New schedule' });
    const name = 'Created ' + kind;
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByRole('radio', { name: /Run in the background/ }).click();
    await choose(dialog, page, 'Agent', 'Summary writer');
    await dialog.getByLabel('Task', { exact: true }).fill('Publish report');
    const timezone = kind === 'daily' ? 'America/New_York' : 'UTC';
    await dialog.getByRole('combobox', { name: 'Time zone' }).click();
    await page.getByPlaceholder('Search time zones').fill(timezone);
    await page.getByRole('option', { name: timezone, exact: true }).click();
    const loadedDefault = page.waitForResponse(timezoneRoute);
    releaseDefault();
    await (await loadedDefault).finished();
    const cadence =
      kind === 'daily'
        ? { schedule_type: 'cron', cron_expression: '30 2 * * *' }
        : kind === 'interval'
          ? { schedule_type: 'interval', interval_seconds: 900 }
          : { schedule_type: 'once', run_at: '2030-04-01T12:00:00.000Z' };
    if (kind === 'daily') {
      await dialog.getByLabel('At', { exact: true }).fill('02:30');
    } else if (kind === 'interval') {
      await dialog.getByRole('radio', { name: 'Repeat' }).click();
      await dialog.getByLabel('Every', { exact: true }).fill('15');
      await choose(dialog, page, 'Unit', 'minutes');
    } else {
      await dialog.getByRole('radio', { name: 'Once' }).click();
      await dialog.getByLabel('Run at').fill('2030-04-01T12:00');
    }

    await expect
      .poll(() => callsTo(requests, 'POST', '/preview').at(-1)?.postDataJSON())
      .toMatchObject({ timezone, count: 3, ...cadence });
    await expect(
      dialog.getByTestId('schedule-preview').getByRole('listitem'),
    ).toHaveText(previewDates[kind].map((date) => shown(date, timezone)));
    if (kind === 'daily') await expect(dialog.getByText(warning)).toBeVisible();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(row(page, name)).toBeVisible();
    const creates = callsTo(requests, 'POST', '');
    expect(creates).toHaveLength(1);
    const body = creates[0].postDataJSON();
    expect(body.owner_type).toBeUndefined();
    expect(body).toMatchObject({
      name,
      timezone,
      ...cadence,
      action_spec: {
        type: 'agent',
        agent_uuid: 'writer',
        prompt_template: 'Publish report',
        conversation_mode: 'isolated',
        response_delivery: { mode: 'none' },
      },
    });
    await page.getByRole('button', { name: 'New schedule' }).click();
    await expect(
      dialog.getByRole('combobox', { name: 'Time zone' }),
    ).toHaveText('Asia/Tokyo');
  });
}

test('keeps a pending schedule open and retries the selected Agent after a failed save', async ({
  page,
}) => {
  const requests = await openSchedules(page);
  await page.goto('/home');
  const launch = page
    .getByRole('region', { name: 'Common tasks' })
    .getByRole('link', { name: 'New schedule' });
  await launch.click();
  const dialog = page.getByRole('dialog', { name: 'New schedule' });
  const name = dialog.getByLabel('Name', { exact: true });
  await name.fill('Shift handover');
  await dialog.getByRole('radio', { name: /Run in the background/ }).click();
  await choose(dialog, page, 'Agent', 'Summary writer');
  const task = dialog.getByLabel('Task', { exact: true });
  await task.fill('Summarize the shift');
  const endpoint = '**' + api;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await held;
    await route.fulfill({
      status: 503,
      json: { code: 503, msg: 'Schedule service unavailable' },
    });
  });
  const save = dialog.getByRole('button', { name: 'Save', exact: true });
  try {
    await save.click();
    await expect(
      dialog.getByRole('button', { name: /Saving/i }),
    ).toBeDisabled();
    await page.keyboard.press('Escape');
    await page
      .locator('[data-slot="dialog-overlay"]')
      .click({ position: { x: 1, y: 1 } });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await name.focus();
    await expect(name).not.toBeFocused();
  } finally {
    release();
  }
  await expect(
    page.getByText('Schedule service unavailable', { exact: true }),
  ).toBeVisible();
  await expect(task).toHaveValue('Summarize the shift');
  await expect(dialog.getByRole('combobox', { name: 'Agent' })).toContainText(
    'Summary writer',
  );
  await page.unroute(endpoint);
  await name.fill('Evening handover');
  await save.click();
  await expect(row(page, 'Evening handover')).toBeVisible();
  expect(
    callsTo(requests, 'POST', '').map((request) => request.postDataJSON()),
  ).toMatchObject([
    {
      name: 'Evening handover',
      action_spec: {
        agent_uuid: 'writer',
        prompt_template: 'Summarize the shift',
      },
    },
  ]);
});

test('saving explains what is missing instead of sending an incomplete task', async ({
  page,
}) => {
  const requests = await openSchedules(page);
  await page.getByRole('button', { name: 'New schedule' }).click();
  const dialog = page.getByRole('dialog', { name: 'New schedule' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(
    dialog.locator('[data-slot="dialog-footer"]').getByRole('status'),
  ).toHaveText('Give the schedule a name.');
  await dialog.getByLabel('Name').fill('Reminder');
  await dialog.getByRole('radio', { name: /Send a fixed message/ }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(
    dialog.locator('[data-slot="dialog-footer"]').getByRole('status'),
  ).toHaveText('Choose the bot that sends it.');
  expect(callsTo(requests, 'POST', '')).toHaveLength(0);
});

test('editing a plugin schedule keeps its owner and complete handler spec', async ({
  page,
}) => {
  const requests = await openSchedules(page);
  await menu(page, row(page, 'Hourly cleanup'), 'Edit');
  const dialog = page.getByRole('dialog', { name: 'Edit schedule' });
  await expect(dialog.getByText('cleanup', { exact: true })).toBeVisible();
  await dialog.getByLabel('Name').fill('Weekly cleanup');
  await dialog.getByLabel('Every', { exact: true }).fill('168');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'Weekly cleanup')).toBeVisible();
  const puts = callsTo(requests, 'PUT', '/cleanup');
  expect(puts).toHaveLength(1);
  expect(puts[0].postDataJSON()).toEqual({
    name: 'Weekly cleanup',
    description: '',
    schedule_type: 'interval',
    interval_seconds: 604800,
    timezone: 'UTC',
    timeout_seconds: 300,
    retry_policy: { max_attempts: 0 },
    misfire_policy: 'skip',
    action_type: 'plugin_handler',
    action_spec: pluginAction,
  });
  await row(page, 'Weekly cleanup').click();
  await expect(
    page.getByRole('dialog').getByText('Plugin · cleaner-installation'),
  ).toBeVisible();
});

test('pause, resume, run now, archive and delete operate on the chosen schedule', async ({
  page,
}) => {
  const requests = await openSchedules(page);
  const item = row(page, 'Morning summary');
  await item.getByRole('button', { name: 'Pause' }).click();
  await expect(item.getByText('Paused', { exact: true })).toBeVisible();
  await item.getByRole('button', { name: 'Resume' }).click();
  await expect(item.getByText('Active', { exact: true })).toBeVisible();
  await item.getByRole('button', { name: 'Run now' }).click();
  await expect(page.getByText('Started. Follow it under Runs.')).toBeVisible();
  await menu(page, item, 'Archive');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Archive' })
    .click();
  await expect(item).toHaveCount(0);
  await page.getByRole('tab', { name: /Archived/ }).click();
  await expect(item.getByText('Archived', { exact: true })).toBeVisible();
  await menu(page, item, 'Delete');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(item).toHaveCount(0);
  expect(
    requests
      .filter((request) => request.method() !== 'GET')
      .map((request) => [
        request.method(),
        new URL(request.url()).pathname,
        request.postDataJSON(),
      ]),
  ).toEqual([
    ['POST', api + '/summary/pause', {}],
    ['POST', api + '/summary/resume', {}],
    ['POST', api + '/summary/trigger', {}],
    ['POST', api + '/summary/archive', {}],
    ['DELETE', api + '/summary', null],
  ]);
});

test('the runs tab fetches only the chosen history and pairs targets with their status', async ({
  page,
}) => {
  const requests = await openSchedules(page);
  expect(runReads(requests)).toHaveLength(0);
  await menu(page, row(page, 'Morning summary'), 'Runs');
  const sheet = page.getByRole('dialog', { name: /Morning summary/ });
  await expect(sheet.getByRole('tab', { name: 'Runs' })).toHaveAttribute(
    'data-state',
    'active',
  );
  for (const [target, status] of [
    ['group:engineering', 'Sent'],
    ['user:oncall', 'Failed'],
  ]) {
    await expect(
      sheet.getByText(target).locator('..').getByText(status, { exact: true }),
    ).toBeVisible();
  }
  // Development StrictMode may load the history twice; both are this task's.
  expect([
    ...new Set(
      runReads(requests).map((request) => new URL(request.url()).pathname),
    ),
  ]).toEqual([api + '/summary/runs']);
  await page.keyboard.press('Escape');
  const item = row(page, 'Morning summary');
  await expect(item.getByRole('button', { name: 'More' })).toBeFocused();
  const name = item.getByRole('button', {
    name: 'Morning summary',
    exact: true,
  });
  await name.press('Enter');
  await expect(sheet.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'data-state',
    'active',
  );
  await page.keyboard.press('Escape');
  await expect(name).toBeFocused();
});

for (const retry of [false, true]) {
  test(`switching tasks isolates delayed history (retry: ${retry})`, async ({
    page,
  }) => {
    await openSchedules(page);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**' + api + '/summary/runs**', async (route) => {
      await held;
      await reply(route, {
        runs: [
          { uuid: 'old', status: 'running', result_summary: 'Old task output' },
        ],
      });
    });
    // Development StrictMode may send the first load twice, so the history
    // keeps failing until Retry is pressed.
    let attempts = 0;
    let failing = retry;
    await page.route('**' + api + '/cleanup/runs**', (route) => {
      attempts += 1;
      if (failing) return route.fulfill({ status: 503, json: { code: 503 } });
      return reply(route, {
        runs: [
          {
            uuid: 'current',
            status: 'completed',
            result_summary: 'Current task output',
          },
        ],
      });
    });
    const pending = page.waitForRequest((r) =>
      r.url().includes(api + '/summary/runs'),
    );
    await menu(page, row(page, 'Morning summary'), 'Runs');
    const request = await pending;
    const current = page.getByRole('dialog', { name: /Hourly cleanup/ });
    try {
      await page.keyboard.press('Escape');
      await menu(page, row(page, 'Hourly cleanup'), 'Runs');
      if (retry) {
        await expect(current.getByRole('alert')).toContainText(
          'Unable to load run history.',
        );
        failing = false;
        await current.getByRole('button', { name: 'Retry' }).click();
      }
      await expect(current.getByTestId('schedule-run')).toHaveText(
        /Current task output/,
      );
    } finally {
      release();
    }
    await (await request.response())?.finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(current.getByTestId('schedule-run')).toHaveText(
      /Current task output/,
    );
    await expect(current.getByText('Old task output')).toHaveCount(0);
    const loads = attempts;
    await current.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect.poll(() => attempts).toBe(loads + 1);
  });
}

test('viewer can inspect schedules and has no management controls', async ({
  page,
}) => {
  await openSchedules(page, true);
  await expect(page.getByRole('button', { name: 'New schedule' })).toHaveCount(
    0,
  );
  for (const name of ['Pause', 'Resume', 'Run now', 'More']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(
      0,
    );
  }
  await row(page, 'Hourly cleanup')
    .getByRole('button', { name: 'Runs' })
    .click();
  await expect(
    page.getByRole('dialog', { name: /Hourly cleanup/ }),
  ).toBeVisible();
});
