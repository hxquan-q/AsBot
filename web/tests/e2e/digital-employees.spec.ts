import { expect, test, type Page, type Request } from '@playwright/test';
import {
  installLangBotApiMocks,
  makeWorkspaceEntry,
} from './fixtures/langbot-api';

// Fictional sample data only.
const RUNNER = 'plugin:langbot-team/LocalAgent/default';
const PUBLIC_KEY =
  '-----BEGIN PUBLIC KEY-----\nDEMO-ONLY-KEY\n-----END PUBLIC KEY-----';

function routes(target: string, kind: 'agent' | 'pipeline' = 'agent') {
  return [
    {
      id: `route-${target}-person`,
      event_pattern: 'message.received',
      target_type: kind,
      target_uuid: target,
      filters: [{ field: 'chat_type', operator: 'eq', value: 'person' }],
      priority: 0,
      enabled: true,
      policy: { trigger: {} },
    },
  ];
}

/** A route of a platform event other than messages. */
function eventRoute(id: string, event: string, target: string) {
  return {
    id,
    event_pattern: event,
    target_type: 'agent',
    target_uuid: target,
    filters: [],
    priority: 0,
    enabled: true,
  };
}

function agent(
  uuid: string,
  name: string,
  prompt: string,
  fallbacks: string[] = [],
) {
  return {
    uuid,
    name,
    kind: 'agent',
    config: {
      runner: { id: RUNNER, 'expire-time': 0 },
      runner_config: {
        [RUNNER]: {
          model: { primary: 'llm-valid', fallbacks },
          prompt: [{ role: 'system', content: prompt }],
        },
      },
      allowed_platform_tools: ['send_message'],
      allow_reminders: true,
      allowed_workspace_operations: [],
    },
  };
}

const CONNECTION = {
  jwt_public_key: PUBLIC_KEY,
  jwt_issuer: 'demo-mes',
  jwt_audience: 'asbot',
  user_id_claim: 'sub',
  user_name_claim: 'name',
};

const CHAT_JOIN = eventRoute(
  'route-chat-join',
  'group.member_joined',
  'agent-own',
);

const BOTS = [
  {
    uuid: 'emp-repair',
    name: 'Equipment Repair',
    description: 'Answers questions about equipment faults.',
    adapter: 'bizsystem',
    created_at: '2026-01-02T00:00:00',
    adapter_config: {
      ...CONNECTION,
      employee_access: 'assigned',
      workbench_category: 'Maintenance',
    },
    event_bindings: routes('agent-shared'),
  },
  {
    uuid: 'emp-quality',
    name: 'Quality Inspector',
    description: 'Checks incoming inspection results.',
    adapter: 'bizsystem',
    created_at: '2026-01-01T00:00:00',
    adapter_config: {
      ...CONNECTION,
      employee_access: 'all',
      workbench_category: 'Quality',
    },
    event_bindings: routes('agent-shared'),
  },
  {
    uuid: 'emp-purchase',
    name: 'Purchase Helper',
    description: '',
    adapter: 'bizsystem',
    created_at: '2025-12-01T00:00:00',
    adapter_config: {
      ...CONNECTION,
      employee_access: 'assigned',
      starter_prompts: ['Show open purchase orders.'],
    },
    event_bindings: routes('agent-own'),
  },
  // A channel of Purchase Helper on another platform.
  {
    uuid: 'bot-chat',
    name: 'Chat Bot',
    adapter: 'demo-chat',
    adapter_config: { app_id: 'demo-app-chat' },
    event_bindings: [...routes('agent-own'), CHAT_JOIN],
  },
];

const AGENTS = [
  agent('agent-shared', 'Shared Agent', 'You are a helpful assistant.', [
    'llm-valid',
  ]),
  agent('agent-own', 'Purchase Agent', 'You help with purchase orders.'),
];

const ROLES = [
  { id: 1, name: 'Inspector', bot_uuids: ['emp-repair'] },
  { id: 2, name: 'Buyer', bot_uuids: [] },
];

const SCHEDULES = [
  {
    uuid: 'sched-purchase',
    name: 'Weekly purchase report',
    enabled: true,
    owner_type: 'user',
    status: 'active',
    schedule_type: 'cron',
    cron_expression: '0 9 * * 1',
    timezone: 'UTC',
    action_type: 'agent',
    action_spec: {
      type: 'agent',
      agent_uuid: 'agent-own',
      prompt_template: 'Summarize the open purchase orders.',
      conversation_mode: 'isolated',
    },
    recent_runs_json: [],
  },
  {
    uuid: 'sched-repair',
    name: 'Daily repair digest',
    enabled: true,
    owner_type: 'user',
    status: 'active',
    schedule_type: 'cron',
    cron_expression: '0 8 * * *',
    timezone: 'UTC',
    action_type: 'agent',
    action_spec: {
      type: 'agent',
      agent_uuid: 'agent-shared',
      prompt_template: 'List the open repair tickets.',
      conversation_mode: 'isolated',
    },
    recent_runs_json: [],
  },
];

/**
 * Chat Bot, Purchase Helper's channel, also hands members joining to Equipment
 * Repair's Agent: it works for another digital employee as well.
 */
const BOTS_WITH_BUSY_CHANNEL = BOTS.map((bot) =>
  bot.uuid === 'bot-chat'
    ? {
        ...bot,
        event_bindings: [
          ...routes('agent-own'),
          eventRoute('route-chat-join', 'group.member_joined', 'agent-shared'),
        ],
      }
    : bot,
);

/** A task that speaks through the channel Chat Bot. */
const CHANNEL_SCHEDULE = {
  uuid: 'sched-chat',
  name: 'Morning order reminder',
  enabled: true,
  owner_type: 'user',
  status: 'active',
  schedule_type: 'cron',
  cron_expression: '0 8 * * 1-5',
  timezone: 'UTC',
  action_type: 'conversation',
  action_spec: {
    type: 'conversation',
    bot_uuid: 'bot-chat',
    target: { target_type: 'group', target_id: 'demo-group' },
    processor: { mode: 'route' },
    instruction: 'Remind the team of late orders.',
  },
  recent_runs_json: [],
};

async function open(
  page: Page,
  path: string,
  options: Parameters<typeof installLangBotApiMocks>[1] = {},
) {
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    agents: AGENTS,
    workbenchRoles: ROLES,
    workbenchEmployees: [
      { user_id: 'demo-0001', user_name: 'Demo Employee', role_ids: [1] },
    ],
    schedules: SCHEDULES,
    withBizSystemAdapter: true,
    withChannelAdapter: true,
    withRunnerPrompt: true,
    ...options,
  });
  await page.goto(path);
}

function body(request: Request) {
  return JSON.parse(request.postData() || '{}');
}

/** The next request with this method whose path is `path`. */
function nextRequest(page: Page, method: string, path: string) {
  return page.waitForRequest(
    (request) =>
      request.method() === method && new URL(request.url()).pathname === path,
  );
}

/** Paths of the requests with this method made from now on. */
function recordRequests(page: Page, method: string) {
  const paths: string[] = [];
  page.on('request', (request) => {
    if (request.method() === method)
      paths.push(new URL(request.url()).pathname);
  });
  return paths;
}

function bizBot(
  uuid: string,
  name: string,
  eventBindings: ReturnType<typeof routes>,
) {
  return {
    uuid,
    name,
    description: '',
    adapter: 'bizsystem',
    created_at: '2026-02-01T00:00:00',
    adapter_config: { ...CONNECTION, employee_access: 'assigned' },
    event_bindings: eventBindings,
  };
}

/** A bot of the Demo Chat platform. */
function chatBot(
  uuid: string,
  name: string,
  eventBindings: object[],
  enable = true,
) {
  return {
    uuid,
    name,
    adapter: 'demo-chat',
    enable,
    adapter_config: { app_id: `demo-app-${uuid}` },
    event_bindings: eventBindings,
  };
}

/** A Chat (pipeline) in the current runner format. */
function chat(uuid: string, name: string, prompt: string) {
  return {
    uuid,
    name,
    kind: 'pipeline',
    config: {
      ai: {
        runner: { id: RUNNER, 'expire-time': 0 },
        runner_config: {
          [RUNNER]: {
            model: { primary: 'llm-valid', fallbacks: [] },
            prompt: [{ role: 'system', content: prompt }],
          },
        },
      },
      trigger: {},
      safety: {},
      output: {},
    },
  };
}

function cards(page: Page) {
  return page.locator('[data-slot="entity-card"]');
}

function card(page: Page, name: string) {
  return cards(page).filter({ hasText: name });
}

/** Opens the page's more menu and picks an item. */
async function pageMenu(page: Page, item: string) {
  await page
    .getByRole('button', { name: 'More actions', exact: true })
    .click({ timeout: 15_000 });
  await page.getByRole('menuitem', { name: item }).click();
}

async function openDelete(page: Page, uuid: string, name: string) {
  await page.goto(`/home/digital-employees?id=${uuid}`);
  await pageMenu(page, 'Delete');
  return page.getByRole('dialog', { name: `Delete "${name}"?` });
}

function saveButton(page: Page) {
  return page.getByRole('button', { name: 'Save', exact: true });
}

test('the list shows the business system bots with their access, channels and triggers', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');

  const sidebar = page.locator('[data-slot="sidebar"]');
  await expect(
    sidebar.getByRole('link', { name: 'Digital employees' }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole('button', { name: 'Advanced', exact: true }),
  ).toBeVisible();

  // The lazily loaded page can take a while under parallel load.
  await expect(cards(page)).toHaveCount(3, { timeout: 15_000 });
  await expect(card(page, 'Chat Bot')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'New Digital employees' }),
  ).toBeVisible();

  const repair = card(page, 'Equipment Repair');
  await expect(repair).toContainText('Maintenance');
  await expect(repair.getByTestId('digital-employee-access')).toHaveText(
    'Roles: Inspector',
  );
  const shared = repair.getByTestId('digital-employee-shared');
  await expect(shared).toHaveText('Shared settings');
  await expect(shared).toHaveAttribute(
    'title',
    'Settings shared with other digital employees: 1',
  );
  await expect(repair.getByTestId('digital-employee-triggers')).toHaveText('1');
  await expect(repair.getByTestId('digital-employee-channels')).toHaveCount(0);

  const quality = card(page, 'Quality Inspector');
  await expect(quality.getByTestId('digital-employee-access')).toHaveText(
    'All employees',
  );
  await expect(quality.getByTestId('digital-employee-shared')).toBeVisible();

  // A bot of another platform is its channel, not a sharer of its settings.
  const purchase = card(page, 'Purchase Helper');
  await expect(purchase.getByTestId('digital-employee-access')).toHaveText(
    'Not granted to any role',
  );
  await expect(purchase.getByTestId('digital-employee-shared')).toHaveCount(0);
  await expect(
    purchase.getByTestId('digital-employee-channels'),
  ).toHaveAttribute('aria-label', 'Other channels: 1');
  // Its weekly task and the channel's member-joined event.
  await expect(purchase.getByTestId('digital-employee-triggers')).toHaveText(
    '2',
  );

  await page
    .getByRole('radiogroup', { name: 'Digital employees' })
    .getByRole('radio', { name: 'Maintenance' })
    .click();
  await expect(cards(page)).toHaveCount(1);
  await expect(repair).toBeVisible();
  const search = page.getByRole('searchbox');
  await search.pressSequentially('Repair');
  await expect(search).toHaveValue('Repair');
  await repair
    .getByRole('link', { name: /Equipment Repair/ })
    .filter({ has: page.getByRole('heading') })
    .click();
  await expect(page.getByTestId('digital-employee-prompt')).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue('Repair');
  await expect(page.getByRole('radio', { name: 'Maintenance' })).toBeChecked();
  await expect(cards(page)).toHaveCount(1);
  await page.reload();
  await expect(search).toHaveValue('Repair');
  await expect(repair).toBeVisible();
});

test('only flags shared settings when another employee uses the same processor', async ({
  page,
}) => {
  await open(page, '/home/digital-employees', {
    bots: BOTS.map((bot) =>
      bot.uuid === 'emp-quality'
        ? {
            ...bot,
            event_bindings: [
              ...bot.event_bindings,
              { ...CHAT_JOIN, target_type: 'workflow' },
            ],
            plugin_processors: [
              { kind: 'workflow', processor_uuid: 'agent-own', enabled: true },
            ],
          }
        : bot,
    ),
  });
  const purchase = card(page, 'Purchase Helper');
  await expect(purchase).toBeVisible();
  await expect(purchase.getByTestId('digital-employee-shared')).toHaveCount(0);
  await expect(
    card(page, 'Quality Inspector').getByTestId('digital-employee-shared'),
  ).toBeVisible();
  await purchase.getByRole('heading', { name: 'Purchase Helper' }).click();
  await expect(page.getByTestId('digital-employee-prompt')).toBeVisible();
  await expect(page.getByTestId('digital-employee-shared-banner')).toHaveCount(
    0,
  );
  await pageMenu(page, 'Delete');
  const preview = page.getByRole('dialog', {
    name: 'Delete "Purchase Helper"?',
  });
  await expect(preview.locator('#delete-channels')).toBeVisible();
  await expect(preview.locator('#delete-processor')).toHaveCount(0);
  await preview.getByRole('button', { name: 'Cancel' }).click();
});

test('employee list opens while role names load and retries the roles without losing its search', async ({
  page,
}) => {
  await open(page, '/home');
  let fail = true,
    release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/api/v1/workbench/admin/roles', async (r) => {
    await held;
    return fail
      ? r.fulfill({ status: 503, json: { code: 503 } })
      : r.fallback();
  });
  let bots = 0,
    schedules = 0;
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path === '/api/v1/platform/bots') bots++;
    if (path === '/api/v1/schedules') schedules++;
  });
  await page.goto('/home/digital-employees');
  const repair = card(page, 'Equipment Repair'),
    access = repair.getByTestId('digital-employee-access'),
    search = page.getByRole('searchbox');
  try {
    await expect(repair).toBeVisible();
    await search.fill('Repair');
    await expect(access).toHaveText('By role');
    await expect(repair.getByTestId('digital-employee-triggers')).toBeVisible();
  } finally {
    release();
  }
  const alert = page
    .getByRole('alert')
    .filter({ hasText: 'Could not load the roles.' });
  await expect(alert).toBeVisible();
  const before = [bots, schedules];
  fail = false;
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(access).toHaveText('Roles: Inspector');
  await expect(search).toHaveValue('Repair');
  await expect(alert).toHaveCount(0);
  expect([bots, schedules]).toEqual(before);
});

test('employee cards stay reachable on a phone when both summary sources fail', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page, '/home');
  for (const path of ['workbench/admin/roles', 'schedules']) {
    await page.route('**/api/v1/' + path, (r) =>
      r.fulfill({ status: 503, json: { code: 503 } }),
    );
  }
  await page.goto('/home/digital-employees');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Could not load the roles.' }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Could not count active triggers' }),
  ).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeInViewport();
  await expect(cards(page).first()).toBeInViewport();
});
test('a member without role access can browse employees without requesting role names', async ({
  page,
}) => {
  let calls = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/v1/workbench/admin/roles') calls++;
  });
  await open(page, '/home/digital-employees', {
    workspaces: [
      {
        ...makeWorkspaceEntry('employee-viewer', 'Viewer', 'local'),
        permissions: ['resource.view', 'workspace.view'],
      },
    ],
  });
  await expect(card(page, 'Equipment Repair')).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Could not load the roles.' }),
  ).toHaveCount(0);
  const repair = card(page, 'Equipment Repair');
  await repair
    .getByRole('link', { name: /Channels.*Equipment Repair/ })
    .click();
  await expect(
    page.getByRole('tab', { name: 'Channels', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Add channel' })).toHaveCount(
    0,
  );
  expect(calls).toBe(0);
});

test('employee list stays searchable while trigger counts load and retries only schedules', async ({
  page,
}) => {
  await open(page, '/home');
  let failed = true,
    release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  let botCalls = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/v1/platform/bots') botCalls++;
  });
  await page.route('**/api/v1/schedules', async (r) => {
    await held;
    if (failed) return r.fulfill({ status: 503, json: { code: 503 } });
    return r.fallback();
  });
  await page.goto('/home/digital-employees');
  const purchase = card(page, 'Purchase Helper'),
    count = purchase.getByTestId('digital-employee-triggers');
  const search = page.getByRole('searchbox');
  try {
    await expect(purchase).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading trigger counts' }),
    ).toBeVisible();
    await search.fill('Purchase');
    await expect(count).toHaveCount(0);
  } finally {
    release();
  }
  const notice = page
    .getByRole('alert')
    .filter({ hasText: 'Could not count active triggers' });
  await expect(notice).toBeVisible();
  await expect(count).toHaveCount(0);
  const before = botCalls;
  failed = false;
  await notice.getByRole('button', { name: 'Retry' }).click();
  await expect(count).toHaveText('2');
  await expect(notice).toHaveCount(0);
  await expect(search).toHaveValue('Purchase');
  expect(botCalls).toBe(before);
});

test('retrying a failed employee list discards a stale schedule count', async ({
  page,
}) => {
  await open(page, '/home');
  let primaryFailed = true,
    scheduleCalls = 0,
    release!: () => void;
  const pending = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/api/v1/platform/bots', (r) =>
    primaryFailed
      ? r.fulfill({ status: 503, json: { code: 503 } })
      : r.fallback(),
  );
  await page.route('**/api/v1/schedules', async (r) => {
    if (++scheduleCalls === 1) {
      await pending;
      return r.fulfill({ json: { code: 0, data: { schedules: SCHEDULES } } });
    }
    return r.fulfill({ json: { code: 0, data: { schedules: [] } } });
  });
  await page.goto('/home/digital-employees');
  const result = card(page, 'Purchase Helper').getByTestId(
    'digital-employee-triggers',
  );
  const retry = page.getByRole('alert').getByRole('button', { name: 'Retry' });
  try {
    await expect(retry).toBeVisible();
    await expect.poll(() => scheduleCalls).toBe(1);
    primaryFailed = false;
    await retry.click();
    await expect(result).toHaveText('1');
    release();
    await expect(result).toHaveText('1');
    expect(scheduleCalls).toBe(2);
  } finally {
    release();
  }
});

for (const width of [320, 390, 1280]) {
  const shortcutTest = test.extend({ hasTouch: width < 500 });
  shortcutTest(
    `employee card shortcuts open channels and triggers at ${width}px`,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await open(page, '/home/monitoring');
      await page
        .getByRole('region', { name: 'Common tasks' })
        .getByRole('link', { name: 'Digital employees' })
        .click();
      const purchase = card(page, 'Purchase Helper');
      await expect(purchase.locator('a a')).toHaveCount(0);
      for (const label of [
        /Channels.*Purchase Helper/,
        /Triggers.*Purchase Helper/,
      ]) {
        const shortcut = purchase.getByRole('link', { name: label });
        await expect(shortcut).toBeVisible();
        const bounds = (await shortcut.boundingBox())!;
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
        if (width < 500) {
          expect(Math.min(bounds.width, bounds.height)).toBeGreaterThanOrEqual(
            44,
          );
        } else {
          expect(bounds.height).toBe(36);
        }
      }
      const channels = purchase.getByRole('link', {
        name: /Channels.*Purchase Helper/,
      });
      if (width < 500) await channels.tap();
      else await channels.click();
      await expect(
        page.getByRole('tab', { name: 'Channels', exact: true }),
      ).toHaveAttribute('aria-selected', 'true');
      await expect(
        page.getByTestId('channel-row').filter({ hasText: 'Chat Bot' }),
      ).toBeVisible();
      await page.goBack();
      await expect(
        purchase.getByRole('link', { name: /Channels.*Purchase Helper/ }),
      ).toBeFocused();
      const search = page.getByRole('searchbox');
      await search.fill('Chat Bot');
      await purchase
        .getByRole('link', { name: /Channels.*Purchase Helper/ })
        .click();
      await expect(
        page.getByRole('searchbox', {
          name: 'Search by channel name or platform',
        }),
      ).toHaveValue('Chat Bot');
      await page.goBack();
      await expect(search).toHaveValue('Chat Bot');
      await expect(
        purchase.getByRole('link', { name: /Channels.*Purchase Helper/ }),
      ).toBeFocused();
      const triggers = purchase.getByRole('link', {
        name: /Triggers.*Purchase Helper/,
      });
      await triggers.focus();
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('tab', { name: 'Triggers', exact: true }),
      ).toHaveAttribute('aria-selected', 'true');
      await expect(
        page.getByTestId('event-trigger-row').filter({ hasText: 'Chat Bot' }),
      ).toBeVisible();
      await page.goBack();
      await expect(triggers).toBeFocused();
    },
  );
}

