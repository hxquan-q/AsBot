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
  const matches = searchBox.getByRole('option');
  await expect(matches.first()).toHaveText('Line Planner');
  await expect(matches.first()).toHaveAttribute('aria-selected', 'true');
  await expect(matches.nth(1)).toContainText('Receiving report');
  await input.press('Enter');
  await expect(page).toHaveURL(/workbench\/bots\/qa-plan$/);
});

test('an exact employee name opens their profile while an exact task title keeps priority', async ({
  page,
}) => {
  await setup(page);
  await page.route('**/api/v1/workbench/bots', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: {
          bots: [
            employee,
            { ...employee, uuid: 'same-title', name: task.title },
          ],
        },
      },
    }),
  );
  await page.route('**/api/v1/workbench/tasks', (r) =>
    r.fulfill({ json: { code: 0, data: { tasks: [task] } } }),
  );
  await page.route('**/qa-plan/capabilities', (r) =>
    r.fulfill({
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
  const palette = await openSearch(page);
  const input = palette.getByRole('combobox');
  await input.fill(task.title);
  await expect(palette.getByRole('option')).toHaveCount(2);
  await expect(palette.getByRole('option').first()).toContainText(
    employee.name,
  );
  await input.fill('  LINE PLANNER  ');
  const selected = palette.getByRole('option', { selected: true });
  await expect(selected).toHaveText(employee.name);
  await input.press('Enter');
  await expect(
    page.getByRole('heading', { name: employee.name, exact: true }),
  ).toBeVisible();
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
