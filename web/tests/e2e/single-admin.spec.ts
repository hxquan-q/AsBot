import { expect, test } from '@playwright/test';

import { installLangBotApiMocks } from './fixtures/langbot-api';

import { mockWorkbench } from './fixtures/workbench-api';

// Fictional sample data only.
const BOTS = [
  {
    uuid: 'bot-quality',
    name: 'Quality Assistant',
    adapter: 'bizsystem',
    adapter_config: { employee_access: 'assigned' },
  },
  {
    uuid: 'bot-stock',
    name: 'Stock Assistant',
    adapter: 'bizsystem',
    adapter_config: { employee_access: 'assigned' },
  },
];

test('the settings navigation hides Members on a single-admin instance', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });

  await page.goto('/home/settings/members');
  await expect(page).toHaveURL(/\/home\/settings\/workspace$/);
  await expect(
    page.locator('[data-slot="page-header"]').getByRole('heading'),
  ).toHaveText('General');
});

test('the upstream multi-member Workspace keeps its Members settings', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    singleAdmin: false,
  });

  await page.goto('/home/settings/members');
  await expect(page).toHaveURL(/\/home\/settings\/members$/);
  await expect(
    page.locator('[data-slot="page-header"]').getByRole('heading'),
  ).toHaveText('Members');
});

test('an administrator creates an employee and the employee sees only granted digital employees', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchRoles: [
      { id: 1, name: 'Inspector', bot_uuids: ['bot-quality'] },
      { id: 2, name: 'Storekeeper', bot_uuids: ['bot-stock'] },
    ],
  });

  await page.goto('/home/employees');
  await page.getByRole('button', { name: 'New employee' }).click();
  const dialog = page.getByRole('dialog', { name: 'New employee' });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Employee ID').fill('demo-9001');
  await dialog.getByLabel('Name').fill('Demo Employee C');
  // A role-less employee sees no digital employees; the dialog says so.
  await expect(
    dialog.getByText('This employee sees no digital employees yet.'),
  ).toBeVisible();
  await dialog.getByRole('checkbox').first().check();
  await expect(
    dialog.getByText('This employee sees no digital employees yet.'),
  ).toHaveCount(0);
  await dialog.getByRole('button', { name: 'New employee' }).last().click();

  // The one-time password reveal, then the employee appears in the list.
  const reveal = page.getByRole('dialog', {
    name: 'Password for Demo Employee C',
  });
  await expect(reveal).toBeVisible();
  await expect(reveal.locator('code')).toContainText('generated-password');
  await reveal.getByRole('button', { name: 'Done' }).click();
  await expect(
    page.getByRole('row', { name: /Demo Employee C/ }),
  ).toContainText('Inspector');
  await expect(
    page
      .getByRole('row', { name: /Demo Employee C/ })
      .getByRole('link', { name: 'Quality Assistant' }),
  ).toHaveAttribute(
    'href',
    '/home/digital-employees?id=bot-quality&section=access',
  );

  // The employee signs in to the workbench and sees only the granted digital employee.
  // mockWorkbench is registered before the navigation so its route wins over the
  // fixture's catch-all (Playwright: the last matching route intercepts).
  await mockWorkbench(page, {
    employee: true,
    workspaces: false,
    bots: [
      {
        uuid: 'bot-quality',
        name: 'Quality Assistant',
        description: '',
        kind: 'digital_employee',
        category: null,
        starter_prompts: [],
      },
    ],
  });
  // Stay inside the app: a fresh load would rerun the mocks' init script,
  // which signs the fixture's administrator back in over the employee token.
  // Drop the administrator session first, and make the token check follow the
  // browser instead of the fixture state, so the login page keeps its form.
  await page.route('**/api/v1/user/check-token', (route) =>
    route.request().headers().authorization
      ? route.fallback()
      : route.fulfill({ json: { code: 0, data: { token: '' } } }),
  );
  await page.evaluate(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('userEmail');
    history.pushState(null, '', '/login');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/\/login$/);
  await page
    .getByPlaceholder('Enter your email or employee ID')
    .fill('demo-9001');
  await page.getByPlaceholder('Enter password').fill('right-password');
  await page.getByRole('button', { name: 'Login with password' }).click();
  await expect(page).toHaveURL(/\/workbench$/);
  // The employee cards live on /workbench/bots; the home page only picks one.
  await page.evaluate(() => {
    history.pushState(null, '', '/workbench/bots');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  const cards = page.getByTestId('workbench-employee-card');
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Quality Assistant');
});