for (const destination of ['untouched', 'other', 'released']) {
  test(`returning to a removed employee respects the current keyboard focus (${destination})`, async ({
    page,
  }) => {
    await open(page, '/home/digital-employees');
    const purchase = card(page, 'Purchase Helper');
    await purchase.getByRole('heading', { name: 'Purchase Helper' }).click();
    // The card has a heading of the same name, so wait for the detail page.
    await expect(page).toHaveURL(/id=emp-purchase/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Purchase Helper' }),
    ).toBeVisible();
    let finish!: () => void;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route('**/api/v1/platform/bots', async (route) => {
      await held;
      await route.fulfill({
        json: {
          code: 0,
          data: { bots: BOTS.filter((item) => item.uuid !== 'emp-purchase') },
        },
      });
    });
    await page.goBack();
    const search = page.getByRole('searchbox');
    const create = page.getByRole('toolbar').getByRole('link');
    try {
      await expect(search).toBeVisible();
      if (destination !== 'untouched') await create.focus();
      if (destination === 'released') await create.blur();
    } finally {
      finish();
    }
    await expect(card(page, 'Equipment Repair')).toBeVisible();
    await expect(purchase).toHaveCount(0);
    await expect(
      destination === 'released'
        ? page.locator('body')
        : destination === 'other'
          ? create
          : search,
    ).toBeFocused();
  });
}

test('employee search finds linked channels beyond the card preview and keeps category scope', async ({
  page,
}) => {
  const extra = Array.from({ length: 5 }, (_, i) =>
    chatBot('desk-' + i, 'Receiving desk ' + i, routes('agent-own')),
  );
  await open(page, '/home/digital-employees', { bots: [...BOTS, ...extra] });
  const search = page.getByRole('searchbox', {
    name: 'Search by employee name, description or channel',
  });
  await expect(
    card(page, 'Purchase Helper').getByTestId('digital-employee-channels'),
  ).toContainText('+2');
  await search.fill('  DESK 4 ');
  await expect(cards(page)).toHaveCount(1);
  await expect(
    card(page, 'Purchase Helper').getByText('Receiving desk 4', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('radio', { name: 'Maintenance' }).click();
  await expect(cards(page)).toHaveCount(0);
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await card(page, 'Purchase Helper')
    .getByRole('heading', { name: 'Purchase Helper' })
    .click();
  const channelSearch = page.getByRole('searchbox', {
    name: 'Search by channel name or platform',
  });
  await expect(channelSearch).toHaveValue('DESK 4');
  await expect(page.getByTestId('channel-row')).toHaveCount(1);
  const hit = page
    .getByTestId('channel-row')
    .filter({ hasText: 'Receiving desk 4' });
  await hit.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(
    page
      .locator('#bot-form')
      .getByRole('textbox', { name: 'App ID', exact: true }),
  ).toHaveValue('demo-app-desk-4');
  await page
    .locator('#bot-form')
    .getByRole('textbox', { name: 'App ID', exact: true })
    .fill('qa-unsaved');
  await page
    .getByRole('button', { name: 'Purchase Helper', exact: true })
    .first()
    .click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Discard and return' })
    .click();
  await expect(hit).toBeVisible();
  await expect(
    hit.getByRole('button', { name: 'Settings', exact: true }),
  ).toBeFocused();
  await expect(channelSearch).toHaveValue('DESK 4');
  await page.goBack();
  await expect(
    card(page, 'Purchase Helper')
      .getByRole('link')
      .filter({ has: page.getByRole('heading', { name: 'Purchase Helper' }) }),
  ).toBeFocused();
  await expect(search).toHaveValue('  DESK 4 ');
  await expect(cards(page)).toHaveCount(1);
});

test('returning from a channel that no longer matches focuses the saved search', async ({
  page,
}) => {
  await open(
    page,
    '/home/digital-employees?id=emp-purchase&section=channels&channelSearch=Chat+Bot',
  );
  const row = page.getByTestId('channel-row').filter({ hasText: 'Chat Bot' });
  await row.getByRole('button', { name: 'Settings', exact: true }).click();
  await page
    .locator('#bot-form')
    .getByRole('textbox', { name: 'App ID', exact: true })
    .fill('unsaved-test-id');
  await page.route('**/api/v1/platform/bots', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          bots: BOTS.map((bot) =>
            bot.uuid === 'bot-chat' ? { ...bot, name: 'Warehouse' } : bot,
          ),
        },
      },
    }),
  );
  await page
    .getByRole('button', { name: 'Purchase Helper', exact: true })
    .first()
    .click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Discard and return' })
    .click();
  await expect(row).toHaveCount(0);
  const search = page.getByRole('searchbox', {
    name: 'Search by channel name or platform',
  });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Chat Bot');
  await search.fill('Warehouse');
  await expect(
    page.getByTestId('channel-row').filter({ hasText: 'Warehouse' }),
  ).toBeVisible();
});

test('channel search can be cleared while employee name matches keep their normal destination', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');
  const listSearch = page.getByRole('searchbox');
  await listSearch.fill('Purchase');
  await card(page, 'Purchase Helper')
    .getByRole('heading', { name: 'Purchase Helper' })
    .click();
  await expect(
    page.getByRole('tab', { name: 'Channels', exact: true }),
  ).toHaveAttribute('aria-selected', 'false');
  await page.getByRole('tab', { name: 'Channels', exact: true }).click();
  const search = page.getByRole('searchbox', {
    name: 'Search by channel name or platform',
  });
  await search.fill('not found');
  await expect(
    page.getByText('No matching results', { exact: true }),
  ).toBeVisible();
  await search.fill('');
  await search.pressSequentially('demo-chat');
  await expect(search).toHaveValue('demo-chat');
  await expect(page.getByTestId('channel-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByTestId('channel-row')).toHaveCount(2);
});
test('another account in the same workspace opens the list without earlier search conditions', async ({
  page,
}) => {
  const entry = makeWorkspaceEntry(
    'workspace-playwright',
    'Workspace',
    'local',
  );
  await open(page, '/home/digital-employees', { workspaces: [entry] });
  const search = page.getByRole('searchbox');
  await page.getByRole('radio', { name: 'Maintenance' }).click();
  await search.fill('Repair');
  await expect(cards(page)).toHaveCount(1);
  const other = {
    ...entry,
    membership: {
      ...entry.membership,
      uuid: 'other-membership',
      account_uuid: 'other-account',
    },
  };
  await page.route('**/api/v1/workspaces/bootstrap', (route) =>
    route.fulfill({ json: { code: 0, data: { workspaces: [other] } } }),
  );
  await page.route('**/api/v1/workspaces/current', (route) =>
    route.fulfill({ json: { code: 0, data: other } }),
  );
  await page.reload();
  await expect(cards(page)).toHaveCount(3);
  await expect(search).toHaveValue('');
  await expect(
    page.getByRole('radio', { name: 'All', exact: true }),
  ).toBeChecked();
});

test('one category can narrow a list containing uncategorized employees', async ({
  page,
}) => {
  await open(page, '/home/digital-employees', {
    bots: BOTS.filter((bot) => bot.uuid !== 'emp-quality'),
  });
  await expect(cards(page)).toHaveCount(2);
  await page.getByRole('radio', { name: 'Maintenance' }).click();
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await expect(cards(page)).toHaveCount(2);
});

test('creating a digital employee makes one Agent and one bot routed to it', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');
  await page
    .getByRole('link', { name: 'New Digital employees' })
    .click({ timeout: 15_000 });
  const dialog = page.getByRole('dialog', { name: 'New digital employee' });

  await dialog
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('Line Planner');
  await dialog
    .getByLabel('One-line description')
    .fill('Plans production lines.');
  await expect(dialog.getByLabel('Identity')).toHaveValue(
    /^You are "Line Planner", a digital employee/,
  );
  // The newest digital employee lends its connection.
  await expect(
    dialog.getByTestId('digital-employee-connection-source'),
  ).toContainText('Equipment Repair');

  const createRequest = nextRequest(
    page,
    'POST',
    '/api/v1/platform/bots/_/digital-employees',
  );
  const independentWrites = recordRequests(page, 'POST');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  const employee = body(await createRequest);
  expect(employee.name).toBe('Line Planner');
  expect(employee.agent_config.runner.id).toBe(RUNNER);
  expect(employee.agent_config.runner_config[RUNNER].prompt).toEqual([
    {
      role: 'system',
      content: expect.stringContaining('only that you are Line Planner'),
    },
  ]);
  expect(employee.adapter_config).toMatchObject(CONNECTION);
  expect(independentWrites).not.toContain('/api/v1/agents');
  expect(independentWrites).not.toContain('/api/v1/platform/bots');

  await expect(page).toHaveURL(/\/home\/digital-employees\?id=bot-1/);
  await expect(
    page.getByRole('heading', { name: 'Line Planner', level: 1 }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('digital-employee-prompt')).toHaveValue(
    /only that you are Line Planner/,
  );
});

test('editing the persona saves the whole Agent config', async ({ page }) => {
  await open(page, '/home/digital-employees?id=emp-purchase');

  const prompt = page.getByTestId('digital-employee-prompt');
  await expect(prompt).toHaveValue('You help with purchase orders.', {
    timeout: 15_000,
  });
  await expect(saveButton(page)).toBeDisabled();
  await prompt.fill('You are Purchase Helper. Check every order twice.');
  await expect(saveButton(page)).toBeEnabled();

  const saveRequest = nextRequest(page, 'PUT', '/api/v1/agents/agent-own');
  await saveButton(page).click();
  const saved = body(await saveRequest);
  expect(saved.config).toEqual({
    ...AGENTS[1].config,
    runner_config: {
      [RUNNER]: {
        model: { primary: 'llm-valid', fallbacks: [] },
        prompt: [
          {
            role: 'system',
            content: 'You are Purchase Helper. Check every order twice.',
          },
        ],
      },
    },
  });
  await expect(saveButton(page)).toBeDisabled();

  // The identity template goes in front of the existing text.
  await page.getByRole('button', { name: 'Insert identity template' }).click();
  await expect(prompt).toHaveValue(
    /^You are "Purchase Helper"[\s\S]*\n\nYou are Purchase Helper\. Check every order twice\.$/,
  );
});

test('making its own copy moves only this bot off the shared Agent', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-repair');

  const banner = page.getByTestId('digital-employee-shared-banner');
  await expect(banner).toContainText(
    'These settings are also used by "Quality Inspector".',
    { timeout: 15_000 },
  );

  // Copying reloads the page, so it waits for unsaved edits to be saved.
  const makeCopy = banner.getByRole('button', { name: 'Make its own copy' });
  const prompt = page.getByTestId('digital-employee-prompt');
  await prompt.fill('You repair equipment.');
  await expect(makeCopy).toBeDisabled();
  await expect(banner).toContainText('Save your changes first');
  await prompt.fill('You are a helpful assistant.');
  await expect(makeCopy).toBeEnabled();

  const botUpdates = recordRequests(page, 'PUT');
  const copyRequest = nextRequest(page, 'POST', '/api/v1/agents');
  const rebindRequest = nextRequest(
    page,
    'PUT',
    '/api/v1/platform/bots/emp-repair',
  );
  await makeCopy.click();

  const copy = body(await copyRequest);
  expect(copy.name).toBe('Equipment Repair');
  expect(copy.config).toEqual(AGENTS[0].config);
  const rebound = body(await rebindRequest);
  expect(rebound.event_bindings).toEqual([
    { ...routes('agent-shared')[0], target_uuid: 'pipeline-1' },
  ]);

  await expect(banner).toHaveCount(0);
  expect(
    botUpdates.filter((path) => path.startsWith('/api/v1/platform/bots/')),
  ).toEqual(['/api/v1/platform/bots/emp-repair']);

  // The other digital employee still uses the shared Agent.
  await page.goto('/home/digital-employees');
  const quality = card(page, 'Quality Inspector');
  await expect(quality).toBeVisible({ timeout: 15_000 });
  await expect(quality.getByTestId('digital-employee-shared')).toHaveCount(0);
});

test('making its own copy moves only the channels chosen to the copy', async ({
  page,
}) => {
  const lineRoutes = routes('agent-shared').map((route) => ({
    ...route,
    id: 'route-line-person',
  }));
  const workflowRoute = {
    ...eventRoute('workflow-join', 'group.member_joined', 'agent-shared'),
    target_type: 'workflow',
  };
  await open(page, '/home/digital-employees?id=emp-repair', {
    bots: [
      ...BOTS.slice(0, 2),
      chatBot('bot-line', 'Line Bot', [...lineRoutes, workflowRoute]),
      chatBot('bot-floor', 'Floor Bot', [
        { ...routes('agent-shared')[0], id: 'route-floor-person' },
      ]),
    ],
  });

  const banner = page.getByTestId('digital-employee-shared-banner');
  await banner
    .getByRole('button', { name: 'Make its own copy' })
    .click({ timeout: 15_000 });
  const dialog = page.getByRole('dialog', { name: 'Make its own copy' });
  // A channel of shared settings may belong to either; none is checked.
  const line = dialog.getByRole('checkbox', { name: /Line Bot/ });
  await expect(line).not.toBeChecked();
  await expect(
    dialog.getByRole('checkbox', { name: /Floor Bot/ }),
  ).not.toBeChecked();
  await line.check();

  const updates = recordRequests(page, 'PUT');
  const moveRequest = nextRequest(
    page,
    'PUT',
    '/api/v1/platform/bots/bot-line',
  );
  await dialog.getByRole('button', { name: 'Make its own copy' }).click();
  expect(body(await moveRequest).event_bindings).toEqual([
    ...lineRoutes.map((route) => ({ ...route, target_uuid: 'pipeline-1' })),
    workflowRoute,
  ]);
  await expect(banner).toHaveCount(0);
  expect(
    updates.filter((path) => path.startsWith('/api/v1/platform/bots/')),
  ).toEqual([
    '/api/v1/platform/bots/emp-repair',
    '/api/v1/platform/bots/bot-line',
  ]);
});

test('a member who manages roles can open them from a read-only employee', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase&section=access', {
    workspaces: [
      {
        ...makeWorkspaceEntry('roles-only', 'Role manager', 'local'),
        permissions: ['workspace.view', 'resource.view', 'member.invite'],
      },
    ],
  });
  await expect(
    page.getByRole('radiogroup').getByRole('radio').first(),
  ).toBeDisabled();
  await page
    .getByRole('link', { name: 'Manage employee roles', exact: true })
    .click();
  await expect(page).toHaveURL(/\/home\/roles$/);
  await expect(
    page.getByRole('heading', { name: 'Digital employee roles' }),
  ).toBeVisible();
});

test('saves employee configuration before navigating to role management', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase');
  const prompt = page.getByTestId('digital-employee-prompt');
  await prompt.fill('Keep this role management draft');
  await page.getByRole('tab', { name: 'Access', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Manage employee roles' }),
  ).toBeDisabled();
  await expect(
    page.getByRole('link', { name: 'Manage employee roles' }),
  ).toHaveCount(0);
  await expect(
    page.getByText('Save your changes first', { exact: true }),
  ).toBeVisible();
  const update = nextRequest(page, 'PUT', '/api/v1/agents/agent-own');
  await saveButton(page).click();
  expect(
    body(await update).config.runner_config[RUNNER].prompt[0].content,
  ).toBe('Keep this role management draft');
  await page.getByRole('link', { name: 'Manage employee roles' }).click();
  await expect(page).toHaveURL(/\/home\/roles$/);
  await expect(
    page.getByRole('heading', { name: 'Digital employee roles' }),
  ).toBeVisible();
});
test('keeps similar long role names readable when retrying a grant on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const prefix = 'DistributionCenterWarehouseReceivingQualityInspection';
  const names = [prefix + 'Supervisor', prefix + 'Operator'];
  await open(page, '/home/digital-employees?id=emp-purchase&section=access', {
    workbenchRoles: names.map((name, index) => ({
      id: index + 1,
      name,
      bot_uuids: [],
    })),
  });
  const roles = page.getByTestId('digital-employee-roles');
  for (const name of names) {
    const label = roles.getByText(name, { exact: true });
    await expect(label).toBeVisible();
    expect(
      await label.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    expect((await label.boundingBox())!.height).toBeGreaterThan(24);
  }
  const operator = roles.getByRole('checkbox', { name: new RegExp(names[1]) });
  const endpoint = '**/api/v1/workbench/admin/roles/2/bots';
  await page.route(endpoint, (r) =>
    r.fulfill({
      status: 503,
      json: { code: 'unavailable', msg: 'Retry the grant' },
    }),
  );
  await roles.getByText(names[1], { exact: true }).click();
  await expect(
    page.getByText('Retry the grant', { exact: true }),
  ).toBeVisible();
  await expect(operator).not.toBeChecked();
  await page.unroute(endpoint);
  await operator.click();
  await expect(operator).toBeChecked();
  await expect(
    roles.getByRole('checkbox', { name: new RegExp(names[0]) }),
  ).not.toBeChecked();
});

test('role access refreshes deleted or renamed roles before writing', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase&section=access');
  const list = page.getByTestId('digital-employee-roles');
  const inspector = list.getByRole('checkbox', { name: /Inspector/ });
  await expect(inspector).toBeVisible();
  const search = page.getByRole('textbox', {
    name: 'Search by name or user ID',
  });
  await search.fill('demo-0001');
  let current = [{ id: 1, name: 'Site inspection', members: 1, bots: [] }];
  const writes = recordRequests(page, 'PUT');
  await page.route('**/api/v1/workbench/admin/roles', (route) =>
    route.fulfill({ json: { code: 0, data: { roles: current } } }),
  );
  await inspector.click();
  const renamed = list.getByRole('checkbox', { name: /Site inspection/ });
  await expect(renamed).not.toBeChecked();
  await expect(list.getByRole('checkbox', { name: /Buyer/ })).toHaveCount(0);
  current = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/workbench/admin/roles', async (route) => {
    await held;
    await route.fallback();
  });
  await renamed.click();
  await search.focus();
  release();
  await expect(list).toHaveCount(0);
  await expect(
    page.getByText('No roles yet. Create them under Roles and permissions.'),
  ).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('demo-0001');
  await page
    .getByRole('link', { name: 'Manage employee roles', exact: true })
    .click();
  await expect(page).toHaveURL(/\/home\/roles$/);
  await expect(
    page.getByRole('heading', { name: 'Digital employee roles' }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('tab', { name: 'Access', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  expect(writes).toEqual([]);
});
test('role access retries a failed inventory without publishing a grant', async ({
  page,
}) => {
  await open(page, '/home');
  const endpoint = '**/api/v1/workbench/admin/roles';
  await page.route(endpoint, (r) =>
    r.fulfill({ status: 503, json: { code: 503 } }),
  );
  await page.goto('/home/digital-employees?id=emp-purchase&section=access');
  const notice = page
    .getByRole('alert')
    .filter({ hasText: 'Could not load the roles.' });
  await expect(notice).toBeVisible();
  await expect(
    page.getByText('No roles yet. Create them under Roles and permissions.'),
  ).toHaveCount(0);
  const writes = recordRequests(page, 'PUT');
  await page.unroute(endpoint);
  await notice.getByRole('button', { name: 'Retry' }).click();
  await expect(
    page
      .getByTestId('digital-employee-roles')
      .getByRole('checkbox', { name: /Buyer/ }),
  ).toBeVisible();
  expect(writes).toEqual([]);
  const all = page.locator('#access-all');
  await all.click();
  await expect(all).toBeChecked();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    await held;
    await route.fallback();
  });
  await page.locator('#access-assigned').click();
  try {
    await expect(
      page.getByRole('status').filter({ hasText: /Loading/i }),
    ).toBeVisible();
    await expect(notice).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByTestId('digital-employee-roles')).toBeVisible();
});

