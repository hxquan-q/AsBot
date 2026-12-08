import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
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
    adapter_config: { ...CONNECTION, employee_access: 'all' },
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
  {
    uuid: 'bot-chat',
    name: 'Chat Bot',
    adapter: 'playwright-adapter',
    event_bindings: routes('agent-own'),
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
    withBizSystemAdapter: true,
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

async function openDelete(page: Page, name: string) {
  const card = page
    .getByTestId('digital-employee-card')
    .filter({ hasText: name });
  await card.getByRole('button', { name: 'More actions' }).click({
    timeout: 15_000,
  });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  return page.getByRole('dialog', { name: `Delete "${name}"?` });
}

test('the list shows the business system bots with their access and shared settings', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');

  const sidebar = page.locator('[data-slot="sidebar"]');
  await expect(
    sidebar.getByRole('link', { name: 'Digital employees' }),
  ).toBeVisible();
  await expect(sidebar.getByText('Advanced', { exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Bots' })).toBeVisible();

  const cards = page.getByTestId('digital-employee-card');
  // The lazily loaded page can take a while under parallel load.
  await expect(cards).toHaveCount(3, { timeout: 15_000 });
  await expect(page.getByTestId('digital-employee-count')).toHaveText('3');
  await expect(cards.filter({ hasText: 'Chat Bot' })).toHaveCount(0);

  const repair = cards.filter({ hasText: 'Equipment Repair' });
  await expect(repair).toContainText('Maintenance');
  await expect(repair.getByTestId('digital-employee-access')).toHaveText(
    'Roles: Inspector',
  );
  await expect(repair.getByTestId('digital-employee-shared')).toHaveText(
    'Settings shared with other digital employees: 1',
  );

  const quality = cards.filter({ hasText: 'Quality Inspector' });
  await expect(quality.getByTestId('digital-employee-access')).toHaveText(
    'All employees',
  );
  await expect(quality.getByTestId('digital-employee-shared')).toBeVisible();

  // Its Agent is also used by a bot of another channel.
  const purchase = cards.filter({ hasText: 'Purchase Helper' });
  await expect(purchase.getByTestId('digital-employee-access')).toHaveText(
    'Not granted to any role',
  );
  await expect(purchase.getByTestId('digital-employee-shared')).toHaveText(
    'Settings shared with other bots: 1',
  );

  await page.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: 'Maintenance' }).click();
  await expect(cards).toHaveCount(1);
});

test('creating a digital employee makes one Agent and one bot routed to it', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');
  await page.getByRole('button', { name: 'New digital employee' }).click();
  const dialog = page.getByRole('dialog', { name: 'New digital employee' });

  await dialog.getByLabel('Name').fill('Line Planner');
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

  const agentRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/v1/agents',
  );
  const botRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/v1/platform/bots',
  );
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();

  const createdAgent = body(await agentRequest);
  expect(createdAgent.kind).toBe('agent');
  expect(createdAgent.name).toBe('Line Planner');
  expect(createdAgent.config.runner.id).toBe(RUNNER);
  expect(createdAgent.config.runner_config[RUNNER].prompt).toEqual([
    {
      role: 'system',
      content: expect.stringContaining('only that you are Line Planner'),
    },
  ]);

  const createdBot = body(await botRequest);
  expect(createdBot.adapter).toBe('bizsystem');
  expect(createdBot.adapter_config).toMatchObject({
    ...CONNECTION,
    employee_access: 'assigned',
  });
  expect(createdBot.event_bindings).toHaveLength(2);
  for (const binding of createdBot.event_bindings) {
    expect(binding).toMatchObject({
      event_pattern: 'message.received',
      target_type: 'agent',
      target_uuid: 'pipeline-1',
    });
  }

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
  await prompt.fill('You are Purchase Helper. Check every order twice.');
  await expect(page.getByTestId('digital-employee-save-state')).toHaveText(
    'Unsaved changes',
  );

  const saveRequest = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname === '/api/v1/agents/agent-own',
  );
  await page.getByTestId('digital-employee-save').click();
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
  await expect(page.getByTestId('digital-employee-save-state')).toHaveText(
    'All changes saved',
  );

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
  // The model row names the chosen model and counts its fallbacks.
  await expect(
    page.locator('[data-policy-setting="model"] [data-policy-summary]'),
  ).toHaveText('Valid Mock Model +1 fallback');

  // Copying reloads the page, so it waits for unsaved edits to be saved.
  const makeCopy = banner.getByRole('button', { name: 'Make its own copy' });
  const prompt = page.getByTestId('digital-employee-prompt');
  await prompt.fill('You repair equipment.');
  await expect(makeCopy).toBeDisabled();
  await expect(banner).toContainText('Save your changes first');
  await prompt.fill('You are a helpful assistant.');
  await expect(makeCopy).toBeEnabled();

  const botUpdates: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'PUT' && path.startsWith('/api/v1/platform/bots/'))
      botUpdates.push(path);
  });
  const copyRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/v1/agents',
  );
  const rebindRequest = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname === '/api/v1/platform/bots/emp-repair',
  );
  await banner.getByRole('button', { name: 'Make its own copy' }).click();

  const copy = body(await copyRequest);
  expect(copy.name).toBe('Equipment Repair');
  expect(copy.config).toEqual(AGENTS[0].config);
  const rebound = body(await rebindRequest);
  expect(rebound.event_bindings).toEqual([
    { ...routes('agent-shared')[0], target_uuid: 'pipeline-1' },
  ]);

  await expect(banner).toHaveCount(0);
  expect(botUpdates).toEqual(['/api/v1/platform/bots/emp-repair']);

  // The other digital employee still uses the shared Agent.
  await page.goto('/home/digital-employees');
  const quality = page
    .getByTestId('digital-employee-card')
    .filter({ hasText: 'Quality Inspector' });
  await expect(quality).toBeVisible({ timeout: 15_000 });
  await expect(quality.getByTestId('digital-employee-shared')).toHaveCount(0);
});

