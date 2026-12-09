import { expect, test, type Page } from '@playwright/test';

import {
  installLangBotApiMocks,
  makeWorkspaceEntry,
} from './fixtures/langbot-api';

const EMPLOYEE = { user_id: 'demo-0001', user_name: 'Demo Employee' };

/**
 * The employee workbench API: `employee` decides whether the signed-in
 * account is an employee, `workspaces` whether it belongs to a Workspace.
 */
async function mockWorkbench(
  page: Page,
  {
    employee,
    workspaces,
    cloud = false,
  }: { employee: boolean; workspaces?: boolean; cloud?: boolean },
) {
  const logins: unknown[] = [];
  await page.route('**/api/v1/workbench/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(
      '/api/v1/workbench',
      '',
    );
    if (path === '/auth/login') {
      const body = route.request().postDataJSON();
      logins.push(body);
      if (body.password !== 'right-password')
        return route.fulfill({
          status: 401,
          json: { code: 'invalid_credentials', msg: 'wrong' },
        });
      return route.fulfill({
        json: {
          code: 0,
          data: { token: 'employee-token', employee: EMPLOYEE },
        },
      });
    }
    // Cloud deployments have no employee accounts.
    if (cloud)
      return route.fulfill({
        status: 400,
        json: { code: 'not_supported', msg: 'local mode only' },
      });
    if (!employee)
      return route.fulfill({
        status: 403,
        json: { code: 'not_employee', msg: 'the account is not an employee' },
      });
    const data: Record<string, unknown> = {
      '/me': EMPLOYEE,
      '/bots': { bots: [] },
      '/tasks': { tasks: [] },
      '/schedules': { schedules: [] },
      '/artifacts': { artifacts: [] },
    };
    return route.fulfill({ json: { code: 0, data: data[path] ?? {} } });
  });
  if (workspaces === false)
    await page.route('**/api/v1/workspaces/bootstrap', (route) =>
      route.fulfill({ json: { code: 0, data: { workspaces: [] } } }),
    );
  return logins;
}

test('an employee signs in with an employee ID and lands on the workbench', async ({
  page,
}) => {
  await installLangBotApiMocks(page);
  const logins = await mockWorkbench(page, {
    employee: true,
    workspaces: false,
  });

  // The old workbench address leads to the shared login page.
  await page.goto('/workbench/login');
  await expect(page).toHaveURL(/\/login$/);
  const account = page.getByPlaceholder('Enter your email or employee ID');
  await account.fill('demo-0001');
  await page.getByPlaceholder('Enter password').fill('wrong-password');
  await page.getByRole('button', { name: 'Login with password' }).click();
  await expect(
    page.getByText('The employee ID or password is incorrect.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByPlaceholder('Enter password').fill('right-password');
  await page.getByRole('button', { name: 'Login with password' }).click();
  await expect(page).toHaveURL(/\/workbench$/);
  expect(logins).toEqual([
    { user_id: 'demo-0001', password: 'wrong-password' },
    { user_id: 'demo-0001', password: 'right-password' },
  ]);
  // One session key for the whole product.
  const keys = await page.evaluate(() => ({
    token: localStorage.getItem('token'),
    workbench: localStorage.getItem('workbench_token'),
  }));
  expect(keys).toEqual({ token: 'employee-token', workbench: null });

  // The administration pages send an employee account to the workbench. The
  // page is opened in the app: a fresh load would rerun the mocks' init
  // script, which signs an unauthenticated fixture out.
  await page.evaluate(() => {
    history.pushState(null, '', '/home/bots');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/\/workbench$/);
  await expect(page.getByTestId('workbench-rail')).toBeVisible();
});

test('an entry with "@" must be a valid email', async ({ page }) => {
  await installLangBotApiMocks(page);
  const logins = await mockWorkbench(page, { employee: true });
  await page.goto('/login');
  await page
    .getByPlaceholder('Enter your email or employee ID')
    .fill('not@valid');
  await page.getByPlaceholder('Enter password').fill('password');
  await page.getByRole('button', { name: 'Login with password' }).click();
  await expect(
    page.getByText('Please enter a valid email address'),
  ).toBeVisible();
  expect(logins).toEqual([]);
});

test('an administrator opening the workbench lands on the administration pages', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: false });
  await page.goto('/workbench');
  await expect(page).toHaveURL(/\/home(?:\/monitoring)?$/);
  await expect(
    page
      .locator('[data-slot="sidebar"]')
      .getByRole('link', { name: 'Dashboard' }),
  ).toBeVisible();
  await expect(page.getByText('not an employee')).toHaveCount(0);
});

