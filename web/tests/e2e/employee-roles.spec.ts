import { expect, test, type Page } from '@playwright/test';
import {
  installLangBotApiMocks,
  makeWorkspaceEntry,
  type WorkspaceEntryMock,
} from './fixtures/langbot-api';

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

const DEPARTMENTS = [
  { id: 1, name: 'Assembly' },
  { id: 2, name: 'Quality' },
];

const ROLES = [
  { id: 1, name: 'Inspector', bot_uuids: ['bot-quality'] },
  { id: 2, name: 'Storekeeper', bot_uuids: ['bot-stock'] },
];

// 24 people in Quality with the Inspector role, 3 in Assembly, 3 without a department.
const MANY_EMPLOYEES = Array.from({ length: 30 }, (_, index) => {
  const n = index + 1;
  return {
    user_id: `demo-${String(n).padStart(4, '0')}`,
    user_name: `Demo Employee ${n}`,
    department_id: n <= 24 ? 2 : n <= 27 ? 1 : null,
    role_ids: n <= 24 ? [1] : [],
  };
});

function departmentFilter(page: Page, name: string) {
  return page
    .getByRole('navigation', { name: 'Filter people by department' })
    .getByRole('button', { name: new RegExp(`^${name}\\s*\\d+$`) });
}

function openPerson(page: Page, name: string) {
  return page.getByRole('button', {
    name: `Open the details of ${name}`,
    exact: true,
  });
}

test('the department filter and a saved detail keep the place in the list', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchDepartments: DEPARTMENTS,
    workbenchEmployees: MANY_EMPLOYEES,
    workbenchRoles: ROLES,
  });
  await page.goto('/home/employees');
  await expect(departmentFilter(page, 'All people')).toHaveText(/30$/);
  await expect(departmentFilter(page, 'Assembly')).toHaveText(/3$/);
  await expect(departmentFilter(page, 'Quality')).toHaveText(/24$/);
  await expect(departmentFilter(page, 'No department')).toHaveText(/3$/);

  await departmentFilter(page, 'Quality').click();
  await expect(departmentFilter(page, 'Quality')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page).toHaveURL(/dept=2/);
  const list = page.getByRole('tabpanel');
  await expect(list.getByRole('row')).toHaveCount(25);

  // Open a person far down the list, then add a role there.
  const target = openPerson(page, 'Demo Employee 20');
  await target.scrollIntoViewIfNeeded();
  const scrolled = await list.evaluate((element) => element.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  await target.click();
  await expect(page).toHaveURL(/person=demo-0020/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Demo Employee 20' }),
  ).toBeVisible();

  const roles = page.getByRole('region', { name: 'Roles', exact: true });
  await roles.getByRole('checkbox', { name: /^Storekeeper/ }).check();
  await expect(roles.getByRole('status')).toHaveText(
    'Usable after saving: Stock Assistant',
  );
  await expect(roles.getByText('Unsaved')).toBeVisible();
  // Leaving with unsaved changes asks first.
  await page.getByRole('button', { name: 'Members and people' }).click();
  const discard = page.getByRole('alertdialog', {
    name: 'Discard unsaved changes?',
  });
  await discard.getByRole('button', { name: 'Keep editing' }).click();
  await expect(discard).toHaveCount(0);
  await roles.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Roles saved.')).toBeVisible();
  const effective = page.getByRole('region', {
    name: 'Effective permissions',
  });
  await expect(
    effective.getByRole('link', { name: 'Stock Assistant' }),
  ).toHaveAttribute(
    'href',
    '/home/digital-employees?id=bot-stock&section=access',
  );
  await expect(effective.getByText('From: Storekeeper')).toBeVisible();

  // Back in the list: same department, same scroll position, same row focused.
  await page.getByRole('button', { name: 'Members and people' }).click();
  await expect(page).toHaveURL(/dept=2/);
  await expect(page).not.toHaveURL(/person=/);
  await expect(target).toBeFocused();
  await expect
    .poll(() => list.evaluate((element) => element.scrollTop))
    .toBeGreaterThanOrEqual(scrolled - 2);
  await expect(
    page.getByRole('row', { name: /Demo Employee 20\b/ }),
  ).toContainText('Storekeeper');
});

