import { test, expect } from '@playwright/test';
import { installLangBotApiMocks } from './fixtures/langbot-api';

for (const scenario of [
  'upgrade',
  'current',
  'user local',
  'marketplace',
  'debug',
] as const) {
  test(`bundled plugin detail and list: ${scenario}`, async ({
    page,
  }, testInfo) => {
    const older = scenario !== 'current';
    const version = older ? '0.2.20' : '0.2.21';
    const bundled = ['upgrade', 'current'].includes(scenario);
    const metadata = {
      author: 'langbot-team',
      name: 'LocalAgent',
      version,
      label: { en_US: 'Local Agent' },
      description: { en_US: 'Local runner' },
    };
    const plugin = {
      install_source: scenario === 'marketplace' ? 'marketplace' : 'local',
      install_info: {},
      enabled: true,
      priority: 0,
      debug: scenario === 'debug',
      status: 'initialized',
      plugin_config: {},
      components: [],
      manifest: {
        manifest: { metadata, spec: { config: [] } },
        owner: 'langbot-team/LocalAgent',
        rel_path: 'manifest.yaml',
      },
    };
    const json = (data: unknown) => ({ json: { code: 0, data } });
    await installLangBotApiMocks(page, { authenticated: true });
    await page.route('**/api/v1/system/info', (r) =>
      r.fulfill(
        json({
          version: 'test',
          edition: 'community',
          enable_marketplace: false,
          space_enabled: false,
          wizard_status: 'completed',
          limitation: { max_extensions: 1, max_bots: -1, max_pipelines: -1 },
        }),
      ),
    );
    await page.route('**/api/v1/plugins', (r) =>
      r.fulfill(json({ plugins: [plugin] })),
    );
    await page.route('**/api/v1/plugins/bundled', (r) =>
      r.fulfill(
        json({
          plugins: [
            {
              ...metadata,
              version: '0.2.21',
              bundled_update_base: bundled ? version : null,
              components: { Runner: 1 },
              runner_usages: ['agent'],
              icon: '',
            },
          ],
        }),
      ),
    );
    await page.route('**/api/v1/plugins/langbot-team/LocalAgent', (r) =>
      r.fulfill(json({ plugin })),
    );
    await page.route('**/api/v1/plugins/langbot-team/LocalAgent/logs*', (r) =>
      r.fulfill(json({ logs: [], supported: false })),
    );
    const writes: unknown[] = [];
    await page.route('**/api/v1/plugins/install/bundled', (r) => {
      writes.push(r.request().postDataJSON());
      return r.fulfill(json({ task_id: 921 }));
    });
    await page.goto('/home/add-extension');
    const card = page.locator(
      '[data-bundled-plugin="langbot-team/LocalAgent"]',
    );
    await expect(card).toBeVisible();
    const update = page.getByRole('button', { name: 'Update to v0.2.21' });
    if (scenario === 'upgrade') {
      await expect(
        card.getByRole('button', { name: 'Update to v0.2.21' }),
      ).toBeEnabled();
      await testInfo.attach('catalog-upgrade', {
        body: await card.screenshot(),
        contentType: 'image/png',
      });
      await update.click();
      await expect(page).toHaveURL(/id=/);
      await expect(
        page.getByRole('heading', { name: 'Local Agent', exact: true }),
      ).toBeVisible();
      await expect(card).toHaveCount(0);
      await expect(update).toBeVisible();
      await expect(
        page.getByText('Bundled plugins', { exact: true }),
      ).toBeVisible();
      await testInfo.attach('detail-upgrade', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
      await update.click();
      await testInfo.attach('confirm-upgrade', {
        body: await page.getByRole('dialog').screenshot(),
        contentType: 'image/png',
      });
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Confirm Update' })
        .click();
      await expect
        .poll(() => writes)
        .toEqual([
          {
            plugin_author: 'langbot-team',
            plugin_name: 'LocalAgent',
            upgrade_from: '0.2.20',
          },
        ]);
    } else {
      await expect(card.getByText('Installed', { exact: true })).toBeVisible();
      await expect(update).toHaveCount(0);
      await page.goto('/home/extensions?id=langbot-team%2FLocalAgent');
      await expect(
        page.getByText('v' + version, { exact: true }).first(),
      ).toBeVisible();
      await expect(update).toHaveCount(0);
    }
  });
}