test('an account that is neither an employee nor a member sees why and can sign out', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: false, workspaces: false });
  // Like the server, the token check fails once the token is gone.
  await page.route('**/api/v1/user/check-token', (route) =>
    route.request().headers().authorization
      ? route.fallback()
      : route.fulfill({ status: 401, json: { code: -1, msg: 'no token' } }),
  );
  await page.goto('/workbench');
  await expect(
    page.getByText(
      'This account is neither an employee nor a member of a workspace.',
      { exact: false },
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('in cloud mode an account without a Workspace sees why instead of an error', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, {
    employee: false,
    workspaces: false,
    cloud: true,
  });
  await page.goto('/workbench');
  await expect(
    page.getByText(
      'This account is neither an employee nor a member of a workspace.',
      { exact: false },
    ),
  ).toBeVisible();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
});

test('a support admin opening the workbench keeps the session and lands on /home', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    storage: {
      authPrincipalType: 'support_admin',
      langbot_active_workspace_uuid: 'workspace-playwright',
    },
  });
  let workbenchCalls = 0;
  await page.route('**/api/v1/workbench/**', (route) => {
    workbenchCalls++;
    // As the server does for a support admin token on account routes.
    return route.fulfill({
      status: 401,
      json: { code: 'invalid_authentication', msg: 'denied' },
    });
  });
  await page.goto('/workbench');
  await expect(page).toHaveURL(/\/home(?:\/monitoring)?$/);
  expect(workbenchCalls).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(
    'playwright-token',
  );
});

test('settings sections are pages of the navigation', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/provider/providers', (route) =>
    route.fulfill({ json: { code: 0, data: { providers: [] } } }),
  );
  await page.goto('/home/bots');
  await page.getByRole('link', { name: 'Models', exact: true }).click();
  await expect(page).toHaveURL(/\/home\/settings\/models$/);
  await expect(
    page.locator('[data-slot="page-header"]').getByRole('heading'),
  ).toHaveText('Models');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Models', exact: true }),
  ).toHaveAttribute('data-active', 'true');

  await page.goto('/home/settings');
  await expect(page).toHaveURL(/\/home\/settings\/workspace$/);
  await page.goto('/home/settings/no-such-section');
  await expect(page).toHaveURL(/\/home\/settings\/workspace$/);

  // Links with ?action= still open the section over the current page.
  await page.goto('/home/bots?action=showModelSettings');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(/\/home\/bots\?action=showModelSettings$/);
});

test('list pages show cards, search and the create action', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/platform/bots', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          bots: [
            {
              uuid: 'bot-a',
              name: 'Support Bot',
              description: 'Answers questions',
              adapter: 'aiocqhttp',
              enable: true,
              updated_at: '2026-12-01T00:00:00Z',
            },
            {
              uuid: 'bot-b',
              name: 'Paused Bot',
              description: '',
              adapter: 'aiocqhttp',
              enable: false,
              updated_at: '2026-12-02T00:00:00Z',
            },
          ],
        },
      },
    }),
  );
  await page.goto('/home/bots');
  const cards = page.locator('[data-slot="entity-card"]');
  await expect(cards).toHaveCount(2);
  // The most recently edited comes first; a disabled bot says so.
  await expect(cards.first()).toContainText('Paused Bot');
  await expect(cards.first()).toContainText('Disabled');
  await expect(page.getByRole('link', { name: 'New Bots' })).toHaveAttribute(
    'href',
    '/home/bots?id=new',
  );

  await page.getByRole('searchbox', { name: 'Search' }).fill('zzz');
  await expect(cards).toHaveCount(0);
  await expect(page.getByText('No matching results')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Search' }).fill('support');
  await expect(cards).toHaveCount(1);

  await cards.getByRole('link').click();
  await expect(page).toHaveURL(/\/home\/bots\?id=bot-a$/);

  // Pages that only had a "select from the sidebar" placeholder lead to lists.
  await page.goto('/home/workflows');
  await expect(page).toHaveURL(/\/home\/agents$/);
  await page.goto('/home/mcp');
  await expect(page).toHaveURL(/\/home\/extensions$/);
});