test('changing only the department keeps the roles and the effective permissions', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchDepartments: DEPARTMENTS,
    workbenchEmployees: MANY_EMPLOYEES,
    workbenchRoles: ROLES,
  });
  await page.goto('/home/employees?dept=2');
  await openPerson(page, 'Demo Employee 21').click();
  const department = page.getByRole('region', { name: 'Department' });
  await department
    .getByRole('combobox', { name: 'Department of Demo Employee 21' })
    .click();
  await page.getByRole('option', { name: 'Assembly' }).click();
  await department.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Department saved.')).toBeVisible();
  await expect(department.getByText('Unsaved')).toHaveCount(0);

  const roles = page.getByRole('region', { name: 'Roles', exact: true });
  await expect(
    roles.getByRole('checkbox', { name: /^Inspector/ }),
  ).toBeChecked();
  await expect(
    roles.getByRole('checkbox', { name: /^Storekeeper/ }),
  ).not.toBeChecked();
  const effective = page.getByRole('region', {
    name: 'Effective permissions',
  });
  await expect(effective.getByRole('link')).toHaveCount(1);
  await expect(
    effective.getByRole('link', { name: 'Quality Assistant' }),
  ).toBeVisible();
  await expect(effective.getByText('From: Inspector')).toBeVisible();

  await page.getByRole('button', { name: 'Members and people' }).click();
  await expect(departmentFilter(page, 'Quality')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(departmentFilter(page, 'Quality')).toHaveText(/23$/);
  await expect(departmentFilter(page, 'Assembly')).toHaveText(/4$/);
  await expect(openPerson(page, 'Demo Employee 21')).toHaveCount(0);
  await departmentFilter(page, 'Assembly').click();
  await expect(
    page.getByRole('row', { name: /Demo Employee 21\b/ }),
  ).toContainText('Inspector');
});

test('a role grants its digital employees to the people who hold it', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchEmployees: EMPLOYEES,
  });
  await page.goto('/home/roles');
  await expect(
    page.getByRole('heading', { name: 'Roles and permissions', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/^No roles yet\. Create a role/)).toBeVisible();
  await page.getByRole('button', { name: 'New role' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Role name').fill('Inspector');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Employee role created.')).toBeVisible();

  // The new role opens in its detail; only business system digital employees can be granted.
  await expect(page).toHaveURL(/role=\d+/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Inspector' }),
  ).toBeVisible();
  const permissions = page.getByRole('region', { name: 'Permissions' });
  const choices = permissions.getByRole('group', {
    name: 'Choose the digital employees of Inspector',
  });
  await expect(choices.getByRole('checkbox')).toHaveCount(2);
  await expect(choices.getByText('Chat Bot')).toHaveCount(0);
  await choices.getByRole('checkbox', { name: 'Quality Assistant' }).check();
  await expect(permissions.getByRole('status')).toHaveText(
    'Role holders affected: 0',
  );
  await permissions.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByText('Granted digital employees saved.'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Roles and permissions' }).click();
  await expect(
    page.getByRole('button', { name: 'Open the role Inspector' }),
  ).toBeFocused();
  await expect(page.getByRole('row', { name: /Inspector/ })).toContainText(
    'Quality Assistant',
  );

  // Giving the role to a person grants the digital employee.
  await page.goto('/home/employees');
  await openPerson(page, 'Demo Employee A').click();
  const roles = page.getByRole('region', { name: 'Roles', exact: true });
  const effective = page.getByRole('region', {
    name: 'Effective permissions',
  });
  await expect(
    effective.getByText('The saved roles grant no digital employees.'),
  ).toBeVisible();
  await roles.getByRole('checkbox', { name: /^Inspector/ }).check();
  await expect(roles.getByRole('status')).toHaveText(
    'Usable after saving: Quality Assistant',
  );
  await roles.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Roles saved.')).toBeVisible();
  await expect(
    effective.getByRole('link', { name: 'Quality Assistant' }),
  ).toHaveAttribute(
    'href',
    '/home/digital-employees?id=bot-quality&section=access',
  );

  await page.getByRole('button', { name: 'Members and people' }).click();
  await expect(
    page.getByRole('row', { name: /Demo Employee A/ }),
  ).toContainText('Quality Assistant');
  await expect(
    page.getByRole('row', { name: /Demo Employee B/ }),
  ).not.toContainText('Quality Assistant');

  // The role lists its holder, who opens in the people page.
  await page.goto('/home/roles');
  await expect(page.getByRole('row', { name: /Inspector/ })).toContainText('1');
  await page.getByRole('button', { name: 'Open the role Inspector' }).click();
  await page
    .getByRole('region', { name: /Assigned members/ })
    .getByRole('link', { name: /Demo Employee A/ })
    .click();
  await expect(page).toHaveURL(
    /\/home\/employees\?tab=people&person=demo-0001/,
  );

  // Taking the role back takes the digital employee with it.
  await roles.getByRole('checkbox', { name: /^Inspector/ }).uncheck();
  await expect(roles.getByRole('status')).toContainText(
    'No longer granted by a role after saving: Quality Assistant',
  );
  await roles.getByRole('button', { name: 'Save' }).click();
  await expect(
    effective.getByText('The saved roles grant no digital employees.'),
  ).toBeVisible();

  // The way back leads to the role the person was opened from.
  await page.getByRole('button', { name: 'Roles and permissions' }).click();
  await expect(page).toHaveURL(/\/home\/roles\?role=\d+$/);
  // Deleting the role leaves its detail, unsaved changes and all.
  await page
    .getByRole('region', { name: 'Permissions' })
    .getByRole('checkbox', { name: 'Stock Assistant' })
    .check();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(page).toHaveURL(/\/home\/roles$/);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByText(/^No roles yet\. Create a role/)).toBeVisible();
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
    workbenchRoles: ROLES,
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
  await expect(page).toHaveURL(/\/home\/roles$/);
  await expect(
    page.getByRole('heading', { name: 'Roles and permissions', exact: true }),
  ).toBeVisible();
});

