import { expect, test } from '@playwright/test';

/**
 * A simulated employee on the real dev stack: administrator API setup, then
 * the browser flow from the shared login to a workbench task whose scripted
 * digital employee answers with demo work orders.
 *
 * Run it from the asbot dev container with playwright.workbench.config.ts; the
 * runner script outside the repository exports the admin credentials, so the
 * spec needs no stored password and resets the employee's account each run.
 */
const API_URL = process.env.WB_E2E_API_URL ?? 'http://127.0.0.1:5310';
const ADMIN_USER = process.env.WB_E2E_ADMIN_USER;
const ADMIN_PASSWORD = process.env.WB_E2E_ADMIN_PASSWORD;
const EMPLOYEE_ID = process.env.WB_E2E_EMPLOYEE_ID ?? 'e2e-browser';
const EMPLOYEE_NAME = process.env.WB_E2E_EMPLOYEE_NAME ?? 'E2E 浏览器员工';
const BOT_NAME = process.env.WB_E2E_BOT_NAME ?? '演示数字员工';
const QUESTION = process.env.WB_E2E_QUESTION ?? '今天有哪些演示工单？';
const EXPECTED_REPLY = process.env.WB_E2E_EXPECTED_REPLY ?? 'DEMO-WO-0001';
const EXPECTED_TOOL =
  process.env.WB_E2E_EXPECTED_TOOL ?? 'list_demo_work_orders';

test.skip(
  !ADMIN_USER || !ADMIN_PASSWORD,
  'Requires the dev stack: WB_E2E_ADMIN_USER and WB_E2E_ADMIN_PASSWORD',
);

test('an employee signs in and receives a scripted reply from a digital employee', async ({
  page,
  request,
}) => {
  // -- administrator setup: sign in, find the workspace, give the employee a fresh password
  const auth = await request.post(`${API_URL}/api/v1/user/auth`, {
    data: { user: ADMIN_USER, password: ADMIN_PASSWORD },
  });
  expect(auth.ok()).toBeTruthy();
  const adminToken = (await auth.json()).data.token as string;
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };
  const bootstrap = await request.get(
    `${API_URL}/api/v1/workspaces/bootstrap`,
    {
      headers: adminHeaders,
    },
  );
  expect(bootstrap.ok()).toBeTruthy();
  const workspace = (await bootstrap.json()).data.workspaces[0].workspace
    .uuid as string;
  const headers = { ...adminHeaders, 'X-Workspace-Id': workspace };
  const account = await request.post(
    `${API_URL}/api/v1/workbench/admin/employees/${encodeURIComponent(EMPLOYEE_ID)}/account`,
    { headers, data: {} },
  );
  // 409 means the account was created on an earlier run; either way it exists.
  expect([200, 409]).toContain(account.status());
  const reset = await request.post(
    `${API_URL}/api/v1/workbench/admin/employees/${encodeURIComponent(EMPLOYEE_ID)}/account/password`,
    { headers, data: {} },
  );
  expect(reset.ok()).toBeTruthy();
  const password = (await reset.json()).data.password as string;
  expect(password.length).toBeGreaterThanOrEqual(8);

  // -- the employee in the browser: shared login with the employee ID
  await page.addInitScript(() => {
    localStorage.setItem('langbot_language', 'en-US');
  });
  await page.goto('/login');
  await page
    .getByPlaceholder('Enter your email or employee ID')
    .fill(EMPLOYEE_ID);
  await page.getByPlaceholder('Enter password').fill(password);
  await page.getByRole('button', { name: 'Login with password' }).click();
  await expect(page).toHaveURL(/\/workbench$/);
  await expect(page.getByTestId('workbench-greeting')).toContainText(
    EMPLOYEE_NAME,
  );

  // -- pick the scripted employee, ask, and follow the task it opens
  await page.getByTestId('workbench-employee-picker').click();
  await page.getByRole('option', { name: new RegExp(BOT_NAME) }).click();
  await expect(page.getByTestId('workbench-employee-picker')).toContainText(
    BOT_NAME,
  );
  await page.getByLabel('Message input').fill(QUESTION);
  await page.getByTestId('workbench-send').click();
  await expect(page).toHaveURL(
    /\/workbench\/tasks\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    { timeout: 30_000 },
  );
  await expect(page.getByTestId('workbench-user-message')).toContainText(
    QUESTION,
  );

  // Completed steps are collapsed. Inspect the tool after checking the reply.
  await expect(page.getByTestId('workbench-reply')).toContainText(
    EXPECTED_REPLY,
    { timeout: 90_000 },
  );
  const steps = page.getByTestId('workbench-step-group');
  const toggle = steps.getByRole('button', { name: /^Steps:/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(
    steps.getByTestId('workbench-step').filter({ hasText: EXPECTED_TOOL }),
  ).toBeVisible();
  await expect(
    page.getByText('The digital employee ran into an error'),
  ).toHaveCount(0);

  // Search for the employee after creating a task that also matches its name.
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('workbench-palette');
  const search = palette.getByRole('combobox');
  await search.fill(BOT_NAME);
  await expect(
    palette.getByRole('option').filter({ hasText: QUESTION }).first(),
  ).toBeVisible();
  await expect(palette.getByRole('option', { selected: true })).toContainText(
    BOT_NAME,
  );
  await search.press('Enter');
  await expect(page).toHaveURL(/\/workbench\/bots\/[^/]+$/);
  await expect(
    page.getByRole('heading', { name: BOT_NAME, exact: true }),
  ).toBeVisible();
});
