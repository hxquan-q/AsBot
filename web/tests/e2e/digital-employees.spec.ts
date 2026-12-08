import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import { installLangBotApiMocks } from './fixtures/langbot-api';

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

async function open(page: Page, path: string) {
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
  });
  await page.goto(path);
}

function body(request: Request) {
  return JSON.parse(request.postData() || '{}');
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

  const grant = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname ===
        '/api/v1/workbench/admin/roles/1/bots',
  );
  await inspector.click();
  expect(body(await grant).bot_uuids).toEqual(['emp-repair', 'emp-purchase']);
  await expect(inspector).toBeChecked();
  await expect(page.getByText('"Inspector" can now use it')).toBeVisible();

  const revoke = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname ===
        '/api/v1/workbench/admin/roles/1/bots',
  );
  await inspector.click();
  expect(body(await revoke).bot_uuids).toEqual(['emp-repair']);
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