test('everyday creation actions stay visible and advanced creation is keyboard accessible', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto('/home');
  await page.getByTestId('sidebar-create-button').click();
  const menu = page.getByTestId('sidebar-create-menu');
  await expect(menu.locator('[data-create-option]:visible')).toHaveCount(3);
  const advanced = menu.locator('summary');
  await advanced.focus();
  await advanced.press('Enter');
  await expect(menu.locator('[data-create-option]:visible')).toHaveCount(8);
  await menu.locator('[data-create-option="bot"]').click();
  await expect(page).toHaveURL(/id=new$/);
});

test('an employee can recover the entire gallery after a search within a category', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true });
  await page.route('**/api/v1/workbench/bots', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          bots: ['Assembly', 'Purchasing'].map((category) => ({
            uuid: category,
            name: category,
            category,
            kind: 'digital_employee',
            description: '',
            starter_prompts: [],
          })),
        },
      },
    }),
  );
  await page.goto('/workbench/bots');
  const all = page.getByRole('radio', { name: /^All/ });
  await all.focus();
  await all.press('ArrowRight');
  const assembly = page.getByRole('radio', { name: 'Assembly' });
  await expect(assembly).toBeFocused();
  await expect(assembly).toBeChecked();
  await expect(page.getByTestId('workbench-employee-card')).toHaveCount(1);
  await page.getByRole('searchbox').fill('unmatched');
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.getByTestId('workbench-employee-card')).toHaveCount(2);
});

for (const manage of [false, true]) {
  test(
    'editing from the employee workbench follows resource.manage: ' + manage,
    async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const workspace = makeWorkspaceEntry(
        'workspace-playwright',
        'Workbench workspace',
        'local',
      );
      const employee = {
        uuid: 'wb-editor-demo',
        name: 'Line Planner',
        description: '',
        kind: 'digital_employee',
        category: null,
        starter_prompts: [],
      };
      await installLangBotApiMocks(page, {
        authenticated: true,
        storage: { langbot_sidebar_guide_v3: '0' },
        workspaces: [
          {
            ...workspace,
            permissions: manage
              ? workspace.permissions
              : ['resource.view', 'workspace.view'],
          },
        ],
        withBizSystemAdapter: true,
        bots: [
          {
            uuid: employee.uuid,
            name: employee.name,
            adapter: 'bizsystem',
            enable: true,
            adapter_config: {},
            event_bindings: [],
          },
        ],
      });
      await mockWorkbench(page, { employee: true });
      await page.route('**/api/v1/workbench/bots', (route) =>
        route.fulfill({ json: { code: 0, data: { bots: [employee] } } }),
      );
      await page.route('**/api/v1/workbench/bots/*/capabilities', (route) =>
        route.fulfill({
          json: {
            code: 0,
            data: {
              skills: [],
              knowledge_bases: [],
              tools: [],
              month_tokens: { used: 0, limit: 0 },
            },
          },
        }),
      );
      await page.goto('/workbench/bots');
      await expect(page.getByTestId('workbench-employee-card')).toContainText(
        employee.name,
      );
      await expect(page.getByTestId('workbench-bot-new')).toHaveCount(
        manage ? 1 : 0,
      );
      if (manage) {
        await page.getByTestId('workbench-bot-new').click();
        await expect(page.locator('#digital-employee-name')).toBeVisible();
        await expect(page.getByTestId('sidebar-guide')).toHaveCount(0);
      }
      await page.goto('/workbench/bots/' + employee.uuid);
      await expect(page.getByTestId('workbench-bot-detail')).toBeVisible();
      const avatar = page.getByTestId('workbench-bot-change-avatar');
      if (manage) {
        await avatar.click();
        await expect(page).toHaveURL(/id=wb-editor-demo#workbench-avatar$/);
        await expect(
          page.locator('[data-policy-setting="workbench"] button').first(),
        ).toHaveAttribute('aria-expanded', 'true');
        const picker = page.locator('#workbench-avatar');
        await expect(page.getByTestId('sidebar-guide')).toHaveCount(0);
        await expect(picker).toBeInViewport();
        await expect(picker.getByRole('button').first()).toBeFocused();
        await page.getByTestId('shell-sidebar-trigger').click();
        await page
          .getByRole('link', { name: 'Dashboard', exact: true })
          .click();
        await expect(
          page.getByTestId('sidebar-guide').getByRole('dialog'),
        ).toBeVisible();
        await page.goBack();
        await expect(page.getByTestId('sidebar-guide')).toHaveCount(0);
        await expect(
          page.locator('[data-mobile="true"][data-slot="sidebar"]'),
        ).toHaveCount(0);
        await expect(picker.getByRole('button').first()).toBeVisible();
        await picker.getByRole('button').first().click({ trial: true });
      } else {
        await expect(avatar).toHaveCount(0);
      }
    },
  );
}