for (const result of ['roles', 'empty', 'moved'] as const) {
  test(`role access keyboard retry restores focus after a second failure (${result})`, async ({
    page,
  }) => {
    await open(page, '/home');
    const endpoint = '**/api/v1/workbench/admin/roles';
    await page.route(endpoint, (route) =>
      route.fulfill({ status: 503, json: { code: 503 } }),
    );
    await page.goto('/home/digital-employees?id=emp-purchase&section=access');
    const retry = page
      .getByRole('alert')
      .getByRole('button', { name: 'Retry' });
    await retry.focus();
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/workbench/admin/roles') && r.status() === 503,
    );
    await retry.press('Enter');
    await response;
    await expect(retry).toBeFocused();
    await page.unroute(endpoint);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(endpoint, async (route) => {
      await held;
      if (result === 'empty')
        await route.fulfill({ json: { code: 0, data: { roles: [] } } });
      else await route.fallback();
    });
    const region = page.getByRole('region', { name: 'Roles granted' });
    const search = page.getByRole('textbox', {
      name: 'Search by name or user ID',
    });
    await retry.press('Enter');
    try {
      await expect(region).toBeFocused();
      if (result === 'moved') await search.focus();
    } finally {
      release();
    }
    if (result === 'empty') {
      await expect(
        region.getByText(
          'No roles yet. Create them under Roles and permissions.',
        ),
      ).toBeFocused();
    } else {
      const first = region.getByRole('checkbox').first();
      await expect(first).toBeVisible();
      await expect(result === 'moved' ? search : first).toBeFocused();
    }
  });
}
test('role access skips a grant already applied by another administrator', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase&section=access');
  const inspector = page
    .getByTestId('digital-employee-roles')
    .getByRole('checkbox', { name: /Inspector/ });
  await expect(inspector).not.toBeChecked();
  const writes = recordRequests(page, 'PUT');
  await page.route('**/api/v1/workbench/admin/roles', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: {
          roles: [
            {
              id: 1,
              name: 'Inspector',
              members: 1,
              bots: [{ uuid: 'emp-purchase' }],
            },
          ],
        },
      },
    }),
  );
  await inspector.click();
  await expect(inspector).toBeChecked();
  expect(writes).toEqual([]);
});
test('roles are granted from the access tab without dropping their other digital employees', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase&section=access');

  await expect(page.getByRole('radio', { name: /By role/ })).toBeChecked({
    timeout: 15_000,
  });
  const roles = page.getByTestId('digital-employee-roles');
  const inspector = roles.getByRole('checkbox', { name: 'Inspector' });
  await expect(inspector).not.toBeChecked();

  // The employee table below does not repeat the granting roles.
  await expect(
    page.getByRole('heading', { name: 'Registered employees' }),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: 'demo-0001' })).toBeVisible();
  await expect(page.getByText('Granted by employee roles')).toHaveCount(0);

  // Someone else grants Inspector another digital employee meanwhile, after
  // this page loaded the roles; the grant starts from the role as saved now.
  await page.evaluate(async () => {
    const response = await fetch('/api/v1/workbench/admin/roles/1/bots', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token') ?? ''}`,
      },
      body: JSON.stringify({ bot_uuids: ['emp-repair', 'emp-quality'] }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  });
  await expect(inspector).not.toBeChecked();

  const grant = nextRequest(
    page,
    'PUT',
    '/api/v1/workbench/admin/roles/1/bots',
  );
  await inspector.click();
  expect(body(await grant).bot_uuids).toEqual([
    'emp-repair',
    'emp-quality',
    'emp-purchase',
  ]);
  await expect(inspector).toBeChecked();
  await expect(page.getByText('"Inspector" can now use it')).toBeVisible();

  const revoke = nextRequest(
    page,
    'PUT',
    '/api/v1/workbench/admin/roles/1/bots',
  );
  await inspector.click();
  expect(body(await revoke).bot_uuids).toEqual(['emp-repair', 'emp-quality']);
  await expect(inspector).not.toBeChecked();

  // Opening it to everyone is saved at once.
  const access = nextRequest(page, 'PUT', '/api/v1/platform/bots/emp-purchase');
  await page.getByRole('radio', { name: /All employees/ }).click();
  expect(body(await access).adapter_config).toMatchObject({
    ...CONNECTION,
    employee_access: 'all',
  });
  await expect(roles).toHaveCount(0);
});

function debugRun(page: Page) {
  return page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname.startsWith(
        '/api/v1/agents/agent-own/debug',
      ),
  );
}

test('known workflow subscriptions remain visible while catalogs fail and recover independently of schedules', async ({
  page,
}) => {
  const binding = {
    kind: 'workflow',
    processor_uuid: 'wf-handoff',
    enabled: true,
  };
  const other = { processor_uuid: binding.processor_uuid, enabled: false };
  const bots = BOTS.map((b) =>
    b.uuid === 'emp-purchase'
      ? { ...b, plugin_processors: [other, binding] }
      : b,
  );
  await open(page, '/home', {
    bots,
    workflows: [
      {
        uuid: 'wf-handoff',
        name: 'Shift handoff',
        event_patterns: ['message.received'],
      },
      { uuid: 'wf-next', name: 'Receipt alert', event_patterns: [] },
    ],
  });
  let fail = true,
    release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/api/v1/workflows', async (r) => {
    await held;
    if (fail) return r.fulfill({ status: 503, json: { code: 503 } });
    return r.fallback();
  });
  await page.route('**/api/v1/schedules', (r) =>
    r.fulfill({ status: 503, json: { code: 503 } }),
  );
  await page.goto('/home/digital-employees?id=emp-purchase&section=triggers');
  const section = page.getByTestId('employee-workflow-listeners');
  const toggle = section.getByRole('switch', {
    name: 'Turn wf-handoff on or off',
  });
  try {
    await expect(toggle).toBeChecked();
    await expect(section.getByRole('status')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Add event trigger' }),
    ).toBeEnabled();
  } finally {
    release();
  }
  const notice = section.getByRole('alert');
  await expect(notice).toBeVisible();
  await expect(
    section.getByRole('button', { name: 'Add a workflow' }),
  ).toHaveCount(0);
  const update = nextRequest(page, 'PUT', '/api/v1/platform/bots/emp-purchase');
  await toggle.click();
  expect(body(await update).plugin_processors).toEqual([
    other,
    { ...binding, enabled: false },
  ]);
  await expect(toggle).not.toBeChecked();
  fail = false;
  await notice.getByRole('button', { name: 'Retry' }).click();
  await expect(
    section.getByRole('switch', { name: 'Turn Shift handoff on or off' }),
  ).not.toBeChecked();
  await expect(notice).toHaveCount(0);
  await section.getByRole('button', { name: 'Add a workflow' }).click();
  await expect(
    page.getByRole('option', { name: /Receipt alert/ }),
  ).toBeVisible();
  await expect(page.getByRole('option', { name: /Shift handoff/ })).toHaveCount(
    0,
  );
});
test('a read-only employee viewer sees subscribed workflow IDs during a catalog outage', async ({
  page,
}) => {
  const binding = {
    kind: 'workflow',
    processor_uuid: 'wf-retained',
    enabled: false,
  };
  await open(page, '/home', {
    bots: BOTS.filter((b) => b.uuid === 'emp-purchase').map((b) => ({
      ...b,
      enable: false,
      plugin_processors: [binding],
    })),
    workspaces: [
      {
        ...makeWorkspaceEntry('workflow-viewer', 'Read only', 'local'),
        permissions: ['workspace.view', 'resource.view'],
      },
    ],
  });
  await page.route('**/api/v1/workflows', (r) =>
    r.fulfill({ status: 503, json: { code: 503 } }),
  );
  await page.goto('/home/digital-employees?id=emp-purchase&section=triggers');
  const section = page.getByTestId('employee-workflow-listeners');
  await expect(section.getByRole('alert')).toBeVisible();
  const toggle = section.getByRole('switch', { name: /wf-retained/ });
  await expect(section.getByText('Channel disabled')).toBeVisible();
  await expect(section.getByRole('combobox')).toHaveCount(0);
  await expect(toggle).toBeDisabled();
  await expect(toggle).not.toBeChecked();
  await expect(
    section.getByRole('button', { name: 'Remove wf-retained' }),
  ).toBeDisabled();
  await expect(
    section.getByRole('button', { name: 'Add a workflow' }),
  ).toHaveCount(0);
});
test('switching listener channels keeps the catalog and refreshes names on demand', async ({
  page,
}) => {
  const sub = { kind: 'workflow', processor_uuid: 'wf-a', enabled: true };
  await page.setViewportSize({ width: 320, height: 740 });
  await open(page, '/home', {
    bots: BOTS.map((b) =>
      b.uuid === 'bot-chat'
        ? {
            ...b,
            enable: false,
            plugin_processors: [
              { ...sub, enabled: false },
              { ...sub, processor_uuid: 'old-id' },
              { processor_uuid: 'plugin', enabled: true },
            ],
          }
        : b.uuid === 'emp-purchase'
          ? { ...b, plugin_processors: [sub] }
          : b,
    ),
  });
  let fail = false;
  let calls = 0,
    name = 'Original workflow';
  await page.route('**/api/v1/workflows', (r) => {
    calls++;
    if (fail) return r.fulfill({ status: 503, json: { code: 503 } });
    return r.fulfill({
      json: {
        code: 0,
        data: { workflows: [{ uuid: 'wf-a', name, event_patterns: [] }] },
      },
    });
  });
  await page.goto('/home/digital-employees?id=emp-purchase&section=triggers');
  const section = page.getByTestId('employee-workflow-listeners');
  const workflow = section.getByRole('switch', {
    name: 'Turn Original workflow on or off',
  });
  await expect(workflow).toBeChecked();
  const before = calls;
  const source = section.getByRole('combobox');
  await source.click();
  await page
    .getByRole('option', {
      name: /Chat Bot.*Channel disabled.*Subscriptions: 2/,
    })
    .click();
  await expect(source.getByText('Channel disabled')).toBeVisible();
  await expect(source.getByText('Subscriptions: 2')).toBeInViewport();
  await expect(workflow).not.toBeChecked();
  expect(calls).toBe(before);
  name = 'Renamed workflow';
  const refresh = section.getByRole('button', { name: 'Refresh', exact: true });
  fail = true;
  await refresh.focus();
  await refresh.press('Enter');
  const retry = section.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeFocused();
  await expect(
    section.getByRole('switch', { name: 'Turn old-id on or off', exact: true }),
  ).toBeChecked();
  await expect(workflow).not.toBeChecked();
  fail = false;
  await retry.press('Enter');
  await expect(
    section.getByRole('switch', { name: 'Turn Renamed workflow on or off' }),
  ).not.toBeChecked();
  await expect(refresh).toBeFocused();
  expect(calls).toBe(before + 2);
  const detail = {
    uuid: 'wf-a',
    name,
    graph: { nodes: [], edges: [] },
    timezone: 'UTC',
    is_enabled: true,
  };
  await page.route('**/wf-a/versions', (r) =>
    r.fulfill({ json: { code: 0, data: { versions: [] } } }),
  );
  await page.route('**/api/v1/workflows/wf-a', (r) =>
    r.fulfill({ json: { code: 0, data: { workflow: detail, issues: [] } } }),
  );
  await section.getByRole('button', { name: 'Edit Renamed workflow' }).click();
  const back = page
    .getByRole('button', { name: 'Purchase Helper', exact: true })
    .first();
  await expect(
    page.getByRole('heading', { name: 'Renamed workflow', exact: true }),
  ).toBeVisible();
  await back.click();
  await expect(source).toContainText('Chat Bot');
  await expect(
    section.getByRole('switch', { name: 'Turn Renamed workflow on or off' }),
  ).not.toBeChecked();
  await page.reload();
  await expect(source).toContainText('Chat Bot');
  await expect(
    section.getByRole('switch', { name: 'Turn Renamed workflow on or off' }),
  ).not.toBeChecked();
  const afterReload = calls;
  await source.click();
  await page
    .getByRole('option', { name: /Purchase Helper.*Subscriptions: 1/ })
    .click();
  await expect(
    section.getByRole('switch', { name: 'Turn Renamed workflow on or off' }),
  ).toBeChecked();
  expect(calls).toBe(afterReload);
  await expect
    .poll(() => new URL(page.url()).searchParams.has('listenerChannel'))
    .toBe(false);
});
test('manages a workflow subscription on one employee channel', async ({
  page,
}) => {
  const name = 'Shift handoff';
  const workflow = {
    uuid: 'wf-handoff',
    name,
    is_enabled: true,
    event_patterns: ['message.received'],
  };
  const existing = { processor_uuid: 'other-listener', enabled: false };
  const bots = BOTS.map((bot) =>
    bot.uuid === 'bot-chat' ? { ...bot, plugin_processors: [existing] } : bot,
  );
  await open(page, '/home/digital-employees?id=emp-purchase&section=triggers', {
    bots,
    workflows: [workflow],
  });
  const section = page.getByTestId('employee-workflow-listeners');
  await section.getByRole('combobox').click();
  await page.getByRole('option', { name: /Chat Bot/ }).click();
  await section.getByRole('button', { name: 'Add a workflow' }).click();
  const first = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
  await page.getByRole('option', { name: new RegExp(name) }).click();
  const entry = {
    processor_uuid: workflow.uuid,
    kind: 'workflow',
    enabled: true,
  };
  expect(body(await first)).toEqual({
    plugin_processors: [existing, entry],
    expected_plugin_processors: [existing],
  });
  const toggle = section.getByRole('switch', {
    name: `Turn ${name} on or off`,
  });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await expect(section.getByRole('combobox')).toContainText('Chat Bot');
  await expect(toggle).not.toBeChecked();
  const remove = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
  await section.getByRole('button', { name: `Remove ${name}` }).click();
  expect(body(await remove).plugin_processors).toEqual([existing]);
  await expect(toggle).toHaveCount(0);
  await expect(page).toHaveURL(/id=emp-purchase/);
});

test('an unavailable listener channel requires selecting an employee channel', async ({
  page,
}) => {
  await open(
    page,
    '/home/digital-employees?id=emp-purchase&section=triggers&listenerChannel=emp-repair',
    {
      bots: BOTS.filter((bot) => bot.uuid !== 'bot-chat'),
      workflows: [{ uuid: 'wf-option', name: 'Receiving', event_patterns: [] }],
    },
  );
  const section = page.getByTestId('employee-workflow-listeners');
  const source = section.getByRole('combobox');
  await expect(source).toContainText(
    'Choose a channel to view its subscriptions',
  );
  await expect(
    section.getByRole('button', { name: 'Add a workflow' }),
  ).toHaveCount(0);
  await source.click();
  await page.getByRole('option', { name: /Purchase Helper/ }).click();
  await expect(
    section.getByRole('button', { name: 'Add a workflow' }),
  ).toBeVisible();
  await expect
    .poll(() => new URL(page.url()).searchParams.has('listenerChannel'))
    .toBe(false);
});

test('the preview chats with the Agent and sends a starter prompt when clicked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/home/digital-employees?id=emp-purchase');

  const preview = page.getByRole('region', { name: 'Preview and debug' });
  const composer = preview.getByRole('textbox', { name: 'Message' });
  await expect(composer).toBeVisible({ timeout: 15_000 });
  // A chat, not the event debugger.
  await expect(preview.getByRole('combobox')).toHaveCount(0);

  const messages = preview.getByTestId('chat-preview-message');
  const starterRun = debugRun(page);
  await preview
    .getByRole('button', { name: 'Show open purchase orders.' })
    .click();
  const starter = body(await starterRun);
  expect(starter).toMatchObject({
    event_type: 'message.received',
    text: 'Show open purchase orders.',
    data: { text: 'Show open purchase orders.', user_id: 'debug-user' },
  });
  await expect(messages).toHaveText(['Show open purchase orders.']);
  await expect(preview.getByTestId('chat-preview-reply')).toHaveText(
    'Mock Agent response',
  );
  // Typing goes on in the composer after a starter is sent.
  await expect(composer).toBeFocused();

  // Shift+Enter starts a new line; Enter sends in the same conversation.
  await composer.fill('Which orders are late?');
  await composer.press('Shift+Enter');
  await composer.pressSequentially('Only this week.');
  const typedRun = debugRun(page);
  await composer.press('Enter');
  const typed = body(await typedRun);
  expect(typed.event_type).toBe('message.received');
  expect(typed.text).toBe('Which orders are late?\nOnly this week.');
  expect(typed.data.text).toBe('Which orders are late?\nOnly this week.');
  expect(typed.conversation_id).toBe(starter.conversation_id);
  await expect(messages).toHaveCount(2);
  await expect(composer).toHaveValue('');
  await expect(composer).toBeFocused();

  await preview.getByRole('button', { name: 'Clear conversation' }).click();
  await expect(messages).toHaveCount(0);
  const nextRun = debugRun(page);
  await preview
    .getByRole('button', { name: 'Show open purchase orders.' })
    .click();
  expect(body(await nextRun).conversation_id).not.toBe(starter.conversation_id);
});

