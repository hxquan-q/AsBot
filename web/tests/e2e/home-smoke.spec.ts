import { expect, test } from '@playwright/test';

import { installLangBotApiMocks } from './fixtures/langbot-api';

const appRoutes = [
  {
    path: '/home/bots',
    heading: 'Bots',
    bodyText:
      'Create and manage bots, which are the entry points for LangBot to connect with various platforms',
  },
  {
    path: '/home/agents',
    heading: 'Processors',
    bodyText: 'Create reusable processors and use them in bot event routing',
  },
  {
    path: '/home/extensions',
    heading: 'Extensions',
    bodyText: 'No extensions installed',
  },
  {
    // MCP servers are listed with the other installed extensions.
    path: '/home/mcp',
    finalPath: '/home/extensions',
    heading: 'Extensions',
    bodyText: 'No extensions installed',
  },
  {
    path: '/home/knowledge',
    heading: 'Knowledge',
    bodyText: 'Configuring knowledge bases for improved LLM responses',
  },
];

test.describe('authenticated app shell', () => {
  for (const route of appRoutes) {
    test(`${route.path} renders without a backend process`, async ({
      page,
    }) => {
      await installLangBotApiMocks(page, { authenticated: true });

      await page.goto(route.path);

      await expect(page).toHaveURL(
        new RegExp(`${route.finalPath ?? route.path}$`),
      );
      const sidebar = page.locator('[data-slot="sidebar"]');
      await expect(sidebar.getByText('Operations').first()).toBeVisible();
      await expect(
        sidebar.getByRole('link', { name: 'Dashboard' }),
      ).toBeVisible();
      await expect(sidebar.getByText('Capabilities').first()).toBeVisible();
      await expect(page.getByText(route.heading).first()).toBeVisible();
      await expect(page.getByText(route.bodyText)).toBeVisible();
      await expect(page.getByText('Backend unavailable')).toHaveCount(0);
    });
  }

  test('/home/monitoring loads dashboard data from mocked APIs', async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });

    await page.goto('/home/monitoring');

    await expect(page).toHaveURL(/\/home\/monitoring$/);
    // The unified execution view is the default entry point.
    await expect(page.getByRole('tab', { name: 'Executions' })).toHaveAttribute(
      'data-state',
      'active',
    );
    await expect(
      page.getByText('Execution Success Rate').first(),
    ).toBeVisible();
    await expect(
      page.getByRole('tab', { name: 'Message Records' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('tab', { name: 'Token Monitoring' }),
    ).toBeVisible();

    await page.getByRole('tab', { name: 'Token Monitoring' }).click();
    await expect(
      page.getByText('No token usage in the selected time range'),
    ).toBeVisible();
    await expect(page.getByText('Unable to connect to server')).toHaveCount(0);
  });

  test('/home/extensions shows plugin debug information from the backend', async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });

    await page.goto('/home/extensions');

    await page.getByRole('button', { name: 'Debug Info' }).click();

    await expect(page.getByText('Plugin Debug Information')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Debug URL' })).toHaveValue(
      'ws://127.0.0.1:5300/plugin/debug',
    );
    await expect(page.getByRole('textbox', { name: 'Debug Key' })).toHaveValue(
      'test-debug-key',
    );
  });

  test('/home/skills?action=create creates a manual skill', async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });

    await page.goto('/home/skills?action=create');

    await expect(page).toHaveURL(/\/home\/skills\?action=create$/);
    await expect(page.getByText('Create Skill').first()).toBeVisible();
    await expect(page.getByText('Import Local Skill Directory')).toBeVisible();

    const saveButton = page.getByRole('button', { name: 'Save' });
    await expect(saveButton).toBeEnabled();
    await saveButton.click();
    await expect(page.getByText('Skill name cannot be empty')).toBeVisible();

    await page.locator('#display_name').fill('Daily Summary');
    await page.locator('#name').fill('daily_summary');
    await page
      .locator('#description')
      .fill('Summarizes the current conversation for handoff.');
    await page
      .locator('#instructions')
      .fill('Summarize the conversation in five concise bullet points.');
    await saveButton.click();

    await expect(page).toHaveURL(/\/home\/skills\?id=daily_summary$/);
    await expect(
      page.getByRole('heading', { name: 'Daily Summary' }),
    ).toBeVisible();
    await expect(page.locator('#name')).toHaveValue('daily_summary');
    await expect(page.locator('#description')).toHaveValue(
      'Summarizes the current conversation for handoff.',
    );
    await expect(page.locator('#instructions')).toHaveValue(
      'Summarize the conversation in five concise bullet points.',
    );
  });
});

test('token monitoring displays structured API failures and retries the request', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let failed = true;
  let requests = 0;
  await page.route(
    '**/api/v1/monitoring/token-statistics?**',
    async (route) => {
      requests++;
      if (failed)
        return route.fulfill({
          status: 503,
          json: { code: 1, msg: 'Token aggregation unavailable' },
        });
      await route.fallback();
    },
  );
  await page.goto('/home/monitoring');
  await page.getByRole('tab', { name: 'Token Monitoring' }).click();
  const error = page
    .getByRole('alert')
    .filter({ hasText: 'Token aggregation unavailable' });
  await expect(error).toBeVisible();
  const beforeRetry = requests;
  failed = false;
  await error.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.poll(() => requests).toBeGreaterThan(beforeRetry);
  await expect(error).toHaveCount(0);
  await expect(
    page.getByText('No token usage in the selected time range'),
  ).toBeVisible();
});