test('account actions sit in the detail, and account dialogs return focus to the account button', async ({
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
  await openPerson(page, 'Demo Employee A').click();
  await expect(
    page.getByRole('button', { name: 'Create account' }),
  ).toHaveCount(0);
  const more = page.getByRole('button', {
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

  // Creating an account replaces the button with the account menu, which then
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
  await page.getByRole('button', { name: 'Members and people' }).click();
  await openPerson(page, 'Demo Employee B').click();
  await page.getByRole('button', { name: 'Create account' }).click();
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
    page.getByRole('button', { name: 'More actions for Demo Employee B' }),
  ).toBeFocused();
});

test('on a phone the list and the detail actions stay in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: BOTS,
    workbenchEmployees: EMPLOYEES,
  });
  await page.goto('/home/employees');
  const open = openPerson(page, 'Demo Employee A');
  await expect(open).toBeInViewport({ ratio: 1 });
  await open.click();
  await expect(
    page.getByRole('button', { name: 'View tasks', exact: true }),
  ).toBeInViewport({ ratio: 1 });
});

const OWNER = makeWorkspaceEntry(
  'workspace-playwright',
  'Playwright Workspace',
  'local',
).membership;
const OPERATOR: WorkspaceEntryMock['membership'] = {
  ...OWNER,
  uuid: 'membership-operator',
  account_uuid: 'account-operator',
  display_name: 'Demo Operator',
  email: 'operator@example.com',
  role: 'operator',
};

test('admin members get their administration rights from one Workspace role', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    singleAdmin: false,
    workspaces: [
      makeWorkspaceEntry(
        'workspace-playwright',
        'Playwright Workspace',
        'local',
      ),
    ],
    workspaceMembers: [OWNER, OPERATOR],
  });
  await page.goto('/home/roles');
  const workspaceRoles = page.getByRole('row').filter({
    has: page.getByRole('button', { name: /^Open the role / }),
  });
  await expect(workspaceRoles).toHaveCount(5);
  await page.getByRole('button', { name: 'Open the role Operator' }).click();
  const permissions = page.getByRole('region', { name: 'Permissions' });
  await expect(permissions).toContainText('Run, debug and stop');
  await expect(
    page.getByRole('region', { name: /Assigned members/ }),
  ).toContainText('Demo Operator');

  await page.goto('/home/employees?tab=members');
  await openPerson(page, 'Demo Operator').click();
  const role = page.getByRole('region', { name: 'Workspace role' });
  await role.getByRole('radio', { name: /^Viewer/ }).click();
  await expect(role.getByRole('status')).toHaveText(
    'Lost after saving: Run, debug and stop',
  );
  await role.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Member role updated')).toBeVisible();

  // The owner's role is fixed.
  await page.getByRole('button', { name: 'Members and people' }).click();
  await openPerson(page, 'Playwright Admin').click();
  await expect(
    page.getByText("The owner's role cannot be changed."),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove member' })).toHaveCount(
    0,
  );
});

test('a member without role permissions sees the roles but cannot change them', async ({
  page,
}) => {
  const viewer = makeWorkspaceEntry(
    'workspace-playwright',
    'Playwright Workspace',
    'local',
  );
  await installLangBotApiMocks(page, {
    authenticated: true,
    singleAdmin: false,
    workspaces: [
      {
        ...viewer,
        membership: {
          ...viewer.membership,
          account_uuid: 'account-viewer',
          role: 'viewer',
        },
        permissions: ['workspace.view', 'member.view', 'resource.view'],
      },
    ],
    workspaceMembers: [OWNER, OPERATOR],
  });
  await page.goto('/home/employees');
  // Business people need the member invite permission; admin members do not.
  await expect(page.getByRole('tab', { name: 'Business people' })).toHaveCount(
    0,
  );
  await openPerson(page, 'Demo Operator').click();
  await expect(
    page.getByText('You do not have permission to change member roles.'),
  ).toBeVisible();
  const role = page.getByRole('region', { name: 'Workspace role' });
  await expect(role.getByRole('radio', { name: /^Viewer/ })).toBeDisabled();
  await expect(role.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove member' })).toHaveCount(
    0,
  );

  await page.goto('/home/roles');
  await expect(page.getByRole('button', { name: 'New role' })).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Digital employee roles' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Administration roles' }),
  ).toBeVisible();
});