test('the run log scrolls its runs inside the window', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/home/digital-employees?id=emp-purchase');
  const sampleRun = (index: number) => ({
    run_id: `run-${index}`,
    binding_id: 'route-agent-own-person',
    runner_id: RUNNER,
    status: 'completed',
    status_reason: 'stop',
    created_at: 1788000000 - index * 60,
    metadata: {
      event_type: 'message.received',
      input: { text: `Sample task ${index}` },
    },
  });
  await page.route('**/api/v1/agents/agent-own/runs**', (route) => {
    const list = new URL(route.request().url()).pathname.endsWith('/runs');
    return route.fulfill({
      json: {
        code: 0,
        data: {
          ...(list
            ? {
                items: Array.from({ length: 60 }, (_, index) =>
                  sampleRun(index),
                ),
                total: 60,
              }
            : { run: sampleRun(0), items: [] }),
          has_more: false,
          next_cursor: null,
        },
      },
    });
  });

  await page.getByRole('tab', { name: 'Run logs', exact: true }).click();
  const card = page.getByRole('region', { name: 'Run logs', exact: true });
  // Its own runs and sessions are the underlined tabs under the page's two.
  await expect(card.getByRole('tablist')).toHaveAttribute(
    'data-variant',
    'line',
  );
  const log = card.getByTestId('agent-monitoring');
  await expect(
    log.getByRole('button').filter({ hasText: 'Sample task 59' }),
  ).toBeAttached({ timeout: 15_000 });

  const sizes = await log.evaluate((element) => {
    const list = element.querySelector('[data-slot="list-detail-list"] > div')!;
    const card = element.closest('[data-slot="card"]')!;
    return {
      listHeight: list.clientHeight,
      listContent: list.scrollHeight,
      listBottom: list.getBoundingClientRect().bottom,
      cardHeight: card.clientHeight,
      cardContent: card.scrollHeight,
      cardBottom: card.getBoundingClientRect().bottom,
    };
  });
  // The list scrolls its 60 runs; the card around it does not.
  expect(sizes.listContent).toBeGreaterThan(sizes.listHeight * 2);
  expect(sizes.listBottom).toBeLessThanOrEqual(sizes.cardBottom);
  expect(sizes.cardContent).toBeLessThanOrEqual(sizes.cardHeight + 1);
  expect(sizes.cardBottom).toBeLessThanOrEqual(900);
});

test.describe('deleting a digital employee', () => {
  const solo = bizBot('emp-solo', 'Shift Planner', routes('agent-solo'));
  const soloAgent = agent('agent-solo', 'Shift Agent', 'You plan shifts.');

  test('also deletes an Agent only it uses, when asked', async ({ page }) => {
    await open(page, '/home/digital-employees', {
      bots: [solo],
      agents: [soloAgent],
    });
    const dialog = await openDelete(page, 'emp-solo', 'Shift Planner');
    const withAgent = dialog.getByRole('checkbox', {
      name: /Also delete its own settings/,
    });
    await expect(withAgent).toBeChecked();

    const deleteBot = nextRequest(
      page,
      'DELETE',
      '/api/v1/platform/bots/emp-solo',
    );
    const deleteAgent = nextRequest(
      page,
      'DELETE',
      '/api/v1/agents/agent-solo',
    );
    await dialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await deleteBot;
    await deleteAgent;
    await expect(page).toHaveURL(/\/home\/digital-employees$/);
    await expect(page.getByText('No items')).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
  });

  test('deletes its channels first unless unchecked, then its Agent and the tasks using them', async ({
    page,
  }) => {
    await open(page, '/home/digital-employees', {
      schedules: [...SCHEDULES, CHANNEL_SCHEDULE],
    });
    const dialog = await openDelete(page, 'emp-purchase', 'Purchase Helper');
    const withChannels = dialog.getByRole('checkbox', {
      name: /Also delete its channels \(1\)/,
    });
    await expect(withChannels).toBeChecked();
    await expect(dialog).toContainText('Chat Bot');
    const withAgent = dialog.getByRole('checkbox', {
      name: /Also delete its own settings/,
    });
    await expect(withAgent).toBeChecked();
    const tasks = dialog.getByTestId('delete-schedules').getByRole('listitem');
    await expect(tasks).toHaveText([
      'Weekly purchase report',
      'Morning order reminder',
    ]);

    // Kept channels still route to the Agent, so it has to stay, and so do
    // the tasks.
    await withChannels.uncheck();
    await expect(withAgent).toHaveCount(0);
    await expect(dialog).toContainText(
      'Its settings are kept because other bots still route to them.',
    );
    await expect(dialog.getByTestId('delete-schedules')).toHaveCount(0);
    await withChannels.check();
    await expect(withAgent).toBeChecked();

    const deletes = recordRequests(page, 'DELETE');
    const deleteAgent = nextRequest(page, 'DELETE', '/api/v1/agents/agent-own');
    await dialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await deleteAgent;
    expect(deletes).toEqual([
      '/api/v1/schedules/sched-purchase',
      '/api/v1/schedules/sched-chat',
      '/api/v1/platform/bots/bot-chat',
      '/api/v1/platform/bots/emp-purchase',
      '/api/v1/agents/agent-own',
    ]);
  });

  test('keeps the Agent when a task using it cannot be deleted', async ({
    page,
  }) => {
    await open(page, '/home/digital-employees');
    await page.route('**/api/v1/schedules/sched-purchase', (route) =>
      route.request().method() === 'DELETE'
        ? route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ code: -1, msg: 'Busy.', data: null }),
          })
        : route.fallback(),
    );
    const dialog = await openDelete(page, 'emp-purchase', 'Purchase Helper');
    await expect(
      dialog.getByTestId('delete-schedules').getByRole('listitem'),
    ).toHaveText(['Weekly purchase report']);

    const deletes = recordRequests(page, 'DELETE');
    const deleteBot = nextRequest(
      page,
      'DELETE',
      '/api/v1/platform/bots/emp-purchase',
    );
    await dialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await deleteBot;
    await expect(
      page.getByText(
        'Some scheduled tasks could not be deleted, so what they use was kept',
      ),
    ).toBeVisible();
    await expect(page.getByText('"Weekly purchase report"')).toBeVisible();
    expect(deletes).toEqual([
      '/api/v1/schedules/sched-purchase',
      '/api/v1/platform/bots/bot-chat',
      '/api/v1/platform/bots/emp-purchase',
    ]);
  });

  test('keeps an Agent other bots use and never offers to delete it or its channels', async ({
    page,
  }) => {
    // With shared settings this channel may answer for Quality Inspector too.
    await open(page, '/home/digital-employees', {
      bots: [
        ...BOTS,
        chatBot('bot-repair', 'Repair Bot', [
          { ...routes('agent-shared')[0], id: 'route-repair-bot' },
        ]),
      ],
    });
    const dialog = await openDelete(page, 'emp-repair', 'Equipment Repair');
    await expect(dialog).toContainText(
      'Its settings are kept because "Quality Inspector" still use them.',
    );
    await expect(dialog).toContainText(
      'Its channels (1) are kept: with shared settings they may answer for the other digital employees too.',
    );
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog.getByTestId('delete-schedules')).toHaveCount(0);

    const deletes = recordRequests(page, 'DELETE');
    const deleteBot = nextRequest(
      page,
      'DELETE',
      '/api/v1/platform/bots/emp-repair',
    );
    await dialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await deleteBot;
    await expect(dialog).toHaveCount(0);
    expect(deletes).toEqual(['/api/v1/platform/bots/emp-repair']);
  });

  test('keeps a channel that also works for another digital employee, and so its Agent', async ({
    page,
  }) => {
    await open(page, '/home/digital-employees', {
      bots: BOTS_WITH_BUSY_CHANNEL,
    });
    const dialog = await openDelete(page, 'emp-purchase', 'Purchase Helper');
    await expect(dialog.getByTestId('delete-keeps-busy-channels')).toHaveText(
      '"Chat Bot" also work for something else (other routes, plugins or schedules) and are kept.',
    );
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog).toContainText(
      'Its settings are kept because other bots still route to them.',
    );
    await expect(dialog.getByTestId('delete-schedules')).toHaveCount(0);

    const deletes = recordRequests(page, 'DELETE');
    const deleteBot = nextRequest(
      page,
      'DELETE',
      '/api/v1/platform/bots/emp-purchase',
    );
    await dialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await deleteBot;
    await expect(dialog).toHaveCount(0);
    expect(deletes).toEqual(['/api/v1/platform/bots/emp-purchase']);
  });

  test('keeps a Chat even when only it uses one', async ({ page }) => {
    await open(page, '/home/digital-employees', {
      bots: [bizBot('emp-chat', 'Shift Chat', routes('chat-own', 'pipeline'))],
      agents: [chat('chat-own', 'Shift Chat', 'You answer shift questions.')],
    });
    const dialog = await openDelete(page, 'emp-chat', 'Shift Chat');
    await expect(dialog).toContainText('The Chat it uses is kept.');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);

    const deletes = recordRequests(page, 'DELETE');
    const deleteBot = nextRequest(
      page,
      'DELETE',
      '/api/v1/platform/bots/emp-chat',
    );
    await dialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await deleteBot;
    await expect(dialog).toHaveCount(0);
    expect(deletes).toEqual(['/api/v1/platform/bots/emp-chat']);
  });

  test('says so when the backend refuses to delete the Agent', async ({
    page,
  }) => {
    await open(page, '/home/digital-employees', {
      bots: [solo],
      agents: [soloAgent],
    });
    await page.route('**/api/v1/agents/agent-solo', (route) =>
      route.request().method() === 'DELETE'
        ? route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'processor_in_use',
              msg: 'The processor is still referenced.',
              data: null,
            }),
          })
        : route.fallback(),
    );
    const dialog = await openDelete(page, 'emp-solo', 'Shift Planner');
    await dialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(
      page.getByText(
        'The digital employee was deleted, but its settings could not be deleted.',
      ),
    ).toBeVisible();
    await expect(
      page.getByText('The processor is still referenced.'),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });
});

test('duplicating a digital employee copies its Agent but none of its channels', async ({
  page,
}) => {
  const workflowRoute = { ...CHAT_JOIN, target_type: 'workflow' };
  await open(page, '/home/digital-employees?id=emp-purchase', {
    bots: BOTS.map((bot) =>
      bot.uuid === 'emp-purchase'
        ? {
            ...bot,
            event_bindings: [...routes('agent-own'), workflowRoute],
          }
        : bot,
    ),
    workflows: [{ uuid: 'agent-own', name: 'Warehouse intake' }],
  });
  const botPosts = recordRequests(page, 'POST');
  const agentRequest = nextRequest(page, 'POST', '/api/v1/agents');
  const botRequest = nextRequest(page, 'POST', '/api/v1/platform/bots');
  await pageMenu(page, 'Duplicate');

  const copiedAgent = body(await agentRequest);
  expect(copiedAgent).toMatchObject({
    kind: 'agent',
    name: 'Purchase Helper (copy)',
    config: AGENTS[1].config,
  });
  const copiedBot = body(await botRequest);
  const { id: _routeId, ...route } = routes('agent-own')[0];
  expect(_routeId).toBeTruthy();
  expect(copiedBot).toMatchObject({
    name: 'Purchase Helper (copy)',
    adapter: 'bizsystem',
    adapter_config: BOTS[2].adapter_config,
    event_bindings: [
      { ...route, target_uuid: 'pipeline-1' },
      {
        target_type: 'workflow',
        target_uuid: 'agent-own',
        event_pattern: CHAT_JOIN.event_pattern,
      },
    ],
  });
  expect(copiedBot.event_bindings[0].id).toBeUndefined();
  await expect(page).toHaveURL(/\/home\/digital-employees\?id=bot-1/);
  expect(
    botPosts.filter((path) => path === '/api/v1/platform/bots'),
  ).toHaveLength(1);
});

test('a rejected employee copy reports the failure and removes only the copied processor', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase');
  const deletes = recordRequests(page, 'DELETE');
  await page.route('**/api/v1/platform/bots', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 503,
          json: { code: 'unavailable', msg: 'Copy unavailable' },
        })
      : route.fallback(),
  );
  await pageMenu(page, 'Duplicate');
  await expect(
    page.getByText('Could not duplicate the digital employee', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Copy unavailable', { exact: true }),
  ).toBeVisible();
  expect(deletes).toEqual(['/api/v1/agents/pipeline-1']);
  await expect(
    page.getByRole('heading', { name: 'Purchase Helper', level: 1 }),
  ).toBeVisible();
});

test('a Chat-bound digital employee copies its Chat and saves only the AI section', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-chat-a', {
    bots: [
      bizBot('emp-chat-a', 'Shift Chat A', routes('chat-shared', 'pipeline')),
      bizBot('emp-chat-b', 'Shift Chat B', routes('chat-shared', 'pipeline')),
    ],
    agents: [chat('chat-shared', 'Shift Chat', 'You answer shift questions.')],
  });

  const banner = page.getByTestId('digital-employee-shared-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  const copyRequest = nextRequest(
    page,
    'POST',
    '/api/v1/pipelines/chat-shared/copy',
  );
  const renameRequest = nextRequest(page, 'PUT', '/api/v1/agents/pipeline-1');
  const rebindRequest = nextRequest(
    page,
    'PUT',
    '/api/v1/platform/bots/emp-chat-a',
  );
  await banner.getByRole('button', { name: 'Make its own copy' }).click();
  await copyRequest;
  expect(body(await renameRequest)).toEqual({ name: 'Shift Chat A' });
  expect(body(await rebindRequest).event_bindings).toEqual([
    {
      ...routes('chat-shared', 'pipeline')[0],
      target_uuid: 'pipeline-1',
    },
  ]);
  await expect(banner).toHaveCount(0);

  const prompt = page.getByTestId('digital-employee-prompt');
  await expect(prompt).toHaveValue('You answer shift questions.');
  await prompt.fill('You answer questions about shifts and overtime.');
  const saveRequest = nextRequest(page, 'PUT', '/api/v1/agents/pipeline-1');
  await saveButton(page).click();
  const saved = body(await saveRequest);
  // A Chat's update merges sections, so the other sections are not sent.
  expect(Object.keys(saved)).toEqual(['config']);
  expect(Object.keys(saved.config)).toEqual(['ai']);
  expect(saved.config.ai.runner_config[RUNNER].prompt).toEqual([
    {
      role: 'system',
      content: 'You answer questions about shifts and overtime.',
    },
  ]);
});

test('a digital employee routed nowhere gets its own Agent', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-empty', {
    bots: [bizBot('emp-empty', 'Empty Helper', [])],
    agents: [],
  });
  const banner = page.getByTestId('digital-employee-no-processor');
  await expect(banner).toBeVisible({ timeout: 15_000 });

  const agentRequest = nextRequest(page, 'POST', '/api/v1/agents');
  const bindRequest = nextRequest(
    page,
    'PUT',
    '/api/v1/platform/bots/emp-empty',
  );
  await banner.getByRole('button', { name: 'Create its own settings' }).click();
  const created = body(await agentRequest);
  expect(created).toMatchObject({ kind: 'agent', name: 'Empty Helper' });
  expect(created.config.runner_config[RUNNER].prompt[0].content).toContain(
    'only that you are Empty Helper',
  );
  const bindings = body(await bindRequest).event_bindings;
  expect(bindings).toHaveLength(2);
  for (const binding of bindings)
    expect(binding).toMatchObject({
      event_pattern: 'message.received',
      target_type: 'agent',
      target_uuid: 'pipeline-1',
    });
  expect(
    bindings.map((binding: { filters: unknown }) => binding.filters),
  ).toEqual([
    [{ field: 'chat_type', operator: 'eq', value: 'person' }],
    [
      { field: 'chat_type', operator: 'eq', value: 'group' },
      { field: 'is_at_bot', operator: 'eq', value: true },
    ],
  ]);
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId('digital-employee-prompt')).toHaveValue(
    /only that you are Empty Helper/,
  );
});

test('waits for an uploaded avatar before creating an employee', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?action=create');
  const form = page.getByRole('dialog', { name: 'New digital employee' });
  const name = form.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Shift Planner');
  const submit = form.getByRole('button', { name: 'Create', exact: true });
  await expect(submit).toBeEnabled();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/files/images', async (route) => {
    await held;
    await route.fulfill({ json: { code: 0, data: { file_key: 'shift.png' } } });
  });
  const creates = recordRequests(page, 'POST');
  try {
    await form.locator('input[type=file]').setInputFiles({
      name: 'shift.png',
      mimeType: 'image/png',
      buffer: Buffer.from('mock upload'),
    });
    await expect(submit).toBeDisabled();
    await name.press('Enter');
    expect(creates).not.toContain('/api/v1/platform/bots/_/digital-employees');
  } finally {
    release();
  }
  await expect(submit).toBeEnabled();
  const request = nextRequest(
    page,
    'POST',
    '/api/v1/platform/bots/_/digital-employees',
  );
  await submit.click();
  expect(body(await request).adapter_config.workbench_avatar).toBe(
    'image:shift.png',
  );
  await expect(
    page.getByRole('heading', { name: 'Shift Planner', level: 1 }),
  ).toBeVisible();
});

test('a rejected employee creation keeps the form open without a client-side rollback', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?action=create');
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/platform/bots/_/digital-employees',
    async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await pending;
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          code: -1,
          msg: 'The bot service is unavailable.',
          data: null,
        }),
      });
    },
  );
  const dialog = page.getByRole('dialog', { name: 'New digital employee' });
  await dialog.getByLabel('Name').fill('Line Planner', { timeout: 15_000 });
  const description = dialog.getByLabel('One-line description');
  const identity = dialog.getByLabel('Identity');
  await description.fill('Plans production lines.');
  await identity.fill('Plan maintenance for the next shift.');
  const deletions = recordRequests(page, 'DELETE');
  const submit = dialog.getByRole('button', { name: 'Create', exact: true });
  await submit.click();
  try {
    await expect(submit).toBeDisabled();
    await expect(description).not.toBeEditable();
  } finally {
    release();
  }

  await expect(
    page.getByText('Could not create the digital employee'),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(deletions).toEqual([]);
  await expect(page).toHaveURL(/action=create/);
  await expect(description).toBeEditable();
  await expect(description).toHaveValue('Plans production lines.');
  await expect(identity).toHaveValue('Plan maintenance for the next shift.');
  await page.unroute('**/api/v1/platform/bots/_/digital-employees');
  await dialog.getByLabel('Name').fill('Shift Planner');
  await submit.click();
  await expect(
    page.getByRole('heading', { name: 'Shift Planner', level: 1 }),
  ).toBeVisible();
});

for (const viewport of [
  { width: 320, height: 320 },
  { width: 667, height: 375 },
]) {
  test(`starts employee creation at the name on a ${viewport.width}x${viewport.height} screen`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await open(page, '/home/digital-employees?action=create');
    const dialog = page.getByRole('dialog', { name: 'New digital employee' });
    const name = dialog.getByRole('textbox', { name: 'Name', exact: true });
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport({ ratio: 1 });
    const form = dialog.locator('form');
    const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
    const create = dialog.getByRole('button', { name: 'Create', exact: true });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(create).toBeInViewport({ ratio: 1 });
    expect(
      await cancel.evaluate(
        (button) => (button as HTMLButtonElement).offsetTop,
      ),
    ).toBe(
      await create.evaluate(
        (button) => (button as HTMLButtonElement).offsetTop,
      ),
    );
    const avatar = form.getByRole('button', {
      name: 'Upload image',
      exact: true,
    });
    await avatar.scrollIntoViewIfNeeded();
    await expect(avatar).toBeInViewport({ ratio: 1 });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    const preset = form.locator('button[aria-pressed="false"]').last();
    const label = await preset.getAttribute('aria-label');
    await preset.click();
    await expect(
      form.getByRole('button', { name: label!, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await cancel.click();
    await expect(dialog).toHaveCount(0);
  });
}

test('submitting a cleared inherited public key reopens and focuses the connection field', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?action=create');
  const dialog = page.getByRole('dialog', { name: 'New digital employee' });
  await dialog
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('Line Planner');
  const edit = dialog.getByRole('button', { name: 'Edit', exact: true });
  await edit.click();
  const key = dialog.getByRole('textbox', {
    name: 'jwt_public_key',
    exact: true,
  });
  await key.fill('');
  await edit.click();
  await expect(key).toHaveCount(0);
  const creates = recordRequests(page, 'POST');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(key).toBeFocused();
  await expect(key).toHaveAttribute('aria-invalid', 'true');
  expect(creates).toEqual([]);
});

test('the first digital employee asks for the connection, with its defaults', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?action=create', {
    bots: [],
    agents: [],
  });
  const dialog = page.getByRole('dialog', { name: 'New digital employee' });
  await expect(
    dialog.getByTestId('digital-employee-connection-source'),
  ).toHaveText("Enter how your business system signs its users' tokens.", {
    timeout: 15_000,
  });
  // The adapter's defaults show once its settings are loaded.
  const field = (name: string) =>
    dialog.getByRole('textbox', { name, exact: true });
  await expect(field('user_id_claim')).toHaveValue('sub');
  await expect(field('user_name_claim')).toHaveValue('name');

  const create = dialog.getByRole('button', { name: 'Create', exact: true });
  const posts = recordRequests(page, 'POST');
  await create.click();
  await expect(field('Name')).toBeFocused();
  await field('Name').fill('Line Planner');
  await create.click();
  await expect(dialog.getByText('Enter the token public key.')).toBeVisible();
  await expect(field('jwt_public_key')).toHaveAttribute('aria-invalid', 'true');
  await expect(field('jwt_public_key')).toBeFocused();
  expect(posts).toEqual([]);

  await field('jwt_public_key').fill(PUBLIC_KEY);
  await expect(dialog.getByText('Enter the token public key.')).toHaveCount(0);
  const botRequest = nextRequest(
    page,
    'POST',
    '/api/v1/platform/bots/_/digital-employees',
  );
  await create.click();
  expect(body(await botRequest).adapter_config).toMatchObject({
    jwt_public_key: PUBLIC_KEY,
    jwt_issuer: '',
    jwt_audience: '',
    user_id_claim: 'sub',
    user_name_claim: 'name',
  });
});

