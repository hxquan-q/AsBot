import { expect, test, type Page } from '@playwright/test';
import { installLangBotApiMocks } from './fixtures/langbot-api';
import { mockWorkbench } from './fixtures/workbench-api';

async function setup(page: Page) {
  await installLangBotApiMocks(page, { authenticated: true });
  await mockWorkbench(page, { employee: true, workspaces: false });
}

async function openSearch(page: Page) {
  await page.goto('/workbench');
  await expect(page.getByTestId('workbench-greeting')).toBeVisible();
  await page.keyboard.press('Control+k');
  return page.getByTestId('workbench-palette');
}

const employee = {
  uuid: 'qa-plan',
  name: 'Line Planner',
  description: '',
  kind: 'digital_employee',
  category: null,
  starter_prompts: [],
};
const now = '2026-12-09T09:00:00Z';
const task = {
  uuid: 'qa-order',
  bot_uuid: employee.uuid,
  title: 'Receiving report',
  created_at: now,
  updated_at: now,
};

test('directory loading, failure and recovery keep partial matches available and the query focused', async ({
  page,
}) => {
  await setup(page);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let available = false;
  let taskReads = 0;
  await page.route('**/api/v1/workbench/tasks', (route) => {
    taskReads++;
    return route.fulfill({ json: { code: 0, data: { tasks: [task] } } });
  });
  await page.route('**/api/v1/workbench/bots', async (route) => {
    await gate;
    return available
      ? route.fulfill({ json: { code: 0, data: { bots: [employee] } } })
      : route.fulfill({ status: 503, json: { code: 'unavailable' } });
  });
  const searchBox = await openSearch(page);
  const input = searchBox.getByRole('combobox');
  await expect(
    searchBox.getByRole('option', { name: /Receiving report/ }),
  ).toBeVisible();
  await expect(searchBox.getByRole('status')).toHaveCount(0);
  await input.fill('Line Planner');
  await expect(searchBox.getByRole('status')).toBeVisible();
  await expect(searchBox.getByText('No matches', { exact: true })).toHaveCount(
    0,
  );
  release();
  await expect(searchBox.getByRole('alert')).toBeVisible();
  await expect(searchBox.getByText('No matches', { exact: true })).toHaveCount(
    0,
  );
  await input.fill('Receiving');
  await expect(
    searchBox.getByRole('option', { name: /Receiving report/ }),
  ).toBeVisible();
  await input.fill('Line Planner');
  const readsBeforeRetry = taskReads;
  available = true;
  await searchBox.getByRole('button', { name: 'Retry' }).click();
  await expect(
    searchBox.getByRole('option', { name: 'Line Planner', exact: true }),
  ).toBeVisible();
  await expect(searchBox.getByRole('alert')).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Line Planner');
  expect(taskReads).toBe(readsBeforeRetry);
});

test('one keyboard retry recovers both sources independently on a short screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 740, height: 390 });
  await setup(page);
  let tasksReady = false,
    botsReady = false,
    botReads = 0;
  await page.route('**/api/v1/workbench/tasks', (route) =>
    tasksReady
      ? route.fulfill({ json: { code: 0, data: { tasks: [task] } } })
      : route.fulfill({ status: 503, json: { code: 'unavailable' } }),
  );
  await page.route('**/api/v1/workbench/bots', (route) => {
    botReads++;
    return botsReady
      ? route.fulfill({ json: { code: 0, data: { bots: [] } } })
      : route.fulfill({ status: 503, json: { code: 'unavailable' } });
  });
  const palette = await openSearch(page),
    input = palette.getByRole('combobox');
  await input.fill('Receiving');
  const error = palette.getByRole('alert');
  await expect(error).toContainText('Could not load your tasks');
  await expect(error).toContainText('Could not load your digital employees');
  const before = botReads;
  tasksReady = true;
  await input.press('Tab');
  const retry = error.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeFocused();
  await expect(retry).toBeInViewport({ ratio: 1 });
  await retry.press('Enter');
  await expect(
    palette.getByRole('option', { name: /Receiving report/ }),
  ).toBeVisible();
  await expect(error).not.toContainText('Could not load your tasks');
  expect(botReads).toBeGreaterThan(before);
  await input.fill('');
  await expect(error).toHaveCount(0);
  await input.fill('No matching employee');
  botsReady = true;
  await palette.getByRole('button', { name: 'Retry' }).click();
  await expect(input).toHaveValue('No matching employee');
  await expect(input).toBeFocused();
  await expect(palette.getByText('No matches', { exact: true })).toBeVisible();
});
