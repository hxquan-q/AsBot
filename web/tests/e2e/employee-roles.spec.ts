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