test('workbench retries the employee list without losing a prepared message or attachment', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
  let available = false;
  const bot = {
    uuid: 'qa-line',
    name: 'Line Planner',
    kind: 'digital_employee',
    description: '',
    category: null,
    starter_prompts: [],
  };
  await page.route('**/api/v1/workbench/bots', (route) =>
    available
      ? route.fulfill({ json: { code: 0, data: { bots: [bot] } } })
      : route.fulfill({ status: 503, json: { code: 'unavailable' } }),
  );
  await page.goto('/workbench');
  const problem = page
    .getByRole('alert')
    .filter({ has: page.getByRole('button', { name: 'Retry' }) });
  await expect(problem).toBeVisible();
  const composer = page.getByTestId('workbench-composer');
  const draft = composer.getByRole('textbox');
  await draft.fill('Check the receipt');
  await composer.locator('input[type=file]').setInputFiles({
    name: 'receipt.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Test receipt'),
  });
  await expect(page.getByTestId('workbench-send')).toBeDisabled();
  await draft.press('Enter');
  await expect(draft).toHaveValue('Check the receipt');
  await problem.getByRole('button', { name: 'Retry' }).click();
  await expect(problem.getByRole('button', { name: 'Retry' })).toBeEnabled();
  available = true;
  await problem.getByRole('button', { name: 'Retry' }).click();
  await expect(problem).toHaveCount(0);
  await expect(page.getByTestId('workbench-employee-picker')).toContainText(
    bot.name,
  );
  await expect(draft).toHaveValue('Check the receipt');
  await expect(page.getByTestId('workbench-composer-files')).toContainText(
    'receipt.txt',
  );
  await expect(page.getByTestId('workbench-send')).toBeEnabled();
});

test('a failed gallery recovers to the genuine empty state and keeps the search', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
  let available = false;
  await page.route('**/api/v1/workbench/bots', (route) =>
    available
      ? route.fulfill({ json: { code: 0, data: { bots: [] } } })
      : route.fulfill({ status: 500, json: { code: 'unavailable' } }),
  );
  await page.goto('/workbench/bots');
  const problem = page
    .getByRole('alert')
    .filter({ has: page.getByRole('button', { name: 'Retry' }) });
  await expect(problem).toBeVisible();
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  const search = page.getByRole('searchbox');
  await search.fill('Line');
  available = true;
  await problem.getByRole('button', { name: 'Retry' }).click();
  await expect(problem).toHaveCount(0);
  await expect(search).toHaveValue('Line');
  await expect(
    page.locator('#workbench-main [data-slot="empty-state"]'),
  ).toBeVisible();
});

test('another tab switching accounts replaces the employee list and unsent draft', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('qa-workbench-started')) {
      sessionStorage.setItem('qa-workbench-started', 'true');
      localStorage.setItem('token', 'qa-first');
      localStorage.setItem('langbot_language', 'en-US');
    }
  });
  await mockWorkbench(page, { employee: true, workspaces: false });
  await page.route('**/api/v1/workbench/bots', (route) => {
    const first = route.request().headers().authorization === 'Bearer qa-first';
    return route.fulfill({
      json: {
        code: 0,
        data: {
          bots: [
            {
              uuid: first ? 'bot-one' : 'bot-two',
              name: first ? 'First helper' : 'Second helper',
              kind: 'digital_employee',
              category: null,
              description: '',
              starter_prompts: [],
            },
          ],
        },
      },
    });
  });
  await page.goto('/workbench');
  const picker = page.getByTestId('workbench-employee-picker');
  const draft = page.getByTestId('workbench-composer').getByRole('textbox');
  await expect(picker).toContainText('First helper');
  await draft.fill('First account only');
  const other = await context.newPage();
  await other.route('**/qa-session', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Session fixture</title>',
    }),
  );
  await other.goto('/qa-session');
  await other.evaluate(() => localStorage.setItem('token', 'qa-second'));
  await expect(picker).toContainText('Second helper');
  await expect(draft).toHaveValue('');
  await other.close();
});