test('roles are granted from the access tab without dropping their other digital employees', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase&tab=access');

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
  const access = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname === '/api/v1/platform/bots/emp-purchase',
  );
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

test('below the wide layout the preview opens from the tabs row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page, '/home/digital-employees?id=emp-purchase');

  const toggle = page.getByTestId('digital-employee-preview-toggle');
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  const middle = async (locator: Locator) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error('Not laid out');
    return box.y + box.height / 2;
  };
  // Same row: the vertical centers line up.
  expect(
    Math.abs(
      (await middle(page.getByRole('tablist'))) - (await middle(toggle)),
    ),
  ).toBeLessThan(8);

  await toggle.click();
  const sheet = page.getByRole('dialog', { name: 'Preview and debug' });
  const run = debugRun(page);
  await sheet.getByRole('textbox', { name: 'Message' }).fill('Hello');
  await sheet.getByRole('button', { name: 'Send' }).click();
  expect(body(await run).text).toBe('Hello');
  await expect(sheet.getByTestId('chat-preview-message')).toHaveText(['Hello']);
});

test.describe('deleting a digital employee', () => {
  const solo = bizBot('emp-solo', 'Shift Planner', routes('agent-solo'));
  const soloAgent = agent('agent-solo', 'Shift Agent', 'You plan shifts.');

  test('also deletes an Agent only it uses, when asked', async ({ page }) => {
    await open(page, '/home/digital-employees', {
      bots: [solo],
      agents: [soloAgent],
    });
    const dialog = await openDelete(page, 'Shift Planner');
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
    await expect(page.getByTestId('digital-employee-card')).toHaveCount(0);
  });

  test('keeps an Agent other bots use and never offers to delete it', async ({
    page,
  }) => {
    await open(page, '/home/digital-employees');
    const dialog = await openDelete(page, 'Equipment Repair');
    await expect(dialog).toContainText(
      'Its settings are kept because "Quality Inspector" still use them.',
    );
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);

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

  test('keeps a Chat even when only it uses one', async ({ page }) => {
    await open(page, '/home/digital-employees', {
      bots: [bizBot('emp-chat', 'Shift Chat', routes('chat-own', 'pipeline'))],
      agents: [chat('chat-own', 'Shift Chat', 'You answer shift questions.')],
    });
    const dialog = await openDelete(page, 'Shift Chat');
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
    const dialog = await openDelete(page, 'Shift Planner');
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

test('duplicating a digital employee copies its Agent and routes the copy to it', async ({
  page,
}) => {
  await open(page, '/home/digital-employees');
  const card = page
    .getByTestId('digital-employee-card')
    .filter({ hasText: 'Purchase Helper' });
  await card.getByRole('button', { name: 'More actions' }).click({
    timeout: 15_000,
  });
  const agentRequest = nextRequest(page, 'POST', '/api/v1/agents');
  const botRequest = nextRequest(page, 'POST', '/api/v1/platform/bots');
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();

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
    event_bindings: [{ ...route, target_uuid: 'pipeline-1' }],
  });
  expect(copiedBot.event_bindings[0].id).toBeUndefined();
  await expect(page).toHaveURL(/\/home\/digital-employees\?id=bot-1/);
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
  await page.getByTestId('digital-employee-save').click();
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

test('a failed bot creation removes the Agent made for it', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?action=create');
  await page.route('**/api/v1/platform/bots', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            code: -1,
            msg: 'The bot service is unavailable.',
            data: null,
          }),
        })
      : route.fallback(),
  );
  const dialog = page.getByRole('dialog', { name: 'New digital employee' });
  await dialog.getByLabel('Name').fill('Line Planner', { timeout: 15_000 });
  const rollback = nextRequest(page, 'DELETE', '/api/v1/agents/pipeline-1');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await rollback;
  await expect(
    page.getByText('Could not create the digital employee'),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/action=create/);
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
  await expect(page.getByTestId('digital-employee-save')).toHaveCount(0);
  await expect(page.getByTestId('digital-employee-masked')).toHaveText(
    'Viewing this needs the manage permission.',
  );
  await expect(page.getByText('Uncategorized')).toHaveCount(0);

  // Sections still open to be read.
  const tools = page.locator('[data-policy-setting="tools"] > button');
  await tools.click();
  await expect(tools).toHaveAttribute('data-state', 'open');
  await expect(page.getByRole('link', { name: 'Manage tools' })).toBeVisible();

  const preview = page.getByRole('region', { name: 'Preview and debug' });
  const composer = preview.getByRole('textbox', { name: 'Message' });
  await expect(composer).toBeEnabled();
  const run = debugRun(page);
  await composer.fill('Hello');
  await composer.press('Enter');
  expect(body(await run).text).toBe('Hello');

  await page.getByRole('tab', { name: 'Connection' }).click();
  await expect(page.getByTestId('digital-employee-masked')).toHaveText(
    'Viewing this needs the manage permission.',
  );
  await expect(page.getByText('jwt_issuer', { exact: true })).toHaveCount(0);
});

test('saving the connection sends the whole adapter config', async ({
  page,
}) => {
  await open(page, '/home/digital-employees?id=emp-purchase&tab=connection');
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
  await page.getByTestId('digital-employee-save').click();
  const saved = body(await saveRequest);
  expect(saved.adapter_config).toMatchObject({
    ...BOTS[2].adapter_config,
    jwt_issuer: 'demo-mes-2',
  });
  await expect(page.getByTestId('digital-employee-save-state')).toHaveText(
    'All changes saved',
  );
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