test('a member without manage rights reads the page and can still preview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/home/digital-employees?id=emp-purchase', {
    workspaces: [
      {
        ...makeWorkspaceEntry('workspace-viewer', 'Viewer Workspace', 'local'),
        permissions: ['resource.view', 'runtime.operate', 'workspace.view'],
      },
    ],
  });

  const prompt = page.getByTestId('digital-employee-prompt');
  await expect(prompt).toBeDisabled({ timeout: 15_000 });
  await expect(saveButton(page)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'More actions', exact: true }),
  ).toHaveCount(0);
  const masked = page
    .getByTestId('digital-employee-masked')
    .filter({ visible: true });
  await expect(masked).toHaveText('Viewing this needs the manage permission.');
  await expect(page.getByText('Uncategorized')).toHaveCount(0);

  // Sections still open to be read.
  const tools = page.locator('[data-policy-setting="tools"] > button');
  await tools.click();
  await expect(tools).toHaveAttribute('data-state', 'open');
  await expect(
    page.getByRole('button', { name: 'Manage tools' }),
  ).toBeVisible();

  const preview = page.getByRole('region', { name: 'Preview and debug' });
  const composer = preview.getByRole('textbox', { name: 'Message' });
  await expect(composer).toBeEnabled();
  const run = debugRun(page);
  await composer.fill('Hello');
  await composer.press('Enter');
  expect(body(await run).text).toBe('Hello');

  await page.getByRole('tab', { name: 'Access', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Manage employee roles' }),
  ).toHaveCount(0);

  // Channels are listed, without the controls to change them.
  await page.getByRole('tab', { name: 'Channels' }).click();
  await expect(page.getByTestId('channel-row')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Add channel' })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('switch', { name: 'Enable Chat Bot' }),
  ).toBeDisabled();

  await page.getByRole('tab', { name: 'Workbench connection' }).click();
  await expect(masked).toHaveText('Viewing this needs the manage permission.');
  await expect(page.getByText('jwt_issuer', { exact: true })).toHaveCount(0);
});

test('saving the connection sends the whole adapter config', async ({
  page,
}) => {
  await open(
    page,
    '/home/digital-employees?id=emp-purchase&section=connection',
  );
  // The field labels are not tied to their inputs; each input follows it.
  const issuer = page
    .getByText('jwt_issuer', { exact: true })
    .locator('xpath=following::input[1]');
  await expect(issuer).toHaveValue('demo-mes', { timeout: 15_000 });
  await issuer.fill('demo-mes-2');

  const saveRequest = nextRequest(
    page,
    'PUT',
    '/api/v1/platform/bots/emp-purchase',
  );
  await saveButton(page).click();
  const saved = body(await saveRequest);
  expect(saved.adapter_config).toMatchObject({
    ...BOTS[2].adapter_config,
    jwt_issuer: 'demo-mes-2',
  });
  await expect(saveButton(page)).toBeDisabled();
});

test('creating its own settings points discarded message routes at the new Agent', async ({
  page,
}) => {
  const discarded = [
    {
      ...routes('unused')[0],
      id: 'route-off-person',
      target_type: 'discard',
      target_uuid: '',
      policy: { trigger: { prefixes: ['!'] } },
    },
    {
      id: 'route-off-group',
      event_pattern: 'message.received',
      target_type: 'discard',
      target_uuid: '',
      filters: [
        { field: 'chat_type', operator: 'eq', value: 'group' },
        { field: 'is_at_bot', operator: 'eq', value: true },
      ],
      priority: 0,
      enabled: true,
    },
  ];
  await open(page, '/home/digital-employees?id=emp-off', {
    bots: [
      {
        ...bizBot('emp-off', 'Paused Helper', []),
        event_bindings: discarded,
      },
    ],
    agents: [],
  });
  const banner = page.getByTestId('digital-employee-no-processor');
  await expect(banner).toBeVisible({ timeout: 15_000 });

  const bindRequest = nextRequest(page, 'PUT', '/api/v1/platform/bots/emp-off');
  await banner.getByRole('button', { name: 'Create its own settings' }).click();
  // The same two routes, ids and policies kept, now lead to the new Agent.
  expect(body(await bindRequest).event_bindings).toEqual(
    discarded.map((route) => ({
      ...route,
      target_type: 'agent',
      target_uuid: 'pipeline-1',
    })),
  );
  await expect(banner).toHaveCount(0);
});

