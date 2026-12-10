import type { Page } from '@playwright/test';

const EMPLOYEE = { user_id: 'demo-0001', user_name: 'Demo Employee' };

/**
 * The employee workbench API: `employee` decides whether the signed-in
 * account is an employee, `workspaces` whether it belongs to a Workspace.
 * `bots` overrides the digital employees list the employee may use.
 */
export async function mockWorkbench(
  page: Page,
  {
    employee,
    workspaces,
    cloud = false,
    bots,
  }: {
    employee: boolean;
    workspaces?: boolean;
    cloud?: boolean;
    bots?: unknown[];
  },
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
      '/bots': { bots: bots ?? [] },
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