test('a background list failure keeps the last selection until the next successful read', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
  let state: 'ready' | 'failed' | 'empty' = 'ready';
  const bot = {
    uuid: 'qa-cached',
    name: 'Assigned helper',
    kind: 'digital_employee',
    description: '',
    category: null,
    starter_prompts: [],
  };
  await page.route('**/api/v1/workbench/bots', (route) =>
    state === 'failed'
      ? route.fulfill({ status: 503, json: { code: 'unavailable' } })
      : route.fulfill({
          json: { code: 0, data: { bots: state === 'ready' ? [bot] : [] } },
        }),
  );
  await page.goto('/workbench');
  const picker = page.getByTestId('workbench-employee-picker');
  await expect(picker).toContainText(bot.name);
  const draft = page.getByTestId('workbench-composer').getByRole('textbox');
  await draft.fill('Keep my draft');
  for (const next of ['failed', 'empty'] as const) {
    state = next;
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v1/workbench/bots',
    );
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    );
    await response;
    if (next === 'failed') {
      await expect(picker).toContainText(bot.name);
      await expect(page.getByRole('alert')).toHaveCount(0);
    } else {
      await expect(page.getByTestId('workbench-send')).toBeDisabled();
      await expect(picker).not.toContainText(bot.name);
    }
    await expect(draft).toHaveValue('Keep my draft');
  }
});

test('task search retries an unreadable list without losing the query or treating it as empty', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
  const now = new Date().toISOString();
  let mode: 'failed' | 'ready' | 'empty' = 'failed';
  await page.route('**/api/v1/workbench/tasks', (route) =>
    mode === 'failed'
      ? route.fulfill({ status: 503, json: { code: 'unavailable' } })
      : route.fulfill({
          json: {
            code: 0,
            data: {
              tasks:
                mode === 'ready'
                  ? [
                      {
                        uuid: 'qa-task',
                        bot_uuid: 'qa-bot',
                        title: 'Receiving report',
                        created_at: now,
                        updated_at: now,
                      },
                    ]
                  : [],
            },
          },
        }),
  );
  await page.goto('/workbench');
  await expect(page.getByTestId('workbench-greeting')).toBeVisible();
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('workbench-palette');
  const search = palette.getByRole('combobox');
  await search.fill('Receiving');
  const problem = palette.getByRole('alert');
  await expect(problem).toBeVisible();
  await expect(palette.getByText('No matches', { exact: true })).toHaveCount(0);
  mode = 'ready';
  await problem.getByRole('button', { name: 'Retry' }).press('Enter');
  await expect(search).toHaveValue('Receiving');
  await expect(search).toBeFocused();
  await expect(
    palette.getByRole('option', { name: /Receiving report/ }),
  ).toBeVisible();
  await expect(problem).toHaveCount(0);
  await page.keyboard.press('Escape');
  if (!(await page.getByTestId('workbench-rail').isVisible()))
    await page.getByTestId('shell-sidebar-trigger').click();
  const row = page
    .getByTestId('workbench-task-row')
    .filter({ hasText: 'Receiving report' });
  await expect(row).toBeVisible();
  mode = 'failed';
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  const rail = page.getByTestId('workbench-rail');
  await expect(rail.getByRole('alert')).toBeVisible();
  await expect(row).toBeVisible();
  mode = 'empty';
  await rail.getByRole('button', { name: 'Retry' }).click();
  await expect(rail.getByRole('alert')).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await expect(rail.locator('[data-slot="empty-state"]')).toBeVisible();
});