test.describe('channels', () => {
  function channelRow(page: Page, name: string) {
    return page.getByTestId('channel-row').filter({ hasText: name });
  }

  test('retries channel options without losing employee edits', async ({
    page,
  }) => {
    await open(page, '/home');
    let failed = true;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/platform/adapters', async (route) => {
      await held;
      return failed
        ? route.fulfill({ status: 503, json: { code: 503 } })
        : route.fallback();
    });
    await page.goto('/home/digital-employees?id=emp-purchase');
    const failure = page
      .getByRole('alert')
      .filter({ hasText: 'Could not load channel configuration options' });
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Loading channel configuration options…' }),
    ).toBeVisible();
    const prompt = page.getByTestId('digital-employee-prompt');
    await prompt.fill('Retain after channel retry');
    await page.getByRole('tab', { name: 'Channels', exact: true }).click();
    await expect(page.getByTestId('channel-row')).toHaveCount(2);
    await expect(channelRow(page, 'Chat Bot')).toContainText(
      'Required settings have not been checked.',
    );
    release();
    await expect(failure).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Connect an existing channel' }),
    ).toBeEnabled();
    await expect(
      page.getByRole('button', { name: 'Add channel', exact: true }),
    ).toBeDisabled();
    await page.getByRole('tab', { name: 'Triggers', exact: true }).click();
    const addEvent = page.getByRole('button', {
      name: 'Add event trigger',
      exact: true,
    });
    await expect(addEvent).toBeDisabled();
    const gets = recordRequests(page, 'GET');
    await failure.getByRole('button', { name: 'Retry' }).click();
    await expect(failure.getByRole('button', { name: 'Retry' })).toBeEnabled();
    failed = false;
    await failure.getByRole('button', { name: 'Retry' }).click();
    await expect(failure).toHaveCount(0);
    await expect(addEvent).toBeEnabled();
    expect(
      gets.filter((path) => path === '/api/v1/platform/adapters'),
    ).toHaveLength(2);
    expect(gets).not.toContain('/api/v1/platform/bots/emp-purchase');
    await page.getByRole('tab', { name: 'Design', exact: true }).click();
    await expect(prompt).toHaveValue('Retain after channel retry');
  });

  for (const outcome of ['ready', 'failed'] as const)
    test(`edits an existing channel while waiting for the adapter list (${outcome})`, async ({
      page,
    }) => {
      await open(page, '/home');
      const endpoint = '**/api/v1/platform/adapters';
      let hold = false,
        release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(endpoint, async (route) => {
        if (hold) {
          await pending;
          if (outcome === 'ready') return route.fallback();
        }
        return route.fulfill({ status: 503, json: { code: 503 } });
      });
      await page.goto(
        '/home/digital-employees?id=emp-purchase&section=channels',
      );
      hold = true;
      await channelRow(page, 'Chat Bot')
        .getByRole('button', { name: 'Settings', exact: true })
        .click();
      const form = page.locator('#bot-form'),
        alert = form
          .getByRole('alert')
          .filter({ hasText: 'Could not load channel configuration options' });
      await expect(
        form
          .getByRole('status')
          .filter({ hasText: 'Loading channel configuration options…' }),
      ).toBeVisible();
      const picker = form
        .locator('[data-guide="bot-adapter"]')
        .getByRole('combobox')
        .first();
      await expect(picker).toBeDisabled();
      const appId = form.getByRole('textbox', { name: 'App ID', exact: true });
      await form
        .locator('label')
        .filter({ hasText: /^App ID/ })
        .click();
      await expect(appId).toBeFocused();
      await appId.press('ControlOrMeta+a');
      await page.keyboard.type('channel-draft');
      release();
      if (outcome === 'failed') {
        await expect(alert).toBeVisible();
        await page.unroute(endpoint);
        await alert.getByRole('button', { name: 'Retry' }).click();
      }
      await expect(picker).toBeEnabled();
      await expect(appId).toHaveValue('channel-draft');
    });

  test('an incomplete channel names the missing platform fields', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
      {
        bots: BOTS.map((bot) =>
          bot.uuid === 'bot-chat' ? { ...bot, adapter_config: {} } : bot,
        ),
      },
    );
    const row = channelRow(page, 'Chat Bot');
    await expect(row).toContainText('Required fields: App ID');
    await expect(row).not.toContainText('Callback URL');
    await expect(row).not.toContainText('Use webhook');
  });

  test('the business system comes first, then the bots of other platforms', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    const rows = page.getByTestId('channel-row');
    await expect(rows).toHaveCount(2, { timeout: 15_000 });
    await expect(rows.first()).toContainText('Business system workbench');
    await expect(rows.first()).toContainText('Default');
    // The business system is never removed or switched from here.
    await expect(rows.first().getByRole('switch')).toHaveCount(0);
    await expect(rows.nth(1)).toContainText('Chat Bot');
    await expect(rows.nth(1)).toContainText('Demo Chat');
    await expect(rows.nth(1)).toContainText('Enabled');
    await expect(
      page.getByText('Access (who may use it) applies only to the business'),
    ).toBeVisible();
    // A channel does not make the settings shared.
    await expect(
      page.getByTestId('digital-employee-shared-banner'),
    ).toHaveCount(0);

    // The business system row leads to its settings.
    await rows.first().getByRole('button', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/section=connection/);
    await expect(page.getByText('jwt_issuer', { exact: true })).toBeVisible();
  });

  test('shows the platform error when a saved channel switch cannot take effect', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    await page.route('**/api/v1/platform/bots/bot-chat', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      await route.fulfill({
        status: 400,
        json: {
          code: 'bot_apply_failed',
          msg: 'Platform connection timed out.',
          data: { uuid: 'bot-chat' },
        },
      });
    });
    await channelRow(page, 'Chat Bot').getByRole('switch').click();
    await expect(
      page.getByText('Configuration saved, but could not be applied'),
    ).toBeVisible();
    await expect(
      page.getByText('Platform connection timed out.'),
    ).toBeVisible();
  });

  test('switches a channel off and removes it without deleting the bot', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    const row = channelRow(page, 'Chat Bot');
    const toggle = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
    await row
      .getByRole('switch', { name: 'Enable Chat Bot' })
      .click({ timeout: 15_000 });
    expect(body(await toggle)).toEqual({ enable: false });
    await expect(row).toContainText('Disabled');

    await row
      .getByRole('button', { name: 'More actions for Chat Bot' })
      .click();
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    const confirm = page.getByRole('alertdialog', {
      name: 'Remove "Chat Bot" from this digital employee?',
    });
    const deletes = recordRequests(page, 'DELETE');
    const detach = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
    await confirm.getByRole('button', { name: 'Remove' }).click();
    // Its routes here go, the member-joined trigger included.
    expect(body(await detach).event_bindings).toEqual([]);
    await expect(row).toHaveCount(0);
    await expect(page.getByText('No other channels yet.')).toBeVisible();
    expect(deletes).toEqual([]);
  });

  test('deletes a channel bot after the tasks that speak through it', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
      { schedules: [...SCHEDULES, CHANNEL_SCHEDULE] },
    );
    await channelRow(page, 'Chat Bot')
      .getByRole('button', { name: 'More actions for Chat Bot' })
      .click({ timeout: 15_000 });
    await page.getByRole('menuitem', { name: 'Delete channel' }).click();
    const dialog = page.getByRole('alertdialog', {
      name: 'Delete the channel "Chat Bot"?',
    });
    await expect(
      dialog.getByTestId('delete-schedules').getByRole('listitem'),
    ).toHaveText(['Morning order reminder']);
    const deletes = recordRequests(page, 'DELETE');
    const remove = nextRequest(
      page,
      'DELETE',
      '/api/v1/platform/bots/bot-chat',
    );
    await dialog.getByRole('button', { name: 'Delete channel' }).click();
    await remove;
    await expect(channelRow(page, 'Chat Bot')).toHaveCount(0);
    expect(deletes).toEqual([
      '/api/v1/schedules/sched-chat',
      '/api/v1/platform/bots/bot-chat',
    ]);
  });

  test('a channel that also works for another digital employee can only be removed', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
      { bots: BOTS_WITH_BUSY_CHANNEL },
    );
    await channelRow(page, 'Chat Bot')
      .getByRole('button', { name: 'More actions for Chat Bot' })
      .click({ timeout: 15_000 });
    await page.getByRole('menuitem', { name: 'Delete channel' }).click();
    const dialog = page.getByRole('alertdialog', {
      name: 'Delete the channel "Chat Bot"?',
    });
    await expect(dialog).toContainText('It also works for something else');
    await expect(
      dialog.getByRole('button', { name: 'Delete channel' }),
    ).toHaveCount(0);
  });

  for (const via of [
    'route',
    'listener',
    'workflow schedule',
    'pipeline schedule',
  ] as const) {
    test(`keeps a shared workflow channel when its ${via} uses the employee processor ID`, async ({
      page,
    }) => {
      const workflowRoute = {
        ...CHAT_JOIN,
        id: 'workflow-event',
        target_type: 'workflow',
      };
      const retained = via === 'route' ? [workflowRoute] : [];
      const schedule =
        via === 'workflow schedule'
          ? {
              ...CHANNEL_SCHEDULE,
              owner_type: 'workflow',
              owner_ref: 'agent-own',
              action_type: 'workflow',
              action_spec: {
                type: 'workflow',
                workflow_uuid: 'agent-own',
                start_step_id: 'start',
                bot_uuid: 'bot-chat',
              },
            }
          : {
              ...CHANNEL_SCHEDULE,
              action_spec: {
                ...CHANNEL_SCHEDULE.action_spec,
                processor: { mode: 'pipeline', pipeline_uuid: 'agent-own' },
              },
            };
      await open(
        page,
        '/home/digital-employees?id=emp-purchase&section=channels',
        {
          schedules: via.endsWith('schedule') ? [schedule] : [],
          bots: BOTS.map((bot) =>
            bot.uuid === 'bot-chat'
              ? {
                  ...bot,
                  event_bindings: [
                    ...routes('agent-own'),
                    CHAT_JOIN,
                    ...retained,
                  ],
                  plugin_processors:
                    via === 'listener'
                      ? [
                          {
                            kind: 'workflow',
                            processor_uuid: 'agent-own',
                            enabled: true,
                          },
                        ]
                      : [],
                }
              : bot,
          ),
        },
      );
      const more = channelRow(page, 'Chat Bot').getByRole('button', {
        name: 'More actions for Chat Bot',
      });
      await pageMenu(page, 'Delete');
      const employeeDelete = page.getByRole('dialog', {
        name: 'Delete "Purchase Helper"?',
      });
      await expect(
        employeeDelete.getByTestId('delete-keeps-busy-channels'),
      ).toContainText('Chat Bot');
      await expect(employeeDelete.getByTestId('delete-schedules')).toHaveCount(
        0,
      );
      await employeeDelete.getByRole('button', { name: 'Cancel' }).click();
      await more.click();
      await page.getByRole('menuitem', { name: 'Delete channel' }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('It also works for something else');
      await expect(
        dialog.getByRole('button', { name: 'Delete channel' }),
      ).toHaveCount(0);
      await page.keyboard.press('Escape');
      await more.click();
      await page.getByRole('menuitem', { name: 'Remove' }).click();
      const update = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
      await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
      expect(body(await update)).toEqual({ event_bindings: retained });
    });
  }

  test('adding a channel creates the bot switched off, then switches it on', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    await page
      .getByRole('button', { name: 'Add channel' })
      .click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog', { name: 'Add channel' });
    await expect(dialog).toContainText('Step 1 of 3: Choose the platform');
    // The business system is the digital employee itself, not a channel.
    await expect(
      dialog.getByRole('button', { name: /^Business System/ }),
    ).toHaveCount(0);
    const search = dialog.getByRole('searchbox');
    await search.fill('Demo Chat');
    await dialog.getByRole('button', { name: /^Demo Chat/ }).click();

    await expect(dialog).toContainText('Step 2 of 3: Name and credentials');
    await expect(dialog.getByLabel('Channel name')).toHaveValue(
      'Purchase Helper · Demo Chat',
    );
    await dialog.getByRole('radio', { name: /^Webhook/ }).click();
    const name = dialog.getByLabel('Channel name');
    const appId = dialog.getByRole('textbox', { name: 'App ID', exact: true });
    await name.fill('Purchasing channel');
    await appId.fill('demo-app-001');
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
    const platform = dialog.getByRole('button', { name: /^Demo Chat/ });
    await expect(platform).toBeFocused();
    await expect(search).toHaveValue('Demo Chat');
    await expect(appId).toHaveCount(0);
    await platform.press('Enter');
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Purchasing channel');
    await expect(appId).toHaveValue('demo-app-001');
    await expect(dialog.getByRole('radio', { name: /^Webhook/ })).toBeChecked();

    let detailReads = 0;
    const writes = recordRequests(page, 'POST');
    await page.route('**/api/v1/platform/bots/bot-1', (route) => {
      if (route.request().method() === 'GET' && ++detailReads === 1)
        return route.fulfill({ status: 503, json: { code: 503 } });
      return route.fallback();
    });
    const createRequest = nextRequest(page, 'POST', '/api/v1/platform/bots');
    await dialog.getByRole('button', { name: 'Create (switched off)' }).click();
    const created = body(await createRequest);
    expect(created).toMatchObject({
      name: 'Purchasing channel',
      adapter: 'demo-chat',
      enable: false,
      adapter_config: { app_id: 'demo-app-001', 'enable-webhook': true },
    });
    // Explicit routes, so the backend binds no default Chat.
    expect(created.event_bindings).toHaveLength(2);
    for (const binding of created.event_bindings)
      expect(binding).toMatchObject({
        event_pattern: 'message.received',
        target_type: 'agent',
        target_uuid: 'agent-own',
      });

    await expect(dialog).toContainText('Step 3 of 3: Finish the setup');
    const notice = dialog.getByRole('alert').filter({
      hasText:
        'Channel created, but its connection details could not be loaded',
    });
    await expect(notice).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Enable', exact: true }),
    ).toBeDisabled();
    await expect(
      dialog.getByRole('button', { name: 'Back', exact: true }),
    ).toHaveCount(0);
    await notice.getByRole('button', { name: 'Retry' }).click();
    await expect(notice).toHaveCount(0);
    await expect(
      dialog.getByText('Step 3 of 3: Finish the setup'),
    ).toBeFocused();
    expect(detailReads).toBe(2);
    expect(
      writes.filter((path) => path === '/api/v1/platform/bots'),
    ).toHaveLength(1);
    await expect(
      dialog.locator(
        'input[value="https://playwright.test/bots/bot-1/webhook"]',
      ),
    ).toBeVisible();
    await expect(dialog.getByText(/^App ID/)).toHaveCount(0);

    const enable = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-1');
    await dialog.getByRole('button', { name: 'Enable', exact: true }).click();
    expect(body(await enable)).toMatchObject({
      enable: true,
      adapter_config: { app_id: 'demo-app-001', 'enable-webhook': true },
    });
    await expect(dialog).toHaveCount(0);
    const row = channelRow(page, 'Purchasing channel');
    await expect(row).toContainText('Enabled');
    await expect(row).toContainText('Webhook');
  });

  test('closing the add-channel wizard returns to its launch button', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    const launch = page.getByRole('button', {
      name: 'Add channel',
      exact: true,
    });
    const dialog = page.getByRole('dialog', { name: 'Add channel' });
    await launch.focus();
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(launch).toBeFocused();
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: /^Demo Chat/ }).click();
    await expect(dialog.getByLabel('Channel name')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(launch).toBeFocused();
  });

  test('changing platform starts a separate channel configuration', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    await page.getByRole('button', { name: 'Add channel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add channel' });
    await dialog.getByRole('button', { name: /^Demo Chat/ }).click();
    const name = dialog.getByLabel('Channel name');
    await name.fill('First platform draft');
    await dialog.getByRole('textbox', { name: 'App ID' }).fill('demo-only');
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
    await dialog.getByRole('button', { name: /^Playwright Adapter/ }).click();
    await expect(name).toHaveValue('Purchase Helper · Playwright Adapter');
    await expect(dialog.getByRole('textbox', { name: 'App ID' })).toHaveCount(
      0,
    );
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
    await dialog.getByRole('button', { name: /^Demo Chat/ }).click();
    await expect(dialog.getByRole('textbox', { name: 'App ID' })).toHaveValue(
      '',
    );
  });

  test('opens the add channel wizard directly when there are no existing channels to connect', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 680 });
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    const connect = page.getByRole('button', {
      name: 'Connect an existing channel',
      exact: true,
    });
    const add = page.getByRole('button', { name: 'Add channel', exact: true });
    await connect.click();
    const chooser = page.getByRole('dialog', {
      name: 'Connect an existing channel',
    });
    await expect(chooser.getByRole('radio')).toHaveCount(0);
    await chooser.getByRole('button', { name: 'Add channel' }).press('Enter');
    const wizard = page.getByRole('dialog', { name: 'Add channel' });
    await expect(wizard.getByTestId('adapter-gallery')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await wizard.getByRole('button', { name: 'Cancel' }).click();
    await expect(add).toBeFocused();
  });

  test('using an existing bot moves only its message routes here', async ({
    page,
  }) => {
    const lineRoute = { ...routes('agent-shared')[0], id: 'route-line' };
    const lineJoin = eventRoute(
      'route-line-join',
      'group.member_joined',
      'agent-shared',
    );
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
      {
        bots: [
          ...BOTS,
          chatBot('bot-spare', 'Spare Bot', [], false),
          chatBot('bot-line', 'Line Bot', [lineRoute, lineJoin]),
        ],
      },
    );
    await page
      .getByRole('button', { name: 'Connect an existing channel' })
      .click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog', {
      name: 'Connect an existing channel',
    });
    // Its own channel and the business system bots are not offered.
    await expect(dialog.getByRole('radio')).toHaveCount(2);

    await dialog.getByRole('radio', { name: /Spare Bot/ }).click();
    await expect(dialog.getByTestId('attach-moves-from')).toHaveCount(0);
    await dialog.getByRole('radio', { name: /Line Bot/ }).click();
    await expect(dialog.getByTestId('attach-moves-from')).toContainText(
      'Equipment Repair',
    );

    const search = dialog.getByRole('searchbox', {
      name: 'Search by channel name or platform',
    });
    const submit = dialog.getByRole('button', { name: 'Use this bot' });
    await search.fill('  DEMO CHAT ');
    await expect(dialog.getByRole('radio')).toHaveCount(2);
    await expect(dialog.getByRole('radio', { name: /Line Bot/ })).toBeChecked();
    await search.fill('missing channel');
    await expect(dialog.getByRole('status')).toHaveText('No matching results');
    await expect(submit).toBeDisabled();
    await expect(dialog.getByTestId('attach-moves-from')).toHaveCount(0);
    await search.fill('Line');
    await expect(dialog.getByRole('radio')).toHaveCount(1);
    await expect(submit).toBeDisabled();
    await dialog.getByRole('radio', { name: /Line Bot/ }).check();
    await expect(dialog.getByTestId('attach-moves-from')).toContainText(
      'Equipment Repair',
    );
    const attach = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-line');
    await dialog.getByRole('button', { name: 'Use this bot' }).click();
    expect(body(await attach).event_bindings).toEqual([
      { ...lineRoute, target_uuid: 'agent-own' },
      lineJoin,
    ]);
    await expect(dialog).toHaveCount(0);
    await expect(channelRow(page, 'Line Bot')).toBeVisible();
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 568, height: 320 },
  ])
    test(`keeps channel selection usable at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await open(
        page,
        '/home/digital-employees?id=emp-purchase&section=channels',
        {
          bots: [
            ...BOTS,
            ...Array.from({ length: 35 }, (_, i) =>
              chatBot('line-' + i, 'Line ' + i, routes('agent-shared')),
            ),
          ],
        },
      );
      await page
        .getByRole('button', { name: 'Connect an existing channel' })
        .click();
      const dialog = page.getByRole('dialog', {
        name: 'Connect an existing channel',
      });
      const search = dialog.getByRole('searchbox');
      await search.fill('line 34');
      await dialog.getByRole('radio', { name: /Line 34/ }).check();
      await search.fill('');
      await expect(dialog.getByRole('radio')).toHaveCount(35);
      await expect(
        dialog.getByText(
          'Messages from Line 34 will go to Purchase Helper. Other event routes stay as they are.',
        ),
      ).toBeInViewport({ ratio: 1 });
      if (viewport.height > 500) {
        await expect(dialog.getByTestId('attach-moves-from')).toBeInViewport({
          ratio: 1,
        });
        await expect(
          dialog.getByRole('button', { name: 'Use this bot' }),
        ).toBeInViewport({ ratio: 1 });
      } else {
        await search.fill('line 12');
        const alternate = dialog.getByRole('radio', { name: /Line 12/ });
        await alternate.check();
        await expect(alternate).toBeChecked();
        await expect(
          dialog.getByRole('button', { name: 'Use this bot' }),
        ).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('button', { name: 'Connect an existing channel' }),
      ).toBeFocused();
    });

  test('requires a fresh preview when another administrator reroutes a channel', async ({
    page,
  }) => {
    const source = chatBot('bot-line', 'Line Bot', routes('agent-shared'));
    const newRoute = {
      ...routes('agent-shared')[0],
      target_type: 'workflow',
      target_uuid: 'agent-shared',
    };
    const unrelated = eventRoute(
      'line-join',
      'group.member_joined',
      'agent-shared',
    );
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
      {
        bots: [...BOTS, source],
        workflows: [
          { uuid: 'agent-shared', name: 'Order intake', emoji: '📥' },
        ],
      },
    );
    await page
      .getByRole('button', { name: 'Connect an existing channel' })
      .click();
    const dialog = page.getByRole('dialog', {
      name: 'Connect an existing channel',
    });
    await dialog.getByRole('radio', { name: /Line Bot/ }).check();
    const preview = dialog.getByTestId('attach-moves-from');
    await expect(preview).toContainText('Equipment Repair');
    let reads = 0;
    await page.route('**/api/v1/platform/bots/bot-line', (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      reads++;
      return route.fulfill({
        json: {
          code: 0,
          data: {
            bot: {
              ...source,
              event_bindings: reads === 1 ? [newRoute] : [newRoute, unrelated],
            },
          },
        },
      });
    });
    const writes = recordRequests(page, 'PUT'),
      submit = dialog.getByRole('button', { name: 'Use this bot' });
    await submit.click();
    await expect(preview).toContainText('Order intake');
    await expect(dialog.getByRole('status')).toContainText(
      'Review the updated destination',
    );
    expect(writes).toEqual([]);
    const update = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-line');
    await submit.click();
    expect(body(await update).event_bindings).toEqual([
      {
        ...newRoute,
        target_type: 'agent',
        target_uuid: 'agent-own',
        enabled: true,
      },
      unrelated,
    ]);
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
  });

  for (const reason of ['already attached', 'removed'] as const) {
    test(`closes the channel preview without writing when the channel is ${reason}`, async ({
      page,
    }) => {
      const source = chatBot('bot-spare', 'Spare Bot', []);
      await open(
        page,
        '/home/digital-employees?id=emp-purchase&section=channels',
        { bots: [...BOTS, source] },
      );
      const opener = page.getByRole('button', {
        name: 'Connect an existing channel',
      });
      await opener.click();
      const dialog = page.getByRole('dialog', {
        name: 'Connect an existing channel',
      });
      await dialog.getByRole('radio', { name: /Spare Bot/ }).check();
      const writes = recordRequests(page, 'PUT');
      await page.route('**/api/v1/platform/bots/bot-spare', (route) =>
        reason === 'removed'
          ? route.fulfill({ status: 404, json: { code: 404 } })
          : route.fulfill({
              json: {
                code: 0,
                data: {
                  bot: { ...source, event_bindings: routes('agent-own') },
                },
              },
            }),
      );
      await dialog.getByRole('button', { name: 'Use this bot' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
      await expect(
        page.getByText('This channel is no longer available to connect.'),
      ).toBeVisible();
      expect(writes).toEqual([]);
    });
  }

  test('using a bot routed to a workflow names the workflow and switches its route on', async ({
    page,
  }) => {
    const flowRoute = {
      id: 'route-flow',
      event_pattern: 'message.received',
      target_type: 'workflow',
      target_uuid: 'agent-own',
      filters: [],
      priority: 0,
      enabled: false,
    };
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
      {
        bots: [...BOTS, chatBot('bot-flow', 'Flow Bot', [flowRoute])],
        workflows: [{ uuid: 'agent-own', name: 'Order intake', emoji: '📥' }],
      },
    );
    await page
      .getByRole('button', { name: 'Connect an existing channel' })
      .click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog', {
      name: 'Connect an existing channel',
    });
    await dialog.getByRole('radio', { name: /Flow Bot/ }).click();
    const moves = dialog.getByTestId('attach-moves-from');
    await expect(moves).toContainText(
      'Its messages now go to the following; they will move here:',
    );
    await expect(moves.getByRole('listitem')).toHaveText(['📥Order intake']);

    const attach = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-flow');
    await dialog.getByRole('button', { name: 'Use this bot' }).click();
    expect(body(await attach).event_bindings).toEqual([
      {
        ...flowRoute,
        target_type: 'agent',
        target_uuid: 'agent-own',
        enabled: true,
      },
    ]);
  });

  test('a platform connected by QR code login asks for what is missing on enabling', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    await page
      .getByRole('button', { name: 'Add channel' })
      .click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog', { name: 'Add channel' });
    await dialog.getByRole('button', { name: /^Demo Login/ }).click();
    // The login fills the secret later, so it is not asked for yet.
    const createRequest = nextRequest(page, 'POST', '/api/v1/platform/bots');
    await dialog.getByRole('button', { name: 'Create (switched off)' }).click();
    expect(body(await createRequest)).toMatchObject({
      adapter: 'demo-login',
      enable: false,
    });

    await expect(dialog).toContainText('Step 3 of 3: Finish the setup');
    await expect(dialog.getByText('Scan to connect')).toBeVisible();
    const secret = dialog.getByText(/^Login secret/);
    await expect(secret).toHaveCount(0);

    const puts = recordRequests(page, 'PUT');
    await dialog.getByRole('button', { name: 'Enable', exact: true }).click();
    await expect(
      page.getByText('Some required settings are still empty.'),
    ).toBeVisible();
    await expect(secret).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Enable later' }),
    ).toBeVisible();
    expect(puts).toEqual([]);

    await secret.locator('xpath=following::input[1]').fill('demo-login-secret');
    const enable = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-1');
    await dialog.getByRole('button', { name: 'Enable', exact: true }).click();
    expect(body(await enable)).toMatchObject({
      enable: true,
      adapter_config: { login_secret: 'demo-login-secret' },
    });
    await expect(dialog).toHaveCount(0);
  });

  test('a channel saved but not applied still reaches the last step', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=channels',
    );
    const notApplied = (msg: string) => ({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'bot_apply_failed',
        msg,
        data: { uuid: 'bot-pending' },
      }),
    });
    await page.route('**/api/v1/platform/bots', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill(notApplied('Demo Chat rejected the credentials.'))
        : route.fallback(),
    );
    await page.route('**/api/v1/platform/bots/bot-pending', (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill(notApplied('Platform activation timed out.'))
        : route.fallback(),
    );
    await page
      .getByRole('button', { name: 'Add channel' })
      .click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog', { name: 'Add channel' });
    await dialog.getByRole('button', { name: /^Demo Chat/ }).click();
    await dialog
      .getByText(/^App ID/)
      .locator('xpath=following::input[1]')
      .fill('demo-app-002');
    await dialog.getByRole('button', { name: 'Create (switched off)' }).click();
    await expect(dialog).toContainText('Step 3 of 3: Finish the setup');
    await expect(
      page.getByText('Demo Chat rejected the credentials.').first(),
    ).toBeVisible();

    const enable = nextRequest(
      page,
      'PUT',
      '/api/v1/platform/bots/bot-pending',
    );
    await dialog.getByRole('button', { name: 'Enable', exact: true }).click();
    expect(body(await enable)).toMatchObject({ enable: true });
    await expect(
      page
        .locator('[data-sonner-toast]')
        .filter({ hasText: 'Platform activation timed out.' })
        .getByText('Configuration saved, but could not be applied'),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });
});

test.describe('triggers', () => {
  test('keeps event rules available while scheduled tasks load and recover', async ({
    page,
  }) => {
    await open(page, '/home');
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const endpoint = '**/api/v1/schedules';
    await page.route(endpoint, async (route) => {
      await held;
      await route.fulfill({ status: 503, json: { code: 503 } });
    });
    const schedules = page.getByRole('region', {
      name: 'Scheduled tasks',
      exact: true,
    });
    const events = page.getByRole('region', {
      name: 'Event triggers',
      exact: true,
    });
    try {
      await page.goto(
        '/home/digital-employees?id=emp-purchase&section=triggers',
      );
      await expect(schedules.getByRole('status')).toContainText(/loading/i);
      await expect(events.getByTestId('event-trigger-row')).toBeVisible();
    } finally {
      release();
    }
    const error = schedules.getByRole('alert');
    await expect(error).toBeVisible();
    await page.unroute(endpoint);
    let finishRetry!: () => void;
    const waiting = new Promise<void>((resolve) => {
      finishRetry = resolve;
    });
    await page.route(endpoint, async (route) => {
      await waiting;
      await route.fallback();
    });
    try {
      await error.getByRole('button', { name: 'Retry' }).click();
      await expect(schedules.getByRole('status')).toContainText(/loading/i);
      await expect(schedules).toBeFocused();
      await expect(
        schedules.getByRole('button', { name: 'Retry' }),
      ).toHaveCount(0);
    } finally {
      finishRetry();
    }
    await expect(schedules.getByTestId('schedule-row').first()).toBeVisible();
    await expect(error).toHaveCount(0);
  });

  test('searches only this employee’s scheduled tasks by name or description', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        workspaces: [
          {
            ...makeWorkspaceEntry('schedule-reader', 'Reader', 'local'),
            permissions: ['workspace.view', 'resource.view'],
          },
        ],
        schedules: [
          ...SCHEDULES,
          { ...CHANNEL_SCHEDULE, description: 'Warehouse arrival' },
          {
            ...CHANNEL_SCHEDULE,
            uuid: 'old',
            name: 'Archived arrival',
            status: 'archived',
          },
        ],
      },
    );
    const schedules = page.getByRole('region', {
      name: 'Scheduled tasks',
      exact: true,
    });
    const events = page.getByRole('region', {
      name: 'Event triggers',
      exact: true,
    });
    await expect(
      page.getByRole('region', {
        name: 'Workflows that listen along',
        exact: true,
      }),
    ).toBeVisible();
    const rows = schedules.getByTestId('schedule-row');
    const search = schedules.getByRole('searchbox');
    await expect(
      page.getByRole('button', { name: 'New scheduled task', exact: true }),
    ).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    await search.fill('  WAREHOUSE  ');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(CHANNEL_SCHEDULE.name);
    await page.reload();
    await expect(search).toHaveValue('  WAREHOUSE  ');
    await search.fill('weekly');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(SCHEDULES[0].name);
    await page.route('**/api/v1/schedules/sched-purchase/runs**', (route) =>
      route.fulfill({
        json: {
          code: 0,
          data: {
            runs: [
              {
                uuid: 'weekly',
                status: 'completed',
                result_summary: 'Weekly report ready',
              },
            ],
          },
        },
      }),
    );
    const runsButton = rows.getByRole('button', { name: 'Runs', exact: true });
    await runsButton.press('Enter');
    const sheet = page.getByRole('dialog', { name: /Weekly purchase report/ });
    await expect(sheet.getByTestId('schedule-run')).toContainText(
      'Weekly report ready',
    );
    await page.keyboard.press('Escape');
    await expect(runsButton).toBeFocused();
    await expect(search).toHaveValue('weekly');
    await search.fill('repair');
    await expect(rows).toHaveCount(0);
    await expect(events.getByTestId('event-trigger-row')).toBeVisible();
    await search.locator('..').getByRole('button', { name: 'Clear' }).click();
    await expect(search).toBeFocused();
    await expect(rows).toHaveCount(2);
  });

  test('clearing a saved schedule search keeps focus when only one task remains', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers&scheduleSearch=missing',
    );
    const search = page.getByRole('searchbox');
    await expect(search).toHaveValue('missing');
    await expect(page.getByTestId('schedule-row')).toHaveCount(0);
    await search.locator('..').getByRole('button', { name: 'Clear' }).click();
    await expect(search).toBeFocused();
    await expect(page.getByTestId('schedule-row')).toHaveCount(1);
    await expect
      .poll(() => new URL(page.url()).searchParams.get('scheduleSearch'))
      .toBeNull();
  });

  test('scheduled tasks start from this digital employee and never the business system', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        bots: [
          chatBot('paused', 'Backup channel', routes('agent-own'), false),
          ...BOTS,
        ],
      },
    );
    const rows = page.getByTestId('schedule-row');
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows).toContainText('Weekly purchase report');

    const createTask = page.getByRole('button', { name: 'New scheduled task' });
    await createTask.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'New schedule' });
    const writes = recordRequests(page, 'POST');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(createTask).toBeFocused();
    expect(writes).not.toContain('/api/v1/schedules');
    await page.keyboard.press('Enter');
    await expect(dialog.getByLabel('Name')).toHaveValue(
      'Purchase Helper · scheduled task',
    );
    await expect(
      dialog.getByRole('radio', { name: /Run in the background/ }),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      dialog.getByRole('radio', { name: /Send a fixed message/ }),
    ).toHaveCount(0);

    // Speaking in a chat goes through its other channels only.
    await dialog.getByRole('radio', { name: /Speak in a chat/ }).click();
    const channel = dialog.getByRole('combobox', { name: 'Bot', exact: true });
    await expect(channel).toContainText('Chat Bot');
    await channel.click();
    const options = page.getByRole('option');
    await expect(options).toHaveCount(2);
    await page
      .getByRole('option', { name: /Backup channel.*Channel disabled/ })
      .click();
    await expect(channel).toContainText('Channel disabled');

    await dialog.getByRole('radio', { name: /Run in the background/ }).click();
    await dialog
      .getByLabel('Task', { exact: true })
      .fill('List the late purchase orders.');
    const createRequest = nextRequest(page, 'POST', '/api/v1/schedules');
    await dialog.getByRole('button', { name: 'Save' }).click();
    expect(body(await createRequest)).toMatchObject({
      name: 'Purchase Helper · scheduled task',
      action_type: 'agent',
      action_spec: {
        type: 'agent',
        agent_uuid: 'agent-own',
        prompt_template: 'List the late purchase orders.',
      },
    });
    await expect(rows).toHaveCount(2);
  });

  test('a scheduled conversation requires a recipient from the newly selected channel', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        bots: [...BOTS, chatBot('warehouse', 'Warehouse', routes('agent-own'))],
      },
    );
    let warehouseUnavailable = true;
    await page.route('**/api/v1/monitoring/sessions?**', (route) => {
      const bot = new URL(route.request().url()).searchParams.get('botId');
      if (bot === 'warehouse' && warehouseUnavailable) {
        return route.fulfill({ status: 503, json: { code: 503 } });
      }
      return route.fulfill({
        json: {
          code: 0,
          data: {
            total: 2,
            sessions: [
              {
                session_id: 'group_receiving-42',
                last_activity: '2026-12-04T09:05:00Z',
              },
              {
                session_id: 'person_' + bot,
                user_name: bot + ' buyer',
                last_activity: '2026-12-04T09:00:00Z',
              },
            ],
          },
        },
      });
    });
    await page.getByRole('button', { name: 'New scheduled task' }).click();
    const dialog = page.getByRole('dialog', { name: 'New schedule' });
    await dialog.getByRole('radio', { name: /Speak in a chat/ }).click();
    const target = dialog.getByRole('textbox', { name: 'Target ID' });
    const recent = dialog.getByRole('button', { name: 'Recent chats' });
    await recent.click();
    const picker = page.locator('[data-slot="popover-content"]');
    const search = picker.getByRole('combobox');
    await expect(search).toBeFocused();
    await search.fill('unmatched');
    await expect(picker.getByText('No matching results')).toBeVisible();
    await search.fill('receiving-42');
    await expect(picker.getByRole('option')).toHaveCount(1);
    await expect(picker.getByRole('option')).toContainText('receiving-42');
    await search.fill('buyer');
    await expect(picker.getByRole('option')).toHaveCount(1);
    await search.press('Enter');
    await expect(target).toHaveValue('bot-chat');
    await dialog
      .getByLabel('Task', { exact: true })
      .fill('Send the shift summary.');
    await dialog.getByRole('combobox', { name: 'Bot', exact: true }).click();
    await page.getByRole('option', { name: 'Warehouse' }).click();
    await expect(target).toHaveValue('');
    const posts = recordRequests(page, 'POST');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(
      dialog.getByText('Enter the group or user ID to send to.'),
    ).toBeVisible();
    expect(posts).not.toContain('/api/v1/schedules');
    await target.fill('temporary-person');
    await dialog.getByRole('combobox', { name: 'Target type' }).click();
    await page.getByRole('option', { name: 'Group', exact: true }).click();
    await expect(target).toHaveValue('');
    await recent.click();
    await expect(picker.getByRole('alert')).toContainText('Recent chats');
    await expect(picker.getByText('No recent chats for this bot.')).toHaveCount(
      0,
    );
    await expect(dialog.getByLabel('Task', { exact: true })).toHaveValue(
      'Send the shift summary.',
    );
    warehouseUnavailable = false;
    await picker.getByRole('button', { name: 'Retry' }).press('Enter');
    await expect(search).toBeFocused();
    await search.fill('warehouse');
    await expect(picker.getByRole('option')).toHaveCount(1);
    await search.press('Enter');
    const create = nextRequest(page, 'POST', '/api/v1/schedules');
    await dialog.getByRole('button', { name: 'Save' }).click();
    expect(body(await create)).toMatchObject({
      action_spec: {
        bot_uuid: 'warehouse',
        target: { target_type: 'person', target_id: 'warehouse' },
      },
    });
  });

  test('offers an eligible channel first and clears the event when switching channels', async ({
    page,
  }) => {
    const full = chatBot('bot-full', 'Full channel', [
      ...routes('agent-own'),
      CHAT_JOIN,
      eventRoute('left', 'group.member_left', 'agent-own'),
    ]);
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        bots: [
          full,
          chatBot(
            'offline',
            'Backup channel',
            [...routes('agent-own'), CHAT_JOIN],
            false,
          ),
          ...BOTS,
        ],
        agents: [
          AGENTS[0],
          { ...AGENTS[1], supported_event_patterns: ['group.*'] },
        ],
      },
    );
    const backupRule = page
      .getByTestId('event-trigger-row')
      .filter({ hasText: 'Backup channel' });
    await expect(backupRule).toContainText('Channel disabled');
    await expect(backupRule.getByRole('switch')).toBeChecked();
    await page.getByRole('button', { name: 'Add event trigger' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add event trigger' });
    const channel = dialog.getByRole('combobox', { name: 'Channel' }),
      event = dialog.getByRole('combobox', { name: 'Event' }),
      add = dialog.getByRole('button', { name: 'Add', exact: true });
    await expect(channel).toContainText('Chat Bot');
    await event.click();
    await page.getByRole('option', { name: /group\.member_left/ }).click();
    await expect(add).toBeEnabled();
    await channel.click();
    await page.getByRole('option', { name: /Full channel/ }).click();
    await expect(add).toBeDisabled();
    await expect(event).toHaveCount(0);
    await channel.click();
    await page
      .getByRole('option', { name: /Backup channel.*Channel disabled/ })
      .click();
    await expect(channel).toContainText('Channel disabled');
    await event.click();
    await page.getByRole('option', { name: /group\.member_left/ }).click();
    await expect(add).toBeEnabled();
    await channel.click();
    await page.getByRole('option', { name: /Chat Bot/ }).click();
    await expect(add).toBeDisabled();
  });

  test('skips the write when the selected event was bound before confirmation', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
    );
    const opener = page.getByRole('button', { name: 'Add event trigger' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Add event trigger' });
    await dialog.getByRole('combobox', { name: 'Event' }).click();
    await page.getByRole('option', { name: /group\.member_left/ }).click();
    // Simulate another administrator committing the same trigger in the shared fixture.
    const changed = await page.evaluate(
      async (bindings) => {
        const response = await fetch('/api/v1/platform/bots/bot-chat', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event_bindings: bindings }),
        });
        return response.ok;
      },
      [
        ...routes('agent-own'),
        CHAT_JOIN,
        eventRoute('left', 'group.member_left', 'agent-own'),
      ],
    );
    expect(changed).toBe(true);
    const writes = recordRequests(page, 'PUT');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(
      page.getByText(
        'The channel or its events changed. Review the refreshed trigger list.',
      ),
    ).toBeVisible();
    await expect(
      page
        .getByTestId('event-trigger-row')
        .filter({ hasText: 'group.member_left' }),
    ).toHaveCount(1);
    expect(writes).toEqual([]);
  });

  test('employee trigger counts and controls exclude workflow routes with the same target ID', async ({
    page,
  }) => {
    const foreign = { ...CHAT_JOIN, id: 'flow-join', target_type: 'workflow' };
    await open(page, '/home/digital-employees', {
      bots: BOTS.map((bot) =>
        bot.uuid === 'bot-chat'
          ? { ...bot, event_bindings: [...bot.event_bindings, foreign] }
          : bot,
      ),
    });
    await expect(
      card(page, 'Purchase Helper').getByTestId('digital-employee-triggers'),
    ).toHaveText('2');
    await page.goto('/home/digital-employees?id=emp-purchase&section=triggers');
    const row = page.getByTestId('event-trigger-row');
    await expect(row).toHaveCount(1);
    const update = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
    await row.getByRole('switch').click();
    expect(body(await update).event_bindings).toEqual([
      ...routes('agent-own'),
      { ...CHAT_JOIN, enabled: false },
      foreign,
    ]);
  });

  for (const action of ['disable', 'remove'])
    test(`skips ${action} when a trigger was reassigned before confirmation`, async ({
      page,
    }) => {
      await open(
        page,
        '/home/digital-employees?id=emp-purchase&section=triggers',
      );
      const row = page.getByTestId('event-trigger-row');
      await expect(row).toHaveCount(1);
      await page.evaluate(
        async (bindings) => {
          const response = await fetch('/api/v1/platform/bots/bot-chat', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ event_bindings: bindings }),
          });
          if (!response.ok) throw Error('Unable to update fixture');
        },
        [...routes('agent-own'), { ...CHAT_JOIN, target_type: 'workflow' }],
      );
      const writes = recordRequests(page, 'PUT');
      if (action === 'disable') await row.getByRole('switch').click();
      else await row.getByRole('button', { name: /^Remove/ }).click();
      await expect(row).toHaveCount(0);
      expect(writes).toEqual([]);
    });

  test('event triggers are added, switched off and removed on its channels', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
    );
    const rows = page.getByTestId('event-trigger-row');
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows).toContainText('group.member_joined');
    await expect(rows).toContainText('Chat Bot');

    await page.getByRole('button', { name: 'Add event trigger' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add event trigger' });
    await dialog.getByRole('combobox', { name: 'Event' }).click();
    // Messages and the event already handed over are not offered.
    const options = page.getByRole('option');
    await expect(options).toHaveCount(2);
    await expect(options.filter({ hasText: 'message.received' })).toHaveCount(
      0,
    );
    await page.getByRole('option', { name: /group\.member_left/ }).click();
    const add = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    expect(body(await add).event_bindings).toEqual([
      ...routes('agent-own'),
      CHAT_JOIN,
      {
        event_pattern: 'group.member_left',
        target_type: 'agent',
        target_uuid: 'agent-own',
        filters: [],
        priority: 0,
        enabled: true,
      },
    ]);
    await expect(rows).toHaveCount(2);

    const joined = rows.filter({ hasText: 'group.member_joined' });
    const off = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
    await joined.getByRole('switch').click();
    const switched = body(await off).event_bindings;
    expect(
      switched.find((binding: { id?: string }) => binding.id === CHAT_JOIN.id),
    ).toEqual({ ...CHAT_JOIN, enabled: false });

    const remove = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
    await joined.getByRole('button', { name: /^Remove/ }).click();
    const remaining = body(await remove).event_bindings;
    expect(
      remaining.map(
        (binding: { event_pattern: string }) => binding.event_pattern,
      ),
    ).toEqual(['message.received', 'group.member_left']);
    await expect(rows).toHaveCount(1);
  });

  test('editing a disabled trigger opens its own rule and preserves the channel state', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 850 });
    const disabled = {
      ...CHAT_JOIN,
      enabled: false,
      description: 'Night shift handoff',
    };
    const twin = {
      ...CHAT_JOIN,
      id: 'another-join',
      description: 'Other rule',
    };
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        bots: BOTS.map((bot) =>
          bot.uuid === 'bot-chat'
            ? {
                ...bot,
                enable: false,
                event_bindings: [...routes('agent-own'), twin, disabled],
              }
            : bot,
        ),
      },
    );
    const row = page
      .getByTestId('event-trigger-row')
      .filter({ hasText: 'Night shift handoff' });
    const search = page.getByRole('searchbox', {
      name: 'Search event triggers',
    });
    await search.fill('  NIGHT shift  ');
    await expect(page.getByTestId('event-trigger-row')).toHaveCount(1);
    await expect(row).toBeVisible();
    await search.fill('Chat Bot');
    await expect(page.getByTestId('event-trigger-row')).toHaveCount(2);
    await expect(
      row.getByRole('switch', { name: /Chat Bot.*Night shift handoff/ }),
    ).not.toBeChecked();
    await expect(
      page
        .getByTestId('event-trigger-row')
        .filter({ hasText: 'Other rule' })
        .getByRole('switch'),
    ).toBeChecked();
    await row
      .getByRole('button', {
        name: /Edit trigger.*Chat Bot.*Night shift handoff/,
      })
      .click();
    const card = page.locator('[data-binding-id="route-chat-join"]');
    await expect(card.getByTestId('route-summary')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(
      page
        .locator('[data-binding-id="another-join"]')
        .getByTestId('route-summary'),
    ).toHaveAttribute('aria-expanded', 'false');
    await card.getByTestId('route-note-input').fill('New join rule note');
    const write = nextRequest(page, 'PUT', '/api/v1/platform/bots/bot-chat');
    await page.locator('[data-guide="bot-config-save"]').click();
    const payload = body(await write);
    expect(payload).not.toHaveProperty('enable');
    expect(payload.event_bindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: disabled.id,
          enabled: false,
          description: 'New join rule note',
        }),
        expect.objectContaining({ id: twin.id, description: twin.description }),
      ]),
    );
    await page
      .getByRole('button', { name: 'Purchase Helper', exact: true })
      .first()
      .click();
    const updated = page
      .getByTestId('event-trigger-row')
      .filter({ hasText: 'New join rule note' });
    await expect(search).toHaveValue('Chat Bot');
    await expect(
      updated.getByRole('switch', { name: /New join rule note/ }),
    ).not.toBeChecked();
    await expect(
      updated.getByRole('button', { name: /Edit trigger/ }),
    ).toBeFocused();
    await expect(
      updated.getByText('New join rule note', { exact: true }),
    ).toBeInViewport();
  });

  test('distinguishes unnamed rules for the same channel event by their conditions', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    const groups = ['purchasing', 'receiving'];
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        bots: BOTS.map((bot) =>
          bot.uuid === 'bot-chat'
            ? {
                ...bot,
                event_bindings: [
                  ...routes('agent-own'),
                  ...groups.map((group) => ({
                    ...CHAT_JOIN,
                    id: group,
                    filters: [
                      { field: 'chat_id', operator: 'eq', value: group },
                    ],
                  })),
                ],
              }
            : bot,
        ),
      },
    );
    for (const group of groups) {
      const row = page
        .getByTestId('event-trigger-row')
        .filter({ hasText: group });
      await expect(
        row.getByRole('switch', { name: new RegExp(group) }),
      ).toBeVisible();
    }
    const search = page.getByRole('searchbox', {
      name: 'Search event triggers',
    });
    await search.fill('no such event');
    await expect(
      page.getByText('No matching results', { exact: true }),
    ).toBeVisible();
    await search.fill('group.member_joined');
    await expect(page.getByTestId('event-trigger-row')).toHaveCount(2);
    await search.fill('receiving');
    await expect(page.getByTestId('event-trigger-row')).toHaveCount(1);
    await page.getByRole('button', { name: /Edit trigger.*receiving/ }).click();
    await expect(
      page
        .locator('[data-binding-id="receiving"]')
        .getByTestId('route-summary'),
    ).toHaveAttribute('aria-expanded', 'true');
    await expect(
      page
        .locator('[data-binding-id="purchasing"]')
        .getByTestId('route-summary'),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  test('discarding rule edits returns to the original trigger', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
    );
    const edit = page
      .getByTestId('event-trigger-row')
      .getByRole('button', { name: /Edit trigger/ })
      .first();
    await edit.click();
    await page.getByTestId('route-note-input').fill('Unsaved note');
    await page
      .getByRole('button', { name: 'Purchase Helper', exact: true })
      .first()
      .click();
    await page.getByRole('button', { name: 'Discard and return' }).click();
    await expect(edit).toBeFocused();
    await expect(
      page.getByTestId('event-trigger-row').getByText('Unsaved note'),
    ).toHaveCount(0);
  });

  test('a viewer opening a trigger can focus the selected read-only rule', async ({
    page,
  }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        workspaces: [
          {
            ...makeWorkspaceEntry('rule-viewer', 'Viewer', 'local'),
            permissions: ['workspace.view', 'resource.view'],
          },
        ],
      },
    );
    await expect(
      page.getByRole('button', { name: 'View routes', exact: true }),
    ).toBeVisible();
    const rule = page
      .getByTestId('event-trigger-row')
      .filter({ hasText: 'Chat Bot' });
    await expect(rule.getByRole('switch')).toBeDisabled();
    await expect(rule.getByRole('button', { name: /Edit|Remove/ })).toHaveCount(
      0,
    );
    await rule.getByRole('button', { name: /Details.*Chat Bot/ }).click();
    const card = page.locator('[data-binding-id="route-chat-join"]');
    await expect(card).toBeFocused();
    await expect(card.getByTestId('route-note-input')).toBeDisabled();
    await page
      .getByRole('button', { name: 'Purchase Helper', exact: true })
      .first()
      .click();
    await expect(
      rule.getByRole('button', { name: /Details.*Chat Bot/ }),
    ).toBeFocused();
    await page.getByRole('tab', { name: 'Workbench connection' }).click();
    await page
      .getByRole('tabpanel', { name: 'Workbench connection' })
      .getByRole('button', { name: 'View routes', exact: true })
      .click();
    await expect(page.locator('#bot-form')).toBeVisible();
    await expect(page.locator('[data-guide="bot-config-save"]')).toHaveCount(0);
  });

  test('a trigger on a bot whose messages went to another employee still shows', async ({
    page,
  }) => {
    // Chat Bot answers for Purchase Helper but hands members joining to
    // Equipment Repair's Agent.
    await open(page, '/home/digital-employees?id=emp-repair&section=triggers', {
      bots: BOTS_WITH_BUSY_CHANNEL,
    });
    const rows = page.getByTestId('event-trigger-row');
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows).toContainText('group.member_joined');
    await expect(rows).toContainText('Chat Bot');
  });

  test('a Chat-bound digital employee only speaks in its channels and takes no events', async ({
    page,
  }) => {
    await open(page, '/home/digital-employees?id=emp-chat&section=triggers', {
      bots: [
        bizBot('emp-chat', 'Shift Chat', routes('chat-own', 'pipeline')),
        chatBot('bot-shift', 'Shift Bot', routes('chat-own', 'pipeline')),
      ],
      agents: [chat('chat-own', 'Shift Chat', 'You answer shift questions.')],
      schedules: [],
    });
    await expect(
      page.getByText(
        'It uses a Chat, which can only answer in a chat, so its tasks speak in one of its channels.',
      ),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText(
        'Only an Agent handles events other than messages; it uses a Chat.',
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Add event trigger' }),
    ).toHaveCount(0);

    await page.getByRole('button', { name: 'New scheduled task' }).click();
    const dialog = page.getByRole('dialog', { name: 'New schedule' });
    await expect(
      dialog.getByRole('radiogroup', { name: 'Action' }).getByRole('radio'),
    ).toHaveCount(1);
    await expect(
      dialog.getByRole('radio', { name: /Speak in a chat/ }),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      dialog.getByRole('combobox', { name: 'Bot', exact: true }),
    ).toContainText('Shift Bot');
  });

  test('a Chat-bound digital employee without channels cannot add tasks', async ({
    page,
  }) => {
    await open(page, '/home/digital-employees?id=emp-chat&section=triggers', {
      bots: [bizBot('emp-chat', 'Shift Chat', routes('chat-own', 'pipeline'))],
      agents: [chat('chat-own', 'Shift Chat', 'You answer shift questions.')],
      schedules: [],
    });
    await expect(
      page.getByRole('button', { name: 'New scheduled task' }),
    ).toBeDisabled({ timeout: 15_000 });
  });

  test('only events the Agent takes are offered', async ({ page }) => {
    await open(
      page,
      '/home/digital-employees?id=emp-purchase&section=triggers',
      {
        agents: [
          AGENTS[0],
          { ...AGENTS[1], supported_event_patterns: ['message.*', 'group.*'] },
        ],
      },
    );
    await page
      .getByRole('button', { name: 'Add event trigger' })
      .click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog', { name: 'Add event trigger' });
    await dialog.getByRole('combobox', { name: 'Event' }).click();
    // group.member_joined is handed over already; friend requests are not
    // among the Agent's events.
    await expect(page.getByRole('option')).toHaveCount(1);
    await expect(page.getByRole('option')).toContainText('group.member_left');
  });
});

for (const entry of ['employee', 'bot']) {
  test(`refreshes filtered channel sessions from the ${entry} page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(
      page,
      entry === 'employee'
        ? '/home/digital-employees?id=emp-purchase'
        : '/home/bots?id=bot-chat',
    );
    let filteredReads = 0;
    await page.route('**/api/v1/monitoring/sessions?**', (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (
        params.get('botId') === 'bot-chat' &&
        params.get('userQuery') === 'buyer'
      )
        filteredReads++;
      const sessions =
        filteredReads === 2
          ? [
              {
                session_id: 'person_buyer',
                user_id: 'buyer',
                user_name: 'New buyer session',
                last_activity: '2026-12-09T14:00:00Z',
              },
            ]
          : [];
      return route.fulfill({
        json: { code: 0, data: { sessions, total: sessions.length } },
      });
    });
    if (entry === 'employee') {
      await page.route('**/api/v1/agents/agent-own/runs**', (route) =>
        route.fulfill({
          json: {
            code: 0,
            data: { items: [], total: 0, has_more: false, next_cursor: null },
          },
        }),
      );
      await page.getByRole('tab', { name: 'Run logs' }).click();
    }
    await page.getByRole('tab', { name: 'Sessions', exact: true }).click();
    if (entry === 'employee') {
      await page.getByRole('combobox', { name: 'Channel' }).click();
      await page.getByRole('option', { name: /Chat Bot/ }).click();
    }
    const search = page.getByRole('textbox', { name: 'User ID or name' });
    await search.fill('buyer');
    await search.press('Enter');
    await expect.poll(() => filteredReads).toBe(1);
    const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
    await expect(refresh).toBeEnabled();
    await refresh.focus();
    await refresh.press('Enter');
    await expect.poll(() => filteredReads).toBe(2);
    await expect(search).toHaveValue('buyer');
    await expect(refresh).toBeFocused();
    const session = page.getByRole('button', { name: /New buyer session/ });
    await session.focus();
    await session.press(entry === 'employee' ? 'Enter' : 'Space');
    await expect(session).toHaveAttribute('aria-pressed', 'true');
  });
}

