import { expect, test } from '@playwright/test';
import { installLangBotApiMocks } from './fixtures/langbot-api';

test('the Advanced group starts folded, remembers being opened and opens on its own pages', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto('/home/monitoring');

  const sidebar = page.locator('[data-slot="sidebar"]');
  const advanced = sidebar.getByRole('button', {
    name: 'Advanced',
    exact: true,
  });
  await expect(advanced).toHaveAttribute('aria-expanded', 'false', {
    timeout: 15_000,
  });
  await expect(sidebar.getByRole('link', { name: 'Bots' })).toBeHidden();

  await advanced.click();
  await expect(sidebar.getByRole('link', { name: 'Bots' })).toBeVisible();
  await page.reload();
  await expect(sidebar.getByRole('link', { name: 'Bots' })).toBeVisible({
    timeout: 15_000,
  });

  // Folded again, it still opens while one of its pages is shown.
  await advanced.click();
  await expect(sidebar.getByRole('link', { name: 'Bots' })).toBeHidden();
  await page.goto('/home/bots');
  await expect(sidebar.getByRole('link', { name: 'Bots' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(advanced).toHaveAttribute('aria-expanded', 'true');
});

test('the Advanced group is not folded in icon mode', async ({ page }) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    storage: { sidebar_state: 'false' },
  });
  await page.goto('/home/monitoring');
  const sidebar = page.locator('[data-slot="sidebar"]');
  await expect(sidebar.locator('a[href="/home/bots"]')).toHaveCount(1, {
    timeout: 15_000,
  });
  await expect(
    sidebar.getByRole('button', { name: 'Advanced', exact: true }),
  ).toHaveCount(0);
});
