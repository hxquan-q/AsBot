import { expect, test } from '@playwright/test';
import { installLangBotApiMocks } from './fixtures/langbot-api';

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
  { uuid: 'bot-chat', name: 'Chat Bot', adapter: 'playwright-adapter' },
];

const EMPLOYEES = [
  { user_id: 'demo-0001', user_name: 'Demo Employee A' },
  { user_id: 'demo-0002', user_name: 'Demo Employee B' },
];

test('an employee role grants its digital employees to the employees who have it', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchEmployees: EMPLOYEES,
  });
  await page.goto('/home/employees?tab=roles');

  await expect(page.getByText('No employee roles yet.')).toBeVisible();
  await page.getByRole('button', { name: 'New role' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Role name').fill('Inspector');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Employee role created.')).toBeVisible();

  // Only the business system digital employees can be granted.
  await page
    .getByRole('button', { name: 'Choose the digital employees of Inspector' })
    .click();
  const choices = page.getByRole('dialog', {
    name: 'Choose the digital employees of Inspector',
  });
  await expect(choices.getByRole('checkbox')).toHaveCount(2);
  await expect(choices.getByText('Chat Bot')).toHaveCount(0);
  await choices.getByText('Quality Assistant').click();
  // A granted digital employee links to its access tab.
  await expect(
    page.getByRole('row', { name: /Inspector/ }).getByRole('link', {
      name: 'Quality Assistant',
    }),
  ).toHaveAttribute(
    'href',
    '/home/digital-employees?id=bot-quality&section=access',
  );
  await page.keyboard.press('Escape');

  await page.getByRole('tab', { name: 'Employees', exact: true }).click();
  await expect(page).toHaveURL(/tab=employees/);
  const row = page.getByRole('row', { name: /Demo Employee A/ });
  await expect(
    row.getByRole('link', { name: 'Quality Assistant' }),
  ).toHaveCount(0);
  await row
    .getByRole('button', { name: 'Employee roles of Demo Employee A' })
    .click();
  await page
    .getByRole('dialog', { name: 'Employee roles of Demo Employee A' })
    .getByText('Inspector')
    .click();
  await expect(
    row.getByRole('link', { name: 'Quality Assistant' }),
  ).toHaveAttribute(
    'href',
    '/home/digital-employees?id=bot-quality&section=access',
  );
  await expect(
    row.getByRole('button', { name: 'Employee roles of Demo Employee A' }),
  ).toHaveText('Inspector');
  await expect(
    page
      .getByRole('row', { name: /Demo Employee B/ })
      .getByRole('link', { name: 'Quality Assistant' }),
  ).toHaveCount(0);
});

test('the bot Employees tab lists the granting roles read-only', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchEmployees: [
      { ...EMPLOYEES[0], role_ids: [1] },
      { ...EMPLOYEES[1], role_ids: [2] },
    ],
    workbenchRoles: [
      { id: 1, name: 'Inspector', bot_uuids: ['bot-quality'] },
      { id: 2, name: 'Storekeeper', bot_uuids: ['bot-stock'] },
    ],
  });
  await page.goto('/home/bots?id=bot-quality&tab=employees');

  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('Granted by employee roles')).toBeVisible();
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await expect(panel.getByRole('listitem')).toContainText('Inspector');
  await expect(panel.getByRole('listitem')).toContainText('Employees: 1');
  await expect(
    panel.getByRole('row', { name: /Demo Employee A/ }),
  ).toContainText('Inspector');
  await expect(
    panel
      .getByRole('row', { name: /Demo Employee B/ })
      .getByRole('cell', { name: 'No access', exact: true }),
  ).toBeVisible();
  // Nothing on the tab changes who may use the bot.
  await expect(panel.getByRole('switch')).toHaveCount(0);

  await panel.getByRole('link', { name: 'Manage employee roles' }).click();
  await expect(page).toHaveURL(/\/home\/employees\?tab=roles$/);
  await expect(
    page.getByRole('tab', { name: 'Employee roles' }),
  ).toHaveAttribute('aria-selected', 'true');
});

test('occasional account actions sit in a menu, and account dialogs return focus to the row', async ({
  page,
}) => {
  let created = false;
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchEmployees: EMPLOYEES,
  });
  await page.route('**/api/v1/workbench/admin/employees', (route) =>
    route.fulfill({
      json: {
        code: 0,
        msg: 'ok',
        data: {
          employees: EMPLOYEES.map((employee, index) => ({
            ...employee,
            last_seen_at: '2026-01-05T08:00:00',
            account: index === 0 || created ? { status: 'active' } : null,
            department: null,
            roles: [],
            bots: [],
          })),
        },
      },
    }),
  );
  await page.goto('/home/employees');
  const withAccount = page.getByRole('row', { name: /Demo Employee A/ });
  const withoutAccount = page.getByRole('row', { name: /Demo Employee B/ });
  await expect(
    withoutAccount.getByRole('button', { name: 'Create account' }),
  ).toBeVisible();
  await expect(
    withAccount.getByRole('button', { name: 'Reset password' }),
  ).toHaveCount(0);
  const more = withAccount.getByRole('button', {
    name: 'More actions for Demo Employee A',
  });
  await more.click();
  await expect(
    page.getByRole('menuitem', { name: 'Reset password' }),
  ).toBeVisible();
  await page.getByRole('menuitem', { name: 'Disable' }).click();
  const confirm = page.getByRole('alertdialog', {
    name: 'Disable the account of Demo Employee A?',
  });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(more).toBeFocused();

  // Creating an account replaces the row's button with its menu, which then
  // takes the focus back from the generated password.
  await page.route(
    '**/api/v1/workbench/admin/employees/demo-0002/account',
    (route) => {
      created = true;
      return route.fulfill({
        json: {
          code: 0,
          msg: 'ok',
          data: {
            user_id: 'demo-0002',
            user_name: 'Demo Employee B',
            password: 'generated',
          },
        },
      });
    },
  );
  await withoutAccount.getByRole('button', { name: 'Create account' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  const generated = page.getByRole('dialog', {
    name: 'Password for Demo Employee B',
  });
  await expect(generated).toBeVisible();
  await generated.getByRole('button', { name: 'Done' }).click();
  await expect(generated).toHaveCount(0);
  await expect(
    withoutAccount.getByRole('button', {
      name: 'More actions for Demo Employee B',
    }),
  ).toBeFocused();
});

test('on a phone the row actions stay in view as icons', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchEmployees: EMPLOYEES,
  });
  await page.goto('/home/employees');
  const row = page.getByRole('row', { name: /Demo Employee A/ });
  await expect(
    row.getByRole('button', { name: 'View tasks', exact: true }),
  ).toBeInViewport({ ratio: 1 });
});