test('keeps the selected run and session while visiting the workbench', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase');
  const run = (id: string, text: string) => ({
    run_id: id,
    binding_id: 'route-agent-own-person',
    runner_id: RUNNER,
    status: 'completed',
    status_reason: 'stop',
    created_at: 1788000000,
    metadata: { event_type: 'message.received', input: { text } },
  });
  const allRuns = [
    run('run-1', 'Check order 1'),
    run('run-2', 'Check order 2'),
  ];
  await page.route('**/api/v1/agents/agent-own/runs**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const runId = path.match(/\/runs\/([^/]+)/)?.[1];
    return route.fulfill({
      json: {
        code: 0,
        data: {
          ...(runId
            ? { run: allRuns.find((item) => item.run_id === runId), items: [] }
            : { items: allRuns, total: allRuns.length }),
          has_more: false,
          next_cursor: null,
        },
      },
    });
  });
  let sessionReads = 0;
  await page.route('**/api/v1/monitoring/sessions?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const buyer =
      params.get('botId') === 'bot-chat' && params.get('userQuery') === 'buyer';
    if (buyer) sessionReads++;
    const sessions = buyer
      ? [
          {
            session_id: 'person_buyer',
            user_id: 'buyer',
            user_name: 'Buyer session',
            last_activity: '2026-12-09T14:00:00Z',
          },
        ]
      : [];
    return route.fulfill({
      json: { code: 0, data: { sessions, total: sessions.length } },
    });
  });
  let reply = 'First reply';
  await page.route('**/api/v1/monitoring/messages?**', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          total: 1,
          messages: [
            {
              id: 'reply',
              timestamp: '2026-12-09T14:00:00Z',
              bot_id: 'bot-chat',
              bot_name: 'Chat Bot',
              pipeline_id: 'agent-own',
              pipeline_name: 'Own Agent',
              message_content: reply,
              session_id: 'person_buyer',
              status: 'success',
              level: 'info',
              platform: 'bot',
              user_id: 'buyer',
              user_name: 'Buyer',
              runner_name: 'local-agent',
              variables: '{}',
              role: 'assistant',
            },
          ],
        },
      },
    }),
  );
  const config = page.getByRole('tab', {
    name: 'Configure & debug',
    exact: true,
  });
  const logs = page.getByRole('tab', { name: 'Run logs', exact: true });
  await logs.click();
  const card = page.getByRole('region', { name: 'Run logs', exact: true });
  const secondRun = card
    .getByTestId('agent-monitoring')
    .getByRole('button')
    .filter({ hasText: 'Check order 2' });
  await secondRun.click();
  await expect(secondRun).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('tab', { name: 'Sessions', exact: true }).click();
  await card.getByRole('combobox', { name: 'Channel' }).click();
  await page.getByRole('option', { name: /Chat Bot/ }).click();
  const search = card.getByRole('textbox', { name: 'User ID or name' });
  await search.fill('buyer');
  await search.press('Enter');
  const session = card.getByRole('button', { name: /Buyer session/ });
  await session.click();
  await expect(card.getByText('First reply')).toBeVisible();
  await expect.poll(() => sessionReads).toBe(1);

  reply = 'Reply sent from the preview';
  await config.click();
  await expect(config).toHaveAttribute('aria-selected', 'true');
  await logs.click();
  await expect(
    card.getByRole('tab', { name: 'Sessions', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(card.getByRole('combobox', { name: 'Channel' })).toContainText(
    'Chat Bot',
  );
  await expect(search).toHaveValue('buyer');
  await expect(session).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByText('Reply sent from the preview')).toBeVisible();
  expect(sessionReads).toBe(2);
  await card.getByRole('tab', { name: 'Runs', exact: true }).click();
  await expect(secondRun).toHaveAttribute('aria-pressed', 'true');
});
test('back visits each employee workbench view once after clicking the tabs', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');
  await card(page, 'Purchase Helper')
    .getByRole('link', { name: /Channels.*Purchase Helper/ })
    .click();
  const config = page.getByRole('tab', {
    name: 'Configure & debug',
    exact: true,
  });
  const logs = page.getByRole('tab', { name: 'Run logs', exact: true });
  await page.route('**/api/v1/agents/agent-own/runs**', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: { items: [], total: 0, has_more: false, next_cursor: null },
      },
    }),
  );
  await logs.click();
  await expect(logs).toHaveAttribute('aria-selected', 'true');
  await config.click();
  await expect(config).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(logs).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(config).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(card(page, 'Purchase Helper')).toBeVisible();
  await page.goForward();
  await expect(config).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(logs).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(config).toHaveAttribute('aria-selected', 'true');
});