test('a task list response started before pin or delete cannot change the confirmed result', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
  const now = new Date().toISOString();
  let rows = [
    {
      uuid: 'qa-edit',
      bot_uuid: 'qa-bot',
      title: 'Receiving report',
      created_at: now,
      updated_at: now,
      pinned: false,
    },
  ];
  let hold: Promise<void> | undefined;
  let release = () => {};
  await page.route('**/api/v1/workbench/tasks', async (route) => {
    const snapshot = rows;
    if (hold) {
      const gate = hold;
      hold = undefined;
      await gate;
    }
    return route.fulfill({ json: { code: 0, data: { tasks: snapshot } } });
  });
  await page.route('**/api/v1/workbench/tasks/qa-edit/pin', (route) => {
    rows = rows.map((row) => ({ ...row, pinned: true }));
    return route.fulfill({ json: { code: 0, data: {} } });
  });
  await page.route('**/api/v1/workbench/tasks/qa-edit', (route) => {
    expect(route.request().method()).toBe('DELETE');
    rows = [];
    return route.fulfill({ json: { code: 0, data: {} } });
  });
  await page.goto('/workbench');
  const row = page
    .getByTestId('workbench-task-row')
    .filter({ hasText: 'Receiving report' });
  await expect(row).toBeVisible();
  for (const action of ['Pin', 'Delete']) {
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = page.waitForRequest(
      (req) => new URL(req.url()).pathname === '/api/v1/workbench/tasks',
    );
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    );
    const stale = await test.step(
      'start delayed read before ' + action,
      () => pending,
      { timeout: 7000 },
    );
    await row.hover();
    await row.getByRole('button').click();
    const refreshed = page.waitForResponse(
      (res) =>
        res.request() !== stale &&
        new URL(res.url()).pathname === '/api/v1/workbench/tasks',
    );
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    if (action === 'Delete')
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Delete', exact: true })
        .click();
    await test.step('receive confirmed list for ' + action, () => refreshed, {
      timeout: 7000,
    });
    const delivered = page.waitForResponse((res) => res.request() === stale);
    release();
    await test.step(
      'receive delayed response after ' + action,
      () => delivered,
      { timeout: 7000 },
    );
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    if (action === 'Pin')
      await expect(page.getByRole('region', { name: 'Pinned' })).toContainText(
        'Receiving report',
      );
    else await expect(row).toHaveCount(0);
  }
});

test('task search keeps keyboard retry reachable on a short screen with cached matches', async ({
  page,
}) => {
  await page.setViewportSize({ width: 740, height: 390 });
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
  let available = true;
  const now = new Date().toISOString();
  const rows = Array.from({ length: 12 }, (_, i) => ({
    uuid: 'qa-' + i,
    bot_uuid: 'qa-bot',
    title: 'Receiving ' + i,
    created_at: now,
    updated_at: now,
  }));
  await page.route('**/api/v1/workbench/tasks', (route) =>
    available
      ? route.fulfill({ json: { code: 0, data: { tasks: rows } } })
      : route.fulfill({ status: 503, json: { code: 'unavailable' } }),
  );
  await page.goto('/workbench');
  await expect(page.getByTestId('workbench-greeting')).toBeVisible();
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('workbench-palette'),
    search = palette.getByRole('combobox');
  await search.fill('Receiving');
  await expect(palette.getByRole('option').first()).toBeVisible();
  available = false;
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  const retry = palette.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  await search.focus();
  await search.press('Tab');
  await expect(retry).toBeFocused();
  await expect(retry).toBeInViewport({ ratio: 1 });
  available = true;
  await retry.press('Enter');
  await expect(palette.getByRole('alert')).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Receiving');
});

test('retry in an employee profile restores only tasks belonging to that employee', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
  await page.route('**/api/v1/workbench/bots', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          bots: [
            {
              uuid: 'profile-bot',
              name: 'Line Planner',
              kind: 'digital_employee',
              category: null,
              description: '',
              starter_prompts: [],
            },
          ],
        },
      },
    }),
  );
  await page.route('**/api/v1/workbench/bots/*/capabilities', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          skills: [],
          knowledge_bases: [],
          tools: [],
          month_tokens: { used: 0, limit: 0 },
        },
      },
    }),
  );
  let ready = false;
  const now = new Date().toISOString();
  await page.route('**/api/v1/workbench/tasks', (route) =>
    ready
      ? route.fulfill({
          json: {
            code: 0,
            data: {
              tasks: [
                {
                  uuid: 'mine',
                  bot_uuid: 'profile-bot',
                  title: 'Shift report',
                  created_at: now,
                  updated_at: now,
                },
                {
                  uuid: 'other',
                  bot_uuid: 'another-bot',
                  title: 'Other report',
                  created_at: now,
                  updated_at: now,
                },
              ],
            },
          },
        })
      : route.fulfill({ status: 503, json: { code: 'unavailable' } }),
  );
  await page.goto('/workbench/bots/profile-bot');
  const tab = page.getByRole('tabpanel', { name: 'Tasks', exact: true });
  const error = tab.getByRole('alert');
  await expect(error).toBeVisible();
  ready = true;
  await error.getByRole('button', { name: 'Retry' }).click();
  await expect(tab.getByTestId('workbench-bot-task')).toHaveCount(1);
  await expect(tab.getByTestId('workbench-bot-task')).toContainText(
    'Shift report',
  );
  await expect(tab.getByRole('alert')).toHaveCount(0);
});
