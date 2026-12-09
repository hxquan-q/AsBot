import { expect, test } from '@playwright/test';
import { installLangBotApiMocks } from './fixtures/langbot-api';

for (const width of [375, 430]) {
  test(`dashboard filters fit mobile ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await installLangBotApiMocks(page, { authenticated: true });
    await page.goto('/home/monitoring');
    // One row: the content starts right below it.
    const time = page.locator('#monitoring-filter-time');
    const filters = page.getByTestId('monitoring-filters');
    const refresh = page.getByRole('button', { name: 'Refresh Data' });
    await expect(filters).toBeVisible();
    const top = (await time.boundingBox())!.y;
    for (const control of [filters, refresh]) {
      const box = (await control.boundingBox())!;
      expect(Math.abs(box.y - top)).toBeLessThan(6);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await filters.click();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    const bot = panel.getByRole('button', { name: 'Bot', exact: true });
    await expect(bot).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);

    // What narrows the data down is counted, and one press resets it.
    await panel.locator('#monitoring-filter-status').click();
    await page.getByRole('option', { name: 'Failed', exact: true }).click();
    await expect(filters).toContainText('1');
    expect(Math.abs((await refresh.boundingBox())!.y - top)).toBeLessThan(6);
    await panel
      .getByRole('button', { name: 'Reset Filters', exact: true })
      .click();
    await expect(filters).not.toContainText('1');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

test('a phone user can remove individual filters and continue from the remaining control', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto(
    '/home/monitoring?botId=old-bot&botId=keep-bot&pipelineId=old-processor&pipelineId=keep-processor',
  );
  const trigger = page.getByTestId('monitoring-filters');
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Filters', exact: true });
  const bot = panel.getByRole('button', {
    name: 'Remove filter: old-bot',
    exact: true,
  });
  const processor = panel.getByRole('button', {
    name: 'Remove filter: old-processor',
    exact: true,
  });
  const keepBot = panel.getByRole('button', {
    name: 'Remove filter: keep-bot',
    exact: true,
  });
  const keepProcessor = panel.getByRole('button', {
    name: 'Remove filter: keep-processor',
    exact: true,
  });
  await expect(trigger).toContainText('4');
  const query = page.waitForRequest((r) => {
    const u = new URL(r.url());
    return (
      u.pathname.endsWith('/executions') &&
      u.searchParams.get('summary') === 'false' &&
      u.searchParams.getAll('botId').join(',') === 'keep-bot' &&
      u.searchParams.getAll('pipelineId').join(',') ===
        'old-processor,keep-processor'
    );
  });
  await bot.focus();
  await bot.press('Enter');
  await query;
  await expect(keepBot).toBeFocused();
  await expect(trigger).toContainText('3');
  await processor.press('Enter');
  await expect(keepProcessor).toBeFocused();
  await expect(keepBot).toBeVisible();
  await expect(trigger).toContainText('2');
  await keepProcessor.press('Enter');
  await expect(keepBot).toBeFocused();
  await keepBot.press('Enter');
  await expect(panel.locator('#monitoring-filter-bot')).toBeFocused();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('active filters can be removed one by one', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto('/home/monitoring');
  await page.getByTestId('monitoring-filters').click();
  await page.locator('#monitoring-filter-status').click();
  await page.getByRole('option', { name: 'Failed', exact: true }).click();
  await page.locator('#monitoring-filter-mode').click();
  await page.getByRole('option', { name: 'Debug only', exact: true }).click();
  await expect(page.locator('#monitoring-filter-mode')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('dialog', { name: 'Filters', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove filter: Failed' }).click();
  await expect(
    page.getByRole('button', { name: 'Remove filter: Debug only' }),
  ).toBeFocused();
  await expect(page.getByTestId('monitoring-filters')).toContainText('1');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('monitoring-filters')).toBeFocused();
});