test('returns from the full Chat and bot editors to the same employee configuration', async ({
  page,
}) => {
  const employee = 'Shift Chat A';
  await open(page, '/home/digital-employees?id=emp-chat-a', {
    bots: [bizBot('emp-chat-a', employee, routes('chat-own', 'pipeline'))],
    agents: [chat('chat-own', 'Shift Chat', 'Answer shift questions.')],
  });

  await page
    .getByRole('button', { name: 'Processor settings', exact: true })
    .last()
    .click();
  await expect(page.locator('#pipeline-form')).toBeVisible();
  await page.getByRole('tab', { name: 'Run Logs' }).click();
  await page
    .getByRole('button', { name: employee, exact: true })
    .first()
    .click();
  await expect(page.getByTestId('digital-employee-prompt')).toBeVisible();
  await page.getByRole('tab', { name: 'Triggers', exact: true }).click();
  await page
    .getByRole('button', { name: 'Edit routes', exact: true })
    .first()
    .click();
  await expect(page.locator('#bot-form')).toBeVisible();
  await expect(page).toHaveURL(/id=emp-chat-a/);
  const issuer = page.locator('#bot-form input').filter({ visible: true });
  const issuerField = issuer.and(page.locator('[value="demo-mes"]'));
  await issuerField.fill('shift-mes');
  const update = nextRequest(page, 'PUT', '/api/v1/platform/bots/emp-chat-a');
  await page.locator('[data-guide="bot-config-save"]').click();
  expect(body(await update).adapter_config.jwt_issuer).toBe('shift-mes');
  await page
    .locator('#bot-form input[value="shift-mes"]')
    .fill('unsaved-example');

  await page
    .getByRole('button', { name: employee, exact: true })
    .first()
    .click();
  const discard = page.getByRole('alertdialog');
  await discard.getByRole('button', { name: 'Keep editing' }).click();
  await expect(
    page.locator('#bot-form input[value="unsaved-example"]'),
  ).toBeVisible();
  await page
    .getByRole('button', { name: employee, exact: true })
    .first()
    .click();
  await discard.getByRole('button', { name: 'Discard and return' }).click();
  await expect(
    page.getByRole('tab', { name: 'Triggers', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
});

test('edits the workflow start that owns an employee schedule in place', async ({
  page,
}) => {
  const graph = {
    nodes: [
      {
        id: 'manual',
        type: 'start',
        name: 'Manual start',
        config: { type: 'message' },
      },
      {
        id: 'timer',
        type: 'start',
        name: 'Repair timer',
        config: { type: 'schedule', every: 3600, bot_uuid: 'emp-repair' },
      },
    ],
    edges: [],
  };
  const wf = {
    uuid: 'wf-repair',
    name: 'Repair workflow',
    graph,
    timezone: 'Asia/Tokyo',
    is_enabled: true,
  };
  await open(page, '/home/digital-employees?id=emp-repair&section=triggers', {
    workflows: [wf],
    schedules: [
      SCHEDULES[1],
      {
        ...CHANNEL_SCHEDULE,
        name: 'Repair workflow timer',
        owner_type: 'workflow',
        owner_ref: wf.uuid,
        owner_key: 'timer',
        timezone: wf.timezone,
        next_run_at: '2030-04-01T12:00:00Z',
        action_type: 'workflow',
        action_spec: {
          type: 'workflow',
          workflow_uuid: wf.uuid,
          start_step_id: 'timer',
          bot_uuid: 'emp-repair',
        },
      },
    ],
  });
  await page.route('**/wf-repair/versions', (route) =>
    route.fulfill({ json: { code: 0, data: { versions: [{ version: 7 }] } } }),
  );
  await page.route('**/api/v1/workflows/wf-repair', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          workflow:
            route.request().method() === 'PUT'
              ? { ...wf, ...route.request().postDataJSON() }
              : wf,
          issues: [],
        },
      },
    }),
  );
  const search = page.getByRole('searchbox');
  await search.fill('workflow timer');
  await expect(page.getByTestId('schedule-row')).toHaveCount(1);
  const row = page
    .getByRole('listitem')
    .filter({ hasText: 'Repair workflow timer' })
    .last();
  await row.getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(page.getByTestId('trigger-schedule')).toBeVisible();
  const nextRun = new Date('2030-04-01T12:00:00Z').toLocaleString('en-US', {
    timeZone: wf.timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  await expect(
    page.getByTestId('schedule-start-status').getByTitle(nextRun),
  ).toBeVisible();
  await expect(page).toHaveURL(/id=emp-repair/);
  const stepName = page.getByRole('textbox', { name: 'Step name' });
  await expect(stepName).toHaveValue('Repair timer');
  await stepName.fill('Updated repair timer');
  const saved = page.waitForRequest(
    (req) =>
      req.method() === 'PUT' &&
      new URL(req.url()).pathname.endsWith('/wf-repair'),
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const payload = body(await saved);
  expect(payload.expected_version).toBe(7);
  const updated = payload.graph;
  expect(updated.nodes[0]).toEqual(graph.nodes[0]);
  expect(updated.nodes[1].name).toBe('Updated repair timer');
  await page
    .getByRole('button', { name: 'Equipment Repair', exact: true })
    .first()
    .click();
  await expect(search).toHaveValue('workflow timer');
  await expect(page.getByTestId('schedule-row')).toHaveCount(1);
  await expect(row).toBeVisible();
});

test('all configuration sections fit a phone and preview follows orchestration', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/home/digital-employees?id=emp-repair&section=channels');
  const preview = page.getByRole('region', { name: 'Preview and debug' });
  await expect(
    page.getByRole('tab', { name: 'Channels', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.locator('[data-guide="digital-employee-form-debug"]'),
  ).toHaveCount(0);
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  await expect(preview).toBeVisible();
  for (const label of [
    'Channels',
    'Triggers',
    'Access',
    'Workbench connection',
  ]) {
    const tab = page.getByRole('tab', { name: label, exact: true });
    const fits = await tab.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const parent = el.closest('[role=tablist]')!.getBoundingClientRect();
      return (
        r.left >= parent.left - 1 &&
        r.right <= Math.min(innerWidth, parent.right) + 1
      );
    });
    expect(fits).toBeTruthy();
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(preview).toHaveCount(0);
  }
});

test('a failed employee list retries without showing a misleading empty list', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');
  const endpoint = '**/api/v1/platform/bots';
  await page.route(endpoint, (route) =>
    route.fulfill({
      status: 503,
      json: { code: 'unavailable', msg: 'Unavailable' },
    }),
  );
  await page.reload();
  const retry = page.getByRole('alert').getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  await page.unroute(endpoint);
  await retry.click();
  await expect(
    page.getByRole('heading', { name: 'Equipment Repair' }),
  ).toBeVisible();
});

test('retrying connection settings retains the draft employee', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');
  const endpoint = '**/api/v1/platform/adapters/bizsystem';
  await page.route(endpoint, (r) =>
    r.fulfill({
      status: 503,
      json: { code: 'unavailable', msg: 'Unavailable' },
    }),
  );
  await page.getByRole('link', { name: 'New Digital employees' }).click();
  const dialog = page.getByRole('dialog', { name: 'New digital employee' });
  await dialog.getByLabel('Name').fill('Draft identity');
  await expect(
    dialog.getByRole('button', { name: 'Create', exact: true }),
  ).toBeDisabled();
  await page.unroute(endpoint);
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(
    dialog.getByRole('button', { name: 'Create', exact: true }),
  ).toBeEnabled();
  await expect(dialog.getByLabel('Name')).toHaveValue('Draft identity');
});

test('keeps the basic information draft until a pending save finishes', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase');
  const prompt = page.getByTestId('digital-employee-prompt');
  await prompt.fill('Unsaved identity draft');
  await page.getByRole('button', { name: 'Edit basic information' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit basic information' });
  const name = dialog.getByLabel('Name', { exact: true });
  const description = dialog.getByLabel('Description', { exact: true });
  await name.fill('Receiving planner');
  await description.fill('Coordinates incoming orders');
  const endpoint = '**/api/v1/platform/bots/emp-purchase';
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    await pending;
    await route.fulfill({
      status: 503,
      json: { code: 'unavailable', msg: 'Try again' },
    });
  });
  const save = dialog.getByRole('button', { name: 'Save', exact: true });
  try {
    await save.click();
    await expect(name).not.toBeEditable();
    await expect(description).not.toBeEditable();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByText('Try again', { exact: true })).toBeVisible();
  await expect(name).toHaveValue('Receiving planner');
  await expect(description).toHaveValue('Coordinates incoming orders');
  await page.unroute(endpoint);
  await name.fill('Shift planner');
  const write = nextRequest(page, 'PUT', '/api/v1/platform/bots/emp-purchase');
  await save.click();
  expect(body(await write)).toEqual({
    name: 'Shift planner',
    description: 'Coordinates incoming orders',
  });
  await expect(
    page.getByRole('heading', { name: 'Shift planner', level: 1 }),
  ).toBeVisible();
  await expect(prompt).toHaveValue('Unsaved identity draft');
});

test('saved changes open the requested editor, failed saves retain the draft', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase');
  const prompt = page.getByTestId('digital-employee-prompt');
  await prompt.fill('Keep these changes');
  const openProcessor = page
    .getByRole('button', { name: 'Processor settings', exact: true })
    .last();
  await openProcessor.click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('button', { name: 'Keep editing' }).click();
  await expect(openProcessor).toBeFocused();
  await expect(prompt).toHaveValue('Keep these changes');
  await openProcessor.click();
  const endpoint = '**/api/v1/agents/agent-own';
  await page.route(endpoint, (r) =>
    r.request().method() === 'PUT'
      ? r.fulfill({
          status: 503,
          json: { code: 'unavailable', msg: 'Try again' },
        })
      : r.fallback(),
  );
  await confirm.getByRole('button', { name: 'Save and continue' }).click();
  await expect(confirm.getByRole('alert')).toBeVisible();
  await page.unroute(endpoint);
  const update = nextRequest(page, 'PUT', '/api/v1/agents/agent-own');
  await confirm.getByRole('button', { name: 'Save and continue' }).click();
  expect(
    body(await update).config.runner_config[RUNNER].prompt[0].content,
  ).toBe('Keep these changes');
  await expect(page.locator('#agent-form')).toBeVisible();
  await expect(confirm).toHaveCount(0);
});

test('changing access retains connection values already persisted on apply failure', async ({
  page,
}) => {
  await open(
    page,
    '/home/digital-employees?id=emp-purchase&section=connection',
  );
  const issuer = page
    .getByText('jwt_issuer', { exact: true })
    .locator('xpath=following::input[1]');
  await issuer.fill('updated-issuer');
  const endpoint = '**/api/v1/platform/bots/emp-purchase';
  await page.route(endpoint, (r) =>
    r.request().method() === 'PUT'
      ? r.fulfill({
          status: 400,
          json: {
            code: 'bot_apply_failed',
            msg: 'Adapter unavailable',
            data: { uuid: 'emp-purchase' },
          },
        })
      : r.fallback(),
  );
  await page.getByRole('button', { name: 'Edit routes', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Save and continue' })
    .click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(saveButton(page)).toBeDisabled();
  await page.unroute(endpoint);
  await page.getByRole('tab', { name: 'Access', exact: true }).click();
  const req = nextRequest(page, 'PUT', '/api/v1/platform/bots/emp-purchase');
  await page.getByRole('radio', { name: /All employees/i }).click();
  expect(body(await req).adapter_config).toMatchObject({
    jwt_issuer: 'updated-issuer',
    employee_access: 'all',
  });
});
