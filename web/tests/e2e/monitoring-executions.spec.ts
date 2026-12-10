import { expect, test } from '@playwright/test';
import {
  installLangBotApiMocks,
  buildExecutionList,
  makeWorkspaceEntry,
} from './fixtures/langbot-api';

const monitoring = {
  messages: [
    {
      id: 'input-one',
      role: 'user',
      message_content: 'Open this execution',
      timestamp: '2026-07-02T10:00:00Z',
      bot_id: 'bot',
      pipeline_id: 'pipe',
      pipeline_name: 'Processor A',
    },
  ],
};
const row = buildExecutionList(monitoring).items[0];
const pageOf = (
  items: unknown[],
  has_more = false,
  next_offset = items.length,
) => ({ items, has_more, next_offset });

test('loads external input images and previews without sending a referrer', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  const imageUrl = 'https://images.example.test/attachment.png';
  const referrers: (string | undefined)[] = [];
  await page.route(imageUrl, async (route) => {
    const referrer = route.request().headers().referer;
    referrers.push(referrer);
    // Match providers that return JSON errors for embedded requests.
    if (referrer) {
      await route.fulfill({ status: 400, json: { error: 'Invalid referrer' } });
      return;
    }
    await route.fulfill({
      contentType: 'image/png',
      headers: { 'Cache-Control': 'no-store' },
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  await page.route('**/api/v1/monitoring/executions/*/*?*', async (route) => {
    await route.fulfill({
      json: {
        code: 0,
        data: {
          source: 'pipeline',
          row,
          pages: {
            inputs: pageOf([
              { id: 'image', content: [{ type: 'Image', url: imageUrl }] },
            ]),
            outputs: pageOf([]),
            deliveries: pageOf([]),
            errors: pageOf([]),
          },
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  await page
    .getByRole('button')
    .filter({ hasText: 'Open this execution' })
    .click();
  const thumbnail = page.getByRole('img', { name: 'Message attachment' });
  await expect
    .poll(() => thumbnail.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(1);
  await thumbnail.click();
  const preview = page.getByRole('img', { name: 'Preview', exact: true });
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(1);
  expect(referrers).toEqual([undefined, undefined]);
});

test('loads collapsed history on demand, retries and pages without reloading it on reopen', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  const requests: string[] = [];
  let failHistory = true;
  await page.route('**/api/v1/monitoring/executions/*/*?*', async (route) => {
    const url = new URL(route.request().url());
    const section = url.searchParams.get('section');
    requests.push(url.search);
    if (section === 'conversation' && failHistory) {
      failHistory = false;
      await route.fulfill({
        status: 500,
        json: { code: 500, msg: 'Temporary failure' },
      });
      return;
    }
    const offset = Number(url.searchParams.get('offset') || 0);
    const pages =
      section === 'overview'
        ? {
            inputs: pageOf([{ id: 'input', content: 'Selected message' }]),
            outputs: pageOf([]),
            deliveries: pageOf([]),
            errors: pageOf([]),
          }
        : section === 'conversation'
          ? {
              conversation: pageOf(
                [
                  {
                    id: `history-${offset}`,
                    content: offset ? 'Older history' : 'Recent history',
                  },
                ],
                offset === 0,
                offset + 1,
              ),
            }
          : { related: pageOf([]) };
    await route.fulfill({
      json: { code: 0, data: { source: 'pipeline', row, pages } },
    });
  });
  await page.goto('/home/monitoring');
  await page
    .getByRole('button')
    .filter({ hasText: 'Open this execution' })
    .click();
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByText('Selected message').filter({ visible: true }),
  ).toBeVisible();
  expect(requests).toEqual(['?section=overview']);
  const historyTab = sheet.getByRole('tab', { name: /^Conversation context/ });
  const history = sheet.getByRole('tabpanel');
  await historyTab.click();
  await expect(history.getByRole('alert')).toBeVisible();
  await history.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(
    history.getByText('Recent history').filter({ visible: true }),
  ).toBeVisible();
  await history.getByRole('button', { name: 'Load more', exact: true }).click();
  await expect(
    history.getByText('Older history').filter({ visible: true }),
  ).toBeVisible();
  await expect(
    history.getByText('Recent history').filter({ visible: true }),
  ).toBeVisible();
  const count = requests.length;
  // Browsing the diagnostic strip does not request data until a tab is activated.
  const tools = sheet.getByRole('tab', { name: /^Tool calls/ });
  await historyTab.focus();
  await page.keyboard.press('Home');
  await expect(
    sheet.getByRole('tablist').getByRole('tab').first(),
  ).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tools).toBeFocused();
  await expect(historyTab).toHaveAttribute('aria-selected', 'true');
  expect(requests.length).toBe(count);
  await page.keyboard.press('Enter');
  await expect(
    sheet.getByRole('tabpanel', { name: /^Tool calls/ }),
  ).toBeVisible();
  await page.keyboard.press('End');
  await expect(historyTab).toBeFocused();
  await page.keyboard.press('Space');
  await expect(
    sheet.getByRole('tabpanel', { name: /^Conversation context/ }),
  ).toBeVisible();
  await expect(
    history.getByText('Older history').filter({ visible: true }),
  ).toBeVisible();
  expect(requests.slice(count)).toEqual(['?section=tool_calls&offset=0']);
  expect(requests.every((query) => !query.includes('section=related'))).toBe(
    true,
  );
});

test('a nonempty diagnostic opens first and arrow keys leave its data in place', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  const reads: string[] = [];
  await page.route('**/api/v1/monitoring/executions/*/*?*', (r) => {
    const section = new URL(r.request().url()).searchParams.get('section')!;
    reads.push(section);
    return r.fulfill({
      json: {
        code: 0,
        data: {
          source: 'pipeline',
          row,
          counts: { tool_calls: 1 },
          pages: section === 'overview' ? {} : { [section]: pageOf([]) },
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  await page
    .getByRole('button')
    .filter({ hasText: 'Open this execution' })
    .click();
  const sheet = page.getByRole('dialog');
  const tools = sheet.getByRole('tab', { name: /^Tool calls/ });
  await expect(
    sheet.getByRole('tabpanel', { name: /^Tool calls/ }),
  ).toBeVisible();
  await expect.poll(() => reads).toEqual(['overview', 'tool_calls']);
  await tools.focus();
  await page.keyboard.press('End');
  await expect(
    sheet.getByRole('tab', { name: /^Conversation context/ }),
  ).toBeFocused();
  await expect(tools).toHaveAttribute('aria-selected', 'true');
  expect(reads).toEqual(['overview', 'tool_calls']);
});

test('ignores a late history response after selecting a different execution', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  let releaseHistory: (() => void) | undefined;
  const requested: string[] = [];
  await page.route('**/api/v1/monitoring/executions/*/*?*', async (route) => {
    const url = new URL(route.request().url());
    const section = url.searchParams.get('section');
    const sibling = url.pathname.endsWith('/sibling');
    requested.push(`${sibling ? 'sibling' : 'original'}:${section}`);
    if (section === 'conversation')
      await new Promise<void>((resolve) => {
        releaseHistory = resolve;
      });
    const pages =
      section === 'overview'
        ? {
            inputs: pageOf([
              {
                id: 'input',
                content: sibling ? 'Sibling selection' : 'Original selection',
              },
            ]),
            outputs: pageOf([]),
            deliveries: pageOf([]),
            errors: pageOf([]),
          }
        : section === 'related'
          ? {
              related: pageOf([
                { ...row, id: 'sibling', target_name: 'Processor B' },
              ]),
            }
          : {
              conversation: pageOf([
                { id: 'late', content: 'Late old history' },
              ]),
            };
    await route.fulfill({
      json: {
        code: 0,
        data: {
          source: 'pipeline',
          row: sibling ? { ...row, id: 'sibling' } : row,
          pages,
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  await page
    .getByRole('button')
    .filter({ hasText: 'Open this execution' })
    .click();
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByText('Original selection').filter({ visible: true }),
  ).toBeVisible();
  await sheet.getByRole('tab', { name: /^Conversation context/ }).click();
  await expect.poll(() => !!releaseHistory).toBe(true);
  await sheet.getByRole('tab', { name: /^Related executions/ }).click();
  await sheet.getByRole('button', { name: /Processor B/ }).click();
  await expect(
    sheet.getByText('Sibling selection').filter({ visible: true }),
  ).toBeVisible();
  const response = page.waitForResponse(
    (res) => new URL(res.url()).searchParams.get('section') === 'conversation',
  );
  releaseHistory!();
  await response;
  await expect(sheet.getByText('Late old history')).toHaveCount(0);
  expect(requested.filter((value) => value.startsWith('sibling:'))).toEqual([
    'sibling:overview',
  ]);
});

test('renders typed and custom events without duplicate text or empty attachment messages', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  await page.route('**/api/v1/monitoring/executions/*/*?*', async (route) => {
    await route.fulfill({
      json: {
        code: 0,
        data: {
          source: 'pipeline',
          row,
          pages: {
            inputs: pageOf([
              {
                id: 'message',
                content: {
                  text: '你好~',
                  contents: [{ type: 'text', text: '你好~', image_url: null }],
                  attachments: [],
                },
              },
              {
                id: 'member',
                event_type: 'group.member_banned',
                content: {
                  member: { id: 'member-42', nickname: 'Alice' },
                  group: { id: 'group-9' },
                  duration: 0,
                  permanent: false,
                  custom: { reason: 'Moderation reason' },
                },
              },
              {
                id: 'edited',
                content: {
                  message_chain: [{ type: 'Plain', text: 'Typed chain text' }],
                  editor: { id: 'editor-7' },
                  new_content: [{ type: 'Plain', text: 'Updated text' }],
                },
              },
              {
                id: 'custom',
                content: {
                  type: 'CustomEvent',
                  text: 'Distinct text',
                  content: 'Different content',
                  properties: { nested: ['custom-value'] },
                },
              },
              {
                id: 'same-again',
                content: {
                  text: '你好~',
                  contents: [{ type: 'text', text: '你好~' }],
                },
              },
              {
                id: 'image',
                content: {
                  contents: [
                    {
                      type: 'image_url',
                      image_url: {
                        url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
                      },
                    },
                  ],
                },
              },
            ]),
            outputs: pageOf([
              {
                id: 'assistant',
                content: {
                  content: 'Agent answer',
                  tool_calls: [
                    {
                      id: 'tool-1',
                      function: {
                        name: 'event_reply',
                        arguments: '{"text":"sent"}',
                      },
                    },
                  ],
                },
                attachments: [],
              },
            ]),
            deliveries: pageOf([]),
          },
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  await page
    .getByRole('button')
    .filter({ hasText: 'Open this execution' })
    .click();
  const sheet = page.getByRole('dialog');
  // One trigger message; journaled copies stay folded under raw events.
  await expect(
    sheet.getByText('你好~', { exact: true }).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(sheet.getByText('[Empty message]', { exact: true })).toHaveCount(
    0,
  );
  await sheet.getByRole('button', { name: /^Raw events \(6\)/ }).click();
  await expect(
    sheet.getByText('你好~', { exact: true }).filter({ visible: true }),
  ).toHaveCount(3);
  for (const details of await sheet
    .getByRole('button', { name: /^Raw data$/ })
    .all())
    await details.click();
  for (const text of [
    'Agent answer',
    'member-42',
    'Alice',
    'group-9',
    'Moderation reason',
    '0',
    'false',
    'Typed chain text',
    'editor-7',
    'Updated text',
    'Distinct text',
    'Different content',
    'custom-value',
  ]) {
    await expect(
      sheet.getByText(text, { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
  }
  // Tool calls of a generated reply stay reachable in its raw data.
  await expect(sheet).toContainText('event_reply');
  await expect(
    sheet.getByRole('img', { name: 'Message attachment' }),
  ).toBeVisible();
});

test('pages a long trace without dropping inputs and opens related executions', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  const requests: string[] = [];
  await page.route('**/api/v1/monitoring/executions/*/*?*', async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.search);
    const sibling = url.pathname.endsWith('/sibling');
    const more = url.searchParams.get('section') === 'events';
    await route.fulfill({
      json: {
        code: 0,
        data: {
          source: 'pipeline',
          row: sibling
            ? { ...row, id: 'sibling', target_name: 'Processor B' }
            : row,
          pages: more
            ? {
                events: pageOf(
                  [
                    {
                      id: 101,
                      sequence: 101,
                      type: 'run.completed',
                      data: { final: 'Last trace event' },
                    },
                  ],
                  false,
                  101,
                ),
              }
            : {
                inputs: pageOf([
                  {
                    id: 'in',
                    content: sibling ? 'Sibling input' : 'Original input',
                  },
                ]),
                outputs: pageOf([
                  { id: 'out', content: 'Generated but not sent' },
                ]),
                deliveries: pageOf([]),
                events: pageOf(
                  [{ id: 1, sequence: 1, type: 'run.started', data: {} }],
                  true,
                  100,
                ),
                related: pageOf(
                  sibling
                    ? []
                    : [{ ...row, id: 'sibling', target_name: 'Processor B' }],
                ),
              },
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  const origin = page
    .getByRole('button')
    .filter({ hasText: 'Open this execution' });
  await origin.focus();
  await page.keyboard.press('Space');
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByText('Generated but not sent').filter({ visible: true }),
  ).toBeVisible();
  await expect(
    sheet.getByRole('heading', { name: /Delivery records\s*0$/ }),
  ).toBeVisible();
  await sheet.getByRole('tab', { name: /^Execution events\s*1\+$/ }).click();
  await sheet.getByRole('button', { name: 'Load more' }).click();
  await expect(sheet.getByText('run.completed', { exact: true })).toBeVisible();
  await expect(
    sheet.getByText('Original input').filter({ visible: true }),
  ).toBeVisible();
  expect(
    requests.some(
      (query) =>
        query.includes('section=events') && query.includes('offset=100'),
    ),
  ).toBe(true);
  await sheet.getByRole('tab', { name: /^Related executions\s*1$/ }).click();
  await sheet.getByRole('button', { name: /Processor B/ }).click();
  await expect(
    sheet.getByText('Sibling input').filter({ visible: true }),
  ).toBeVisible();
  await expect(
    sheet.getByText('Original input').filter({ visible: true }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(origin).toBeFocused();
});

test('shows non-message events without fabricating a reply or a processor', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const event = {
    ...row,
    source: 'event',
    id: 'event-only',
    event_id: 'event-only',
    target_id: null,
    target_kind: 'event',
    target_name: null,
    title: 'group.member.joined',
    input_preview: 'Member joined',
    status_group: 'ignored',
    status: 'ignored',
  };
  await page.route('**/api/v1/monitoring/executions?*', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: { ...buildExecutionList(monitoring), items: [event] },
      },
    }),
  );
  await page.route('**/api/v1/monitoring/executions/event/*?*', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          source: 'event',
          row: event,
          pages: {
            inputs: pageOf([
              {
                id: 'event-only',
                event_type: 'group.member.joined',
                content: { member_id: 'member-42' },
                metadata: {
                  routes: [
                    { status: 'not_matched', reason: 'No matching route' },
                  ],
                },
              },
            ]),
            outputs: pageOf([]),
            deliveries: pageOf([]),
          },
        },
      },
    }),
  );
  await page.goto('/home/monitoring');
  await page.getByRole('button').filter({ hasText: 'Member joined' }).click();
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByRole('heading', { name: 'No processor run' }),
  ).toBeVisible();
  // The event's own properties are the readable trigger body.
  await expect(sheet.getByText('member-42', { exact: true })).toBeVisible();
  await sheet
    .getByRole('button', { name: /^Raw data$/ })
    .first()
    .click();
  await expect(sheet.getByText(/No matching route/)).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    document.execCommand = () => false;
  });
  await sheet.getByRole('button', { name: 'Copy JSON' }).first().click();
  await expect(page.getByText('Copy Failed', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Copy Successfully', { exact: true }),
  ).toHaveCount(0);

  await expect(
    sheet.getByRole('heading', { name: /Delivery records\s*0$/ }),
  ).toBeVisible();
});

test('filters all three processor kinds with the sidebar icons', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const processors = [
    { uuid: 'agent-one', name: 'Agent One', kind: 'agent', emoji: '🤖' },
    {
      uuid: 'pipeline-one',
      name: 'Pipeline One',
      kind: 'pipeline',
      emoji: '⚙️',
    },
    {
      uuid: 'event-one',
      name: 'Event One',
      kind: 'event_processor',
      emoji: '🧩',
    },
  ];
  await page.route('**/api/v1/agents', (route) =>
    route.fulfill({ json: { code: 0, data: { agents: processors } } }),
  );
  await page.goto('/home/monitoring');
  await page.getByTestId('monitoring-filters').click();
  const filter = page.locator('#monitoring-filter-processor');
  await filter.click();
  const popup = page.getByRole('dialog', { name: 'Processor' });
  for (const processor of processors) {
    const option = popup.getByRole('checkbox', {
      name: processor.name,
      exact: true,
    });
    await expect(
      option.locator('..').getByText(processor.emoji, { exact: true }),
    ).toBeVisible();
    const request = page.waitForRequest((req) => {
      const url = new URL(req.url());
      return (
        url.pathname.endsWith('/monitoring/executions') &&
        url.searchParams.getAll('pipelineId').includes(processor.uuid)
      );
    });
    await option.check();
    await request;
    await expect(option).toBeChecked();
  }
  await expect(filter).toContainText('3');
  await popup
    .getByRole('button', { name: 'All Processors', exact: true })
    .click();
  await expect(popup.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(filter).toContainText('All Processors');
});

test('shares mode and status filters with dashboard charts and records', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto('/home/monitoring');
  await page.getByTestId('monitoring-filters').click();
  for (const [id, option, parameter, value] of [
    ['monitoring-filter-mode', 'Debug only', 'mode', 'debug'],
    ['monitoring-filter-status', 'Failed', 'status', 'failed'],
  ]) {
    await page.locator(`#${id}`).click();
    const requests = ['/monitoring/data', '/monitoring/executions'].map(
      (path) =>
        page.waitForRequest((req) => {
          const url = new URL(req.url());
          return (
            url.pathname.endsWith(path) &&
            url.searchParams.get(parameter) === value
          );
        }),
    );
    await page.getByRole('option', { name: option, exact: true }).click();
    await Promise.all(requests);
  }
});

test('restores filter trigger focus when closing with Escape', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto('/home/monitoring');
  for (const id of ['time', 'bot', 'mode', 'status']) {
    if (id === 'bot') await page.getByTestId('monitoring-filters').click();
    const trigger = page.locator(`#monitoring-filter-${id}`);
    await trigger.click();
    const picker =
      id === 'bot'
        ? page.getByRole('dialog', { name: 'Bot', exact: true })
        : page.getByRole('listbox');
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(picker).toHaveCount(0);
  }
});

test('keeps the custom range dialog focused when its select closes', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto('/home/monitoring');
  await page.locator('#monitoring-filter-time').click();
  await page
    .getByRole('option', { name: 'Custom time range', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Custom time range' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input').first()).toBeFocused();
});

test.describe('custom ranges across a clock change', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('identifies a skipped local hour before applying the range', async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    await page.goto('/home/monitoring');
    const time = page.locator('#monitoring-filter-time');
    await time.click();
    await page.getByRole('option', { name: 'Custom time range' }).click();
    const dialog = page.getByRole('dialog', { name: 'Custom time range' });
    const start = dialog.getByLabel('Start time'),
      end = dialog.getByLabel('End time');
    const confirm = dialog.getByRole('button', {
      name: 'Confirm',
      exact: true,
    });
    await end.fill('2025-03-09T03:45');
    await start.fill('2025-03-09T02:15');
    await expect(start).toHaveAccessibleDescription(
      /clock skips this local time/,
    );
    await expect(confirm).toBeDisabled();
    await start.fill('2025-03-09T01:45');
    await expect(confirm).toBeEnabled();
    await end.fill('2025-03-09T02:30');
    await expect(end).toHaveAttribute('aria-invalid', 'true');
    await expect(confirm).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(time).toBeFocused();
  });
});

test('custom hours stay visible on the failure card and match its full list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/executions?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('summary') !== 'false') return route.fallback();
    return route.fulfill({
      json: {
        code: 0,
        data: {
          items: [
            {
              ...row,
              status: 'error',
              status_group: 'failed',
              has_error: true,
            },
          ],
          total: 4,
          has_more: true,
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  const time = page.locator('#monitoring-filter-time');
  await time.click();
  await page.getByRole('option', { name: 'Custom time range' }).click();
  const dialog = page.getByRole('dialog', { name: 'Custom time range' });
  const start = '2025-10-16T08:15',
    end = '2025-10-16T11:45';
  await dialog.getByLabel('Start time').fill(start);
  await dialog.getByLabel('End time').fill(end);
  const [from, to] = await page.evaluate(
    ([a, b]) => [new Date(a).toISOString(), new Date(b).toISOString()],
    [start, end],
  );
  const matches = (url: string, limit: string) => {
    const u = new URL(url);
    return (
      u.pathname.endsWith('/executions') &&
      u.searchParams.get('limit') === limit &&
      u.searchParams.get('startTime') === from &&
      u.searchParams.get('endTime') === to &&
      u.searchParams.get('status') === 'failed'
    );
  };
  const preview = page.waitForRequest((r) => matches(r.url(), '3'));
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await preview;
  await expect(time).toBeFocused();
  const card = page.getByRole('region', { name: 'Run failures' });
  await expect(card).toContainText(/8:15.*11:45/);
  await expect(time).toHaveAccessibleDescription(/8:15.*11:45/);
  const full = page.waitForRequest((r) => matches(r.url(), '50'));
  await card.getByRole('button', { name: 'View failed runs (4)' }).click();
  await full;
});
test('remembers all filters on reload and persists resetting them', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/platform/bots', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          bots: [{ uuid: 'bot-one', name: 'Saved Bot', adapter: 'aiocqhttp' }],
        },
      },
    }),
  );
  await page.route('**/api/v1/agents', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          agents: [
            {
              uuid: 'processor-one',
              name: 'Saved Processor',
              kind: 'agent',
              emoji: '🤖',
            },
          ],
        },
      },
    }),
  );
  await page.goto('/home/monitoring');
  const selections = [
    ['bot', 'Saved Bot'],
    ['processor', 'Saved Processor'],
    ['mode', 'Debug only'],
    ['status', 'Failed'],
    ['time', 'Last 7 days'],
  ];
  await page.locator('#monitoring-filter-time').click();
  await page.getByRole('option', { name: 'Last 7 days' }).click();
  await page.getByTestId('monitoring-filters').click();
  for (const [id, label] of selections.slice(0, -1)) {
    await page.locator(`#monitoring-filter-${id}`).click();
    if (id === 'processor' || id === 'bot') {
      const picker = page.getByRole('dialog', {
        name: id === 'bot' ? 'Bot' : 'Processor',
        exact: true,
      });
      const checkbox = picker.getByRole('checkbox', {
        name: label,
        exact: true,
      });
      await checkbox.check();
      await expect(checkbox).toBeChecked();
      await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
    } else {
      await page.getByRole('option', { name: label, exact: true }).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
    }
    // The previous popup must finish restoring focus before opening another.
    await expect(page.locator(`#monitoring-filter-${id}`)).toBeFocused();
  }
  await page.reload();
  await page.getByTestId('monitoring-filters').click();
  for (const [id, label] of selections) {
    if (id === 'processor') {
      await page.locator('#monitoring-filter-processor').click();
      await expect(
        page.getByRole('checkbox', { name: label, exact: true }),
      ).toBeChecked();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Processor' })).toHaveCount(
        0,
      );
    } else
      await expect(page.locator(`#monitoring-filter-${id}`)).toContainText(
        label,
      );
  }
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: 'Reset Filters', exact: true })
    .click();
  await page.reload();
  await page.getByTestId('monitoring-filters').click();
  for (const [id, label] of [
    ['bot', 'All Bots'],
    ['processor', 'All Processors'],
    ['mode', 'Live + debug'],
    ['status', 'All statuses'],
    ['time', 'Last 24 hours'],
  ]) {
    await expect(page.locator(`#monitoring-filter-${id}`)).toContainText(label);
  }
});

test('bot filter distinguishes a slow inventory from an empty workspace', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let release!: () => void;
  const pending = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/api/v1/platform/bots', async (route) => {
    await pending;
    await route.fulfill({ json: { code: 0, data: { bots: [] } } });
  });
  await page.goto('/home/monitoring');
  await page.getByTestId('monitoring-filters').click();
  await page.locator('#monitoring-filter-bot').click();
  const picker = page.getByRole('dialog', { name: 'Bot', exact: true });
  const search = picker.getByRole('textbox', { name: 'Search' });
  try {
    await search.fill('line');
    await expect(picker.getByRole('status')).toContainText('Loading');
  } finally {
    release();
  }
  await expect(picker.getByRole('status')).toHaveText('No matching results');
  await search.fill('');
  await expect(picker.getByRole('status')).toHaveText(
    'No bots in this workspace.',
  );
  await expect(search).toBeFocused();
});

test('bot filter retries its inventory without clearing the search or linked selection', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let failed = true,
    calls = 0;
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/api/v1/platform/bots', async (route) => {
    calls++;
    if (failed) return route.fulfill({ status: 503, json: { code: 503 } });
    await held;
    return route.fulfill({
      json: {
        code: 0,
        data: {
          bots: [{ uuid: 'line-one', name: 'Line One', adapter: 'aiocqhttp' }],
        },
      },
    });
  });
  await page.goto('/home/monitoring?botId=line-one');
  await page.getByTestId('monitoring-filters').click();
  await page.locator('#monitoring-filter-bot').click();
  const picker = page.getByRole('dialog', { name: 'Bot', exact: true });
  const retry = picker.getByRole('button', { name: 'Retry' });
  const search = picker.getByRole('textbox', { name: 'Search' });
  await search.fill('line');
  await expect(
    picker.getByRole('checkbox', { name: 'line-one' }),
  ).toBeChecked();
  await expect(picker.getByRole('status')).toHaveCount(0);
  const before = calls;
  await retry.focus();
  await retry.press('Enter');
  await expect.poll(() => calls).toBe(before + 1);
  await expect(retry).toBeFocused();
  failed = false;
  await retry.press('Enter');
  const busy = picker.getByRole('button', { name: /Loading/ });
  try {
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await expect(picker.getByRole('alert')).toHaveCount(0);
    await expect(picker.getByRole('status')).not.toContainText(
      'Failed to load',
    );
    await busy.press('Enter');
  } finally {
    release();
  }
  await expect(
    picker.getByRole('checkbox', { name: 'Line One', exact: true }),
  ).toBeChecked();
  await expect(search).toHaveValue('line');
  await expect(search).toBeFocused();
  expect(calls).toBe(before + 2);
  await expect(page).toHaveURL(/botId=line-one/);
});

test('linked bot filters show every selected bot and retain other filters when edited', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/platform/bots', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: {
          bots: [
            { uuid: 'receiving', name: 'Receiving', adapter: 'aiocqhttp' },
            { uuid: 'packing', name: 'Packing', adapter: 'aiocqhttp' },
          ],
        },
      },
    }),
  );
  const preview = (ids: string[]) =>
    page.waitForRequest((r) => {
      const u = new URL(r.url());
      return (
        u.pathname.endsWith('/executions') &&
        u.searchParams.get('summary') === 'false' &&
        u.searchParams.getAll('botId').join(',') === ids.join(',') &&
        u.searchParams.get('pipelineId') === 'line'
      );
    });
  const linked = preview(['receiving', 'archived']);
  await page.goto(
    '/home/monitoring?botId=receiving&botId=archived&botId=receiving&pipelineId=line',
  );
  await linked;
  await page.getByTestId('monitoring-filters').click();
  const trigger = page.locator('#monitoring-filter-bot');
  await expect(trigger).toContainText('2');
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Bot', exact: true });
  await expect(
    picker.getByRole('checkbox', { name: 'Receiving' }),
  ).toBeChecked();
  const archived = picker.getByRole('checkbox', { name: 'archived' });
  await expect(archived).toBeChecked();
  const remaining = preview(['receiving']);
  await archived.focus();
  await archived.press('Space');
  await remaining;
  await expect(archived).toBeFocused();
  await expect(archived).not.toBeChecked();
  const search = picker.getByRole('textbox', { name: 'Search' });
  await search.fill('unknown query');
  await expect(picker.getByRole('status')).toHaveText('No matching results');
  await search.fill('pack');
  await expect(picker.getByRole('checkbox')).toHaveCount(1);
  const added = preview(['receiving', 'packing']);
  await picker.getByRole('checkbox', { name: 'Packing' }).check();
  await added;
  await expect(page).not.toHaveURL(/botId=/);
  await page.reload();
  await page.getByTestId('monitoring-filters').click();
  await trigger.click();
  await expect(picker.getByRole('checkbox', { name: 'Packing' })).toBeChecked();
  await expect(
    picker.getByRole('checkbox', { name: 'Receiving' }),
  ).toBeChecked();
  const all = preview([]);
  await picker.getByRole('button', { name: 'All Bots' }).click();
  await all;
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText('All Bots');
});

for (const broken of ['agents', 'workflows'] as const) {
  test(`processor filter recovers ${broken} while preserving the other selection`, async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    const calls = { agents: 0, workflows: 0 };
    let fail = true;
    for (const source of ['agents', 'workflows'] as const) {
      await page.route('**/api/v1/' + source, (r) => {
        calls[source]++;
        return source === broken && fail
          ? r.fulfill({ status: 503, json: { code: 503 } })
          : r.fulfill({
              json: {
                code: 0,
                data: {
                  [source]: [
                    {
                      uuid: source + '-id',
                      name: source + ' item',
                      kind: source === 'agents' ? 'agent' : 'workflow',
                    },
                  ],
                },
              },
            });
      });
    }
    await page.goto('/home/monitoring');
    await page.getByTestId('monitoring-filters').click();
    await page.locator('#monitoring-filter-processor').click();
    const picker = page.getByRole('dialog', { name: 'Processor', exact: true });
    const other = broken === 'agents' ? 'workflows' : 'agents';
    const ready = picker.getByRole('checkbox', {
      name: other + ' item',
      exact: true,
    });
    await ready.check();
    const alert = picker.getByRole('alert');
    await expect(alert).toContainText('Could not load');
    const previous = calls[other];
    fail = false;
    await alert.getByRole('button', { name: 'Retry' }).click();
    await expect(
      picker.getByRole('checkbox', { name: broken + ' item', exact: true }),
    ).toBeVisible();
    await expect(ready).toBeChecked();
    await expect(alert).toHaveCount(0);
    expect(calls[other]).toBe(previous);
  });
}

test('entering the dashboard refreshes an already loaded workflow catalog', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let name = 'Original receipt flow';
  await page.route('**/api/v1/workflows', (r) =>
    r.fulfill({
      json: { code: 0, data: { workflows: [{ uuid: 'receipt', name }] } },
    }),
  );
  await page.goto('/home/agents');
  await expect(
    page.getByRole('link', { name: /Original receipt flow/ }).first(),
  ).toBeVisible();
  name = 'Updated receipt flow';
  const refreshed = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/v1/workflows' && r.ok(),
  );
  await page
    .getByRole('link', { name: 'Dashboard', exact: true })
    .first()
    .click();
  await refreshed;
  await page.getByTestId('monitoring-filters').click();
  await page.locator('#monitoring-filter-processor').click();
  const picker = page.getByRole('dialog', { name: 'Processor', exact: true });
  await expect(
    picker.getByRole('checkbox', { name, exact: true }),
  ).toBeVisible();
  await expect(picker.getByText('Original receipt flow')).toHaveCount(0);
});

test('a slow workflow catalog leaves available processors selectable on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await installLangBotApiMocks(page, { authenticated: true });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/agents', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          agents: [{ uuid: 'qa', name: 'Order assistant', kind: 'agent' }],
        },
      },
    }),
  );
  await page.route('**/api/v1/workflows', async (route) => {
    await held;
    await route.fulfill({
      json: {
        code: 0,
        data: { workflows: [{ uuid: 'receipt', name: 'Receipt workflow' }] },
      },
    });
  });
  await page.goto('/home/monitoring');
  const picker = page.getByRole('dialog', { name: 'Processor', exact: true });
  const agent = picker.getByRole('checkbox', {
    name: 'Order assistant',
    exact: true,
  });
  try {
    await page.getByTestId('monitoring-filters').click();
    await page.locator('#monitoring-filter-processor').click();
    await expect(picker.getByRole('status')).toContainText('Loading');
    await agent.check();
  } finally {
    release();
  }
  await expect(
    picker.getByRole('checkbox', { name: 'Receipt workflow', exact: true }),
  ).toBeVisible();
  await expect(agent).toBeChecked();
  await expect(picker.getByRole('status')).toHaveCount(0);
});

test('command processors can be selected individually and as a group for failed runs', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const agents = [
    { uuid: 'cmd-a', name: 'Check delivery', kind: 'command_processor' },
    { uuid: 'cmd-b', name: 'Check stock', kind: 'command_processor' },
    { uuid: 'plugin-a', name: 'Receipt event', kind: 'event_processor' },
  ];
  await page.route('**/api/v1/agents', (r) =>
    r.fulfill({ json: { code: 0, data: { agents } } }),
  );
  const runs = Array.from({ length: 4 }, (_, i) => ({
    ...row,
    source: 'agent',
    id: 'err-' + i,
    status: 'failed',
    status_group: 'failed',
    has_error: true,
    handling: 'command',
    command_kind: 'processor',
    target_kind: 'command_processor',
    target_id: agents[i % 2].uuid,
    target_name: agents[i % 2].name,
  }));
  await page.route('**/executions?*', (route) => {
    const q = new URL(route.request().url()).searchParams;
    const ids = q.getAll('pipelineId');
    const matched = runs.filter(
      (r) => !ids.length || ids.includes(r.target_id),
    );
    const limit = Number(q.get('limit'));
    return route.fulfill({
      json: {
        code: 0,
        data: {
          items: matched.slice(0, limit),
          total: matched.length,
          has_more: matched.length > limit,
        },
      },
    });
  });
  await page.route('**/executions/agent/err-0?*', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          source: 'agent',
          row: runs[0],
          pages: {
            inputs: pageOf([]),
            outputs: pageOf([]),
            deliveries: pageOf([]),
            errors: pageOf([]),
          },
        },
      },
    }),
  );
  const query = (limit: string, ids: string[]) =>
    page.waitForRequest((r) => {
      const u = new URL(r.url());
      return (
        u.pathname.endsWith('/executions') &&
        u.searchParams.get('status') === 'failed' &&
        u.searchParams.get('limit') === limit &&
        u.searchParams.getAll('pipelineId').join(',') === ids.join(',') &&
        u.searchParams.get('botId') === 'line'
      );
    });
  await page.goto('/home/monitoring?botId=line');
  const filters = page.getByTestId('monitoring-filters');
  await filters.click();
  await page.locator('#monitoring-filter-processor').click();
  const picker = page.getByRole('dialog', { name: 'Processor', exact: true });
  const group = picker.getByRole('checkbox', { name: /Command processor/ });
  const first = picker.getByRole('checkbox', { name: 'Check delivery' });
  const one = query('3', ['cmd-a']);
  await first.check();
  await one;
  await expect(group).toHaveAttribute('aria-checked', 'mixed');
  const both = query('3', ['cmd-a', 'cmd-b']);
  await group.press('Space');
  await both;
  await expect(
    picker.getByRole('checkbox', { name: 'Check stock' }),
  ).toBeChecked();
  await expect(
    picker.getByRole('checkbox', { name: 'Receipt event' }),
  ).not.toBeChecked();
  await expect(group).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await page.keyboard.press('Escape');
  const full = query('50', ['cmd-a', 'cmd-b']);
  await page
    .getByRole('region', { name: 'Run failures' })
    .getByRole('button', { name: 'View failed runs (4)' })
    .click();
  await full;
  const panel = page.getByRole('tabpanel', { name: 'Executions' });
  const run = panel
    .getByRole('button')
    .filter({ hasText: 'Check delivery' })
    .first();
  await expect(run).toContainText('Command processor');
  await run.click();
  const detail = page.getByRole('dialog');
  await expect(detail).toContainText('Command processor');
  await expect(
    detail.getByRole('link', { name: 'Open object' }),
  ).toHaveAttribute('href', '/home/agents?id=cmd-a');
});

test('a focused processor ID remains operable when its catalog resolves', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/api/v1/agents', async (route) => {
    await held;
    await route.fulfill({
      json: {
        code: 0,
        data: {
          agents: [
            { uuid: 'former', name: 'Recovered processor', kind: 'agent' },
          ],
        },
      },
    });
  });
  await page.goto('/home/monitoring?pipelineId=former');
  await page.getByTestId('monitoring-filters').click();
  const trigger = page.locator('#monitoring-filter-processor');
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Processor', exact: true });
  try {
    await picker.getByRole('checkbox', { name: 'former', exact: true }).focus();
  } finally {
    release();
  }
  const named = picker.getByRole('checkbox', {
    name: 'Recovered processor',
    exact: true,
  });
  await expect(named).toHaveCount(1);
  await expect(named).toBeFocused();
  await page.keyboard.press('Space');
  await expect(named).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('historical processor filters can be removed individually without changing the bot or other processors', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/agents', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: {
          agents: [
            { uuid: 'active', name: 'Current processor', kind: 'agent' },
          ],
        },
      },
    }),
  );
  const preview = (ids: string[]) =>
    page.waitForRequest((r) => {
      const u = new URL(r.url());
      return (
        u.pathname.endsWith('/executions') &&
        u.searchParams.get('summary') === 'false' &&
        u.searchParams.get('botId') === 'line' &&
        u.searchParams.getAll('pipelineId').join(',') === ids.join(',')
      );
    });
  const linked = preview(['active', 'former']);
  await page.goto(
    '/home/monitoring?botId=line&pipelineId=active&pipelineId=former&pipelineId=former',
  );
  await linked;
  const trigger = page.locator('#monitoring-filter-processor');
  await page.getByTestId('monitoring-filters').click();
  await expect(trigger).toContainText('2');
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Processor', exact: true });
  const archived = picker.getByRole('checkbox', {
    name: 'former',
    exact: true,
  });
  await expect(archived).toBeChecked();
  const current = picker.getByRole('checkbox', { name: 'Current processor' });
  await expect(current).toBeChecked();
  const edited = preview(['active']);
  await archived.focus();
  await archived.press('Space');
  await edited;
  await expect(archived).toBeFocused();
  await expect(archived).not.toBeChecked();
  await expect(current).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(archived).toHaveCount(0);
  const restored = preview(['active']);
  await page.reload();
  await restored;
});

test('processor search selects matching group members and preserves hidden selections', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await installLangBotApiMocks(page, { authenticated: true });
  await page.route('**/api/v1/agents', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: {
          agents: [
            { uuid: 'a', name: 'Receipt audit', kind: 'agent' },
            { uuid: 'b', name: 'Receipt review', kind: 'agent' },
            { uuid: 'line-12', name: 'Assembly', kind: 'agent' },
            { uuid: 'z', name: 'Dispatch', kind: 'agent' },
          ],
        },
      },
    }),
  );
  await page.goto('/home/monitoring?pipelineId=z&pipelineId=legacy');
  await page.getByTestId('monitoring-filters').click();
  const trigger = page.locator('#monitoring-filter-processor');
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Processor', exact: true });
  const search = picker.getByRole('textbox', { name: 'Search' });
  await search.fill(' ReCeIpT ');
  const selects = page.waitForRequest((r) => {
    const u = new URL(r.url());
    return (
      u.pathname.endsWith('/executions') &&
      u.searchParams.get('summary') === 'false' &&
      u.searchParams.getAll('pipelineId').sort().join(',') === 'a,b,legacy,z'
    );
  });
  await picker.getByRole('checkbox', { name: /Agent.*Select all/i }).check();
  await selects;
  await search.fill('LINE-12');
  await expect(
    picker.getByRole('checkbox', { name: 'Assembly' }),
  ).not.toBeChecked();
  await search.fill('legacy');
  await expect(picker.getByRole('checkbox', { name: 'legacy' })).toBeChecked();
  await search.fill('not-found');
  await expect(picker.getByRole('status')).toHaveText('No matching results');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(search).toHaveValue('');
  await expect(
    picker.getByRole('checkbox', { name: 'Dispatch' }),
  ).toBeChecked();
  await expect(
    picker.getByRole('checkbox', { name: 'Receipt review' }),
  ).toBeChecked();
});

test('reset removes linked resource filters from the URL', async ({ page }) => {
  await installLangBotApiMocks(page, { authenticated: true });
  await page.goto(
    '/home/monitoring?botId=linked-bot&pipelineId=linked-processor',
  );
  await page
    .getByRole('button', { name: 'Reset Filters', exact: true })
    .click();
  await expect(page).toHaveURL(/\/home\/monitoring$/);
  await page.reload();
  await page.getByTestId('monitoring-filters').click();
  await expect(page.locator('#monitoring-filter-bot')).toContainText(
    'All Bots',
  );
  await expect(page.locator('#monitoring-filter-processor')).toContainText(
    'All Processors',
  );
});

test('downloads feedback across pages with the list filters and retries a failed export', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let list: URLSearchParams | undefined;
  const downloads: URLSearchParams[] = [];
  let failure: 'http' | 'json' | null = 'http';
  await page.route('**/feedback?*', (route) => {
    list = new URL(route.request().url()).searchParams;
    const offset = Number(list.get('offset'));
    const feedback = Array.from({ length: offset ? 1 : 50 }, (_, i) => ({
      id: String(i + offset),
      feedback_type: 2,
      timestamp: monitoring.messages[0].timestamp,
      feedback_content: `Feedback ${i + offset + 1}`,
    }));
    return route.fulfill({
      json: {
        code: 0,
        data: {
          feedback,
          total: 51,
          limit: 50,
          offset,
          next_offset: offset ? null : 50,
        },
      },
    });
  });
  await page.route('**/export?*', (route) => {
    downloads.push(new URL(route.request().url()).searchParams);
    if (failure === 'json')
      return route.fulfill({ json: { code: 500, msg: 'Export failed' } });
    return failure === 'http'
      ? route.fulfill({ status: 503, body: 'Unavailable' })
      : route.fulfill({
          contentType: 'text/csv',
          headers: {
            'content-disposition': 'attachment; filename="feedback.csv"',
          },
          body: 'id,rating\n1,dislike',
        });
  });
  await page.goto('/home/monitoring');
  await page.getByRole('tab', { name: 'User Feedback' }).click();
  await page.getByTestId('monitoring-filters').click();
  for (const [id, option] of [
    ['mode', 'Debug only'],
    ['status', 'Failed'],
  ]) {
    await page.locator('#monitoring-filter-' + id).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  }
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: 'Dislike', exact: true }).check();
  await page
    .getByRole('navigation', { name: 'Feedback List' })
    .getByRole('button', { name: 'Next page' })
    .click();
  await expect(page.getByText('Feedback 51', { exact: true })).toBeVisible();
  const expected = new URLSearchParams(list!);
  expect(expected.get('offset')).toBe('50');
  expected.delete('offset');
  expected.delete('limit');
  expected.set('type', 'feedback');
  const openExport = page.getByRole('button', { name: 'Export Data' });
  const item = page.getByRole('menuitem', { name: 'User Feedback · Dislike' });
  await openExport.click();
  await item.click();
  await expect(
    page.getByText('Could not download the CSV. Please try again.'),
  ).toBeVisible();
  failure = 'json';
  await openExport.click();
  const unexpected: string[] = [];
  page.on('download', (download) =>
    unexpected.push(download.suggestedFilename()),
  );
  await item.click();
  await expect.poll(() => downloads.length).toBe(2);
  await expect(openExport).toBeEnabled();
  failure = null;
  await openExport.click();
  const file = page.waitForEvent('download');
  await item.click();
  expect((await file).suggestedFilename()).toBe('feedback.csv');
  expect(downloads).toHaveLength(3);
  expect(unexpected).toEqual(['feedback.csv']);
  for (const query of downloads) {
    expect([...query.entries()].sort()).toEqual([...expected.entries()].sort());
    expect(query.get('feedbackType')).toBe('2');
    expect(query.get('mode')).toBe('debug');
    expect(query.get('status')).toBe('failed');
  }
});

for (const width of [390, 1280]) {
  test(`browses older feedback and filters ratings at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await installLangBotApiMocks(page, { authenticated: true });
    const rows = Array.from({ length: 53 }, (_, index) => ({
      id: String(index),
      feedback_type: index < 51 ? 1 : 2,
      timestamp: monitoring.messages[0].timestamp,
      feedback_content: `Feedback record ${index + 1}`,
    }));
    let available = rows;
    let failSecondPage = false;
    let statsRequests = 0;
    const queries: URLSearchParams[] = [];
    await page.route('**/feedback/stats?*', (route) => {
      statsRequests++;
      expect(
        new URL(route.request().url()).searchParams.has('feedbackType'),
      ).toBe(false);
      return route.fulfill({
        json: {
          code: 0,
          data: {
            total_feedback: available.length,
            total_likes: available.filter((row) => row.feedback_type === 1)
              .length,
            total_dislikes: available.filter((row) => row.feedback_type === 2)
              .length,
            satisfaction_rate: 96,
          },
        },
      });
    });
    await page.route('**/feedback?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      queries.push(query);
      const offset = Number(query.get('offset'));
      const limit = Number(query.get('limit'));
      expect(limit).toBe(50);
      if (failSecondPage && offset === 50)
        return route.fulfill({ status: 503, json: { code: 503 } });
      const type = Number(query.get('feedbackType'));
      const matches = type
        ? available.filter((row) => row.feedback_type === type)
        : available;
      return route.fulfill({
        json: {
          code: 0,
          data: {
            limit,
            offset,
            next_offset:
              offset + limit < matches.length ? offset + limit : null,
            feedback: matches.slice(offset, offset + limit),
            total: matches.length,
          },
        },
      });
    });
    await page.goto('/home/monitoring');
    await page.getByRole('tab', { name: 'User Feedback' }).click();
    const panel = page.getByRole('tabpanel', { name: 'User Feedback' });
    const pager = panel.getByRole('navigation', { name: 'Feedback List' });
    const next = pager.getByRole('button', { name: 'Next page' });
    const prev = pager.getByRole('button', { name: 'Previous page' });
    const heading = panel.getByRole('heading', { name: 'Feedback List' });
    const likes = panel.getByRole('radio', { name: 'Like', exact: true });
    const dislikes = panel.getByRole('radio', {
      name: 'Dislike',
      exact: true,
    });
    const all = panel.getByRole('radio', { name: 'All', exact: true });
    await expect(pager).toContainText('1–50 / 53');
    await expect(prev).toBeDisabled();
    await expect(panel.getByText('96%')).toBeVisible();
    const statsBefore = statsRequests;
    failSecondPage = true;
    await next.focus();
    await page.keyboard.press('Enter');
    const error = panel.getByRole('alert');
    await expect(error).toContainText('Could not load the feedback list.');
    await expect(heading).toBeFocused();
    await expect(prev).toBeEnabled();
    failSecondPage = false;
    await error.getByRole('button', { name: 'Retry' }).click();
    await expect(pager).toContainText('51–53 / 53');
    await expect(
      panel.getByText('Feedback record 53', { exact: true }),
    ).toBeVisible();
    await expect(next).toBeDisabled();
    expect(
      await pager.evaluate((el) => el.getBoundingClientRect().right),
    ).toBeLessThanOrEqual(width);
    await dislikes.check();
    await expect(
      panel.getByText('Feedback record 52', { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText('Feedback record 51', { exact: true }),
    ).toBeHidden();
    await expect(pager).toBeHidden();
    expect(queries.at(-1)?.get('feedbackType')).toBe('2');
    expect(queries.at(-1)?.has('offset')).toBe(false);
    await likes.check();
    await expect(pager).toContainText('1–50 / 51');
    await next.click();
    await expect(pager).toContainText('51–51 / 51');
    await prev.click();
    await expect(pager).toContainText('1–50 / 51');
    await all.check();
    await expect(pager).toContainText('1–50 / 53');
    await next.click();
    await expect(pager).toContainText('51–53 / 53');
    expect(statsRequests).toBe(statsBefore);
    expect(new Set(queries.map((query) => query.get('endTime'))).size).toBe(1);
    await page.locator('#monitoring-filter-time').click();
    await page.getByRole('option', { name: 'Last 7 days' }).click();
    await expect(pager).toContainText('1–50 / 53');
    await next.click();
    await expect(pager).toContainText('51–53 / 53');
    available = rows.slice(0, 12);
    await page.getByRole('button', { name: 'Refresh Data' }).click();
    await expect(
      panel.getByText('Feedback record 1', { exact: true }),
    ).toBeVisible();
    await expect(pager).toBeHidden();
    await dislikes.check();
    await expect(
      panel.getByText('No feedback matches this filter.'),
    ).toBeVisible();
    await expect(panel.getByText('No feedback yet')).toBeHidden();
    await all.check();
    await expect(
      panel.getByText('Feedback record 1', { exact: true }),
    ).toBeVisible();
  });
}

test('follows capped feedback windows without gaps or duplicate entries', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const cap = 3;
  await page.route('**/feedback?*', (route) => {
    const requested = new URL(route.request().url()).searchParams;
    const offset = Math.min(cap, Number(requested.get('offset')));
    const total = requested.get('mode') === 'debug' ? 0 : 9;
    const next = Math.min(offset + 2, cap);
    const feedback = Array.from(
      { length: Math.min(2, Math.max(0, total - offset)) },
      (_, i) => ({
        id: String(offset + i),
        feedback_content: `Record ${offset + i + 1}`,
        feedback_type: 1,
        timestamp: monitoring.messages[0].timestamp,
      }),
    );
    return route.fulfill({
      json: {
        code: 0,
        data: {
          feedback,
          total,
          limit: 2,
          offset,
          next_offset: next > offset && offset + 2 < total ? next : null,
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  await page.getByRole('tab', { name: 'User Feedback' }).click();
  const pager = page.getByRole('navigation', { name: 'Feedback List' });
  const next = pager.getByRole('button', { name: 'Next page' });
  const prev = pager.getByRole('button', { name: 'Previous page' });
  await expect(pager).toContainText('1–2 / 9');
  await next.click();
  await expect(pager).toContainText('3–3 / 9');
  await expect(page.getByText('Record 4', { exact: true })).toBeHidden();
  await next.click();
  await expect(pager).toContainText('4–5 / 9');
  await expect(next).toBeDisabled();
  await expect(
    page.getByText('Narrow the time range or filters to see older feedback.'),
  ).toBeVisible();
  await prev.click();
  await expect(pager).toContainText('3–3 / 9');
  await page.getByTestId('monitoring-filters').click();
  await page.locator('#monitoring-filter-mode').click();
  await page.getByRole('option', { name: 'Debug only' }).click();
  await page.keyboard.press('Escape');
  await expect(
    page.getByText('No feedback matches this filter.'),
  ).toBeVisible();
});

test('returns focus to the feedback heading when refresh removes the open record', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('langbot-dashboard-refresh-interval', '5'),
  );
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  let removed = false;
  await page.route('**/feedback?*', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          feedback: removed
            ? []
            : [
                {
                  id: 'expiring',
                  stream_id: row.id,
                  feedback_type: 1,
                  timestamp: monitoring.messages[0].timestamp,
                  feedback_content: 'Expiring feedback record',
                },
              ],
          total: removed ? 0 : 1,
          limit: 50,
          offset: 0,
          next_offset: null,
        },
      },
    }),
  );
  await page.goto('/home/monitoring');
  await page.getByRole('tab', { name: 'User Feedback' }).click();
  await page.getByRole('button', { name: 'View Conversation' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  removed = true;
  await expect(
    page.getByText('Expiring feedback record', { exact: true }),
  ).toHaveCount(0, { timeout: 15000 });
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('heading', { name: 'Feedback List' }),
  ).toBeFocused();
});

test('retries only the unavailable feedback section and distinguishes an empty list', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let overview: import('@playwright/test').Route | undefined;
  await page.route('**/api/v1/monitoring/data?*', (route) => {
    overview = route;
  });
  let failStats = true;
  let failList = true;
  let release: (() => void) | undefined;
  const retryPending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const statsUrls: string[] = [];
  const listUrls: string[] = [];
  await page.route('**/feedback/stats?*', async (route) => {
    statsUrls.push(route.request().url());
    if (!failStats) await retryPending;
    return failStats
      ? route.fulfill({ status: 503, json: { code: 503 } })
      : route.fulfill({
          json: {
            code: 0,
            data: {
              total_feedback: 12,
              total_likes: 9,
              total_dislikes: 3,
              satisfaction_rate: 75,
            },
          },
        });
  });
  await page.route('**/feedback?*', (route) => {
    listUrls.push(route.request().url());
    return failList
      ? route.fulfill({ status: 503, json: { code: 503 } })
      : route.fulfill({ json: { code: 0, data: { feedback: [], total: 0 } } });
  });
  await page.goto('/home/monitoring');
  await page.getByRole('tab', { name: 'User Feedback' }).click();
  const statsError = page
    .getByRole('alert')
    .filter({ hasText: 'Could not load feedback statistics.' });
  const listError = page
    .getByRole('alert')
    .filter({ hasText: 'Could not load the feedback list.' });
  await expect(statsError).toBeVisible();
  await expect(listError).toBeVisible();
  await expect(page.getByText('No feedback yet')).toBeHidden();
  await expect(
    page.getByText('Satisfaction Rate', { exact: true }),
  ).toBeHidden();
  await expect.poll(() => !!overview).toBe(true);
  await overview!.fulfill({ status: 503, json: { code: 503 } });
  await expect(
    page.getByRole('tab', { name: 'User Feedback' }),
  ).toHaveAttribute('aria-selected', 'true');
  const statsBefore = statsUrls.length;
  const listBefore = listUrls.length;
  failStats = false;
  await statsError.getByRole('button', { name: 'Retry' }).click();
  await expect(statsError).toHaveAttribute('aria-busy', 'true');
  await expect(statsError.getByRole('button')).toBeDisabled();
  await expect(listError.getByRole('button', { name: 'Retry' })).toBeEnabled();
  release!();
  await expect(page.getByText('75%', { exact: true })).toBeVisible();
  await expect(listError).toBeVisible();
  expect(listUrls).toHaveLength(listBefore);
  failList = false;
  await listError.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('No feedback yet')).toBeVisible();
  expect(statsUrls).toHaveLength(statsBefore + 1);
  expect(listUrls).toHaveLength(listBefore + 1);
  expect(listUrls.at(-1)).toBe(listUrls.at(-2));
  expect(statsUrls.at(-1)).toBe(statsUrls.at(-2));
});

test('switching back to an unsuccessful feedback filter keeps its new request busy', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let hold = false;
  let original: import('@playwright/test').Route | undefined;
  let debug: import('@playwright/test').Route | undefined;
  await page.route('**/feedback?*', (route) => {
    if (!hold) return route.fulfill({ status: 503, json: { code: 503 } });
    if (new URL(route.request().url()).searchParams.get('mode') === 'debug')
      debug = route;
    else original = route;
  });
  await page.goto('/home/monitoring');
  await page.getByRole('tab', { name: 'User Feedback' }).click();
  const error = page
    .getByRole('alert')
    .filter({ hasText: 'Could not load the feedback list.' });
  await expect(error.getByRole('button', { name: 'Retry' })).toBeEnabled();
  hold = true;
  await page.getByTestId('monitoring-filters').click();
  await page.locator('#monitoring-filter-mode').click();
  await page.getByRole('option', { name: 'Debug only' }).click();
  await expect.poll(() => !!debug).toBe(true);
  await page.locator('#monitoring-filter-mode').click();
  await page.getByRole('option', { name: 'Live + debug' }).click();
  await expect.poll(() => !!original).toBe(true);
  await page.keyboard.press('Escape');
  await expect(error).toHaveAttribute('aria-busy', 'true');
  await expect(error.getByRole('button')).toBeDisabled();
  await original!.fulfill({
    json: { code: 0, data: { feedback: [], total: 0 } },
  });
  await expect(page.getByText('No feedback yet')).toBeVisible();
  await debug!.fulfill({ status: 503, json: { code: 503 } });
  await expect(error).toBeHidden();
});

test('late feedback from the previous time range cannot replace current records', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let hold = false;
  let oldRequest: import('@playwright/test').Route | undefined;
  const feedback = (label: string) => ({
    code: 0,
    data: {
      total: 1,
      feedback: [
        {
          id: label,
          feedback_content: label,
          timestamp: monitoring.messages[0].timestamp,
          feedback_type: 1,
        },
      ],
    },
  });
  await page.route('**/feedback?*', (route) => {
    if (hold && !oldRequest) {
      oldRequest = route;
      return;
    }
    return route.fulfill({
      json: feedback(hold ? 'Current week' : 'Initial day'),
    });
  });
  await page.route('**/feedback/stats?*', (route) =>
    route.fulfill({ status: 503, json: { code: 503 } }),
  );
  await page.goto('/home/monitoring');
  await page.getByRole('tab', { name: 'User Feedback' }).click();
  await expect(page.getByText('Initial day')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(
    'Could not load feedback statistics.',
  );
  hold = true;
  await page.getByRole('button', { name: 'Refresh Data' }).click();
  await expect.poll(() => !!oldRequest).toBe(true);
  await expect(page.getByText('Initial day')).toBeVisible();
  await page.locator('#monitoring-filter-time').click();
  await page.getByRole('option', { name: 'Last 7 days' }).click();
  await expect(page.getByText('Current week')).toBeVisible();
  const previous = oldRequest!;
  const delivered = page.waitForResponse(
    (response) => response.url() === previous.request().url(),
  );
  await previous.fulfill({ json: feedback('Stale day') });
  await (await delivered).finished();
  await expect(page.getByText('Current week')).toBeVisible();
  await expect(page.getByText('Stale day')).toBeHidden();
});

for (const width of [390, 1280]) {
  test(`inspects error and feedback details with the keyboard at ${width}px`, async ({
    page,
  }) => {
    const timestamp = monitoring.messages[0].timestamp;
    const sessionId = 'session-' + '1234567890'.repeat(12);
    const queryId = 'query-' + 'abcdefghij'.repeat(12);
    const platform = 'platform-' + 'abcdefghij'.repeat(12);
    await page.setViewportSize({ width, height: 844 });
    await installLangBotApiMocks(page, {
      authenticated: true,
      monitoringData: {
        messages: [{ ...monitoring.messages[0], id: queryId }],
        errors: [
          {
            id: 'first',
            error_type: 'Timeout',
            error_message: 'Request timed out',
            stack_trace: 'Trace for first request',
            message_id: queryId,
            session_id: sessionId,
            timestamp,
          },
          {
            id: 'second',
            error_type: 'Disconnected',
            error_message: 'Network lost',
            stack_trace: 'Trace for second request',
            timestamp,
          },
        ],
      },
    });
    await page.route('**/feedback?*', (route) =>
      route.fulfill({
        json: {
          code: 0,
          data: {
            total: 1,
            feedback: [
              {
                id: 'feedback',
                bot_name: 'Quality assistant',
                feedback_type: 1,
                session_id: sessionId,
                feedback_content: 'Inspection complete',
                platform,
                stream_id: queryId,
                timestamp,
              },
            ],
          },
        },
      }),
    );
    await page.goto('/home/monitoring');
    await page.getByRole('tab', { name: 'Error Logs' }).click();
    const first = page.getByRole('button', { name: /Timeout/ });
    const second = page.getByRole('button', { name: /Disconnected/ });
    await first.focus();
    await page.keyboard.press('Space');
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('Trace for first request')).toBeVisible();
    const query = first.getByText('Query ID: ' + queryId);
    await expect(query).toBeVisible();
    expect(await query.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.keyboard.press('Tab');
    const conversation = page.getByRole('button', {
      name: 'View Conversation',
    });
    await expect(conversation).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(conversation).toBeFocused();
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(second).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Trace for second request')).toBeVisible();
    await expect(first).toHaveAttribute('aria-expanded', 'false');

    await page.getByRole('tab', { name: 'User Feedback' }).click();
    const feedback = page.getByRole('button', { name: /Quality assistant/ });
    const badge = feedback.getByText(platform, { exact: true });
    await expect(badge).toBeVisible();
    expect(await badge.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await feedback.focus();
    await page.keyboard.press('Enter');
    const identifier = page.getByText(sessionId, { exact: true });
    await expect(identifier).toBeVisible();
    expect(
      await identifier.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.keyboard.press('Space');
    await expect(feedback).toHaveAttribute('aria-expanded', 'false');
    await expect(identifier).toBeHidden();
  });
}

test('returns from execution details to each originating monitoring tab', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: {
      ...monitoring,
      llmCalls: [
        {
          id: 'model-call',
          message_id: row.id,
          timestamp: monitoring.messages[0].timestamp,
          model_name: 'Test model',
          status: 'success',
          duration: 1,
          input_tokens: 10,
          output_tokens: 5,
          total_tokens: 15,
        },
      ],
      errors: [
        {
          id: 'error-one',
          message_id: row.id,
          timestamp: monitoring.messages[0].timestamp,
          error_type: 'Timeout',
          error_message: 'Test timeout',
        },
      ],
    },
  });
  await page.route('**/feedback?*', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          total: 1,
          feedback: [
            {
              id: 'feedback-one',
              stream_id: row.id,
              timestamp: monitoring.messages[0].timestamp,
              feedback_type: 1,
            },
          ],
        },
      },
    }),
  );
  await page.goto('/home/monitoring');
  for (const name of ['Error Logs', 'Model Calls', 'User Feedback']) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    const entry = page.getByRole('button', { name: 'View Conversation' });
    if (name === 'Error Logs') {
      // Some browsers leave focus on the previous control after a pointer click.
      await entry.evaluate((button) => {
        button.addEventListener(
          'mousedown',
          (event) => event.preventDefault(),
          { once: true },
        );
      });
      await entry.click();
    } else {
      await entry.focus();
      await page.keyboard.press('Enter');
    }
    await expect(page.getByRole('dialog')).toContainText('Open this execution');
    await page.keyboard.press('Escape');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(entry).toBeFocused();
  }
});

for (const width of [320, 390, 900, 1280, 1440]) {
  test(`homepage attention cards follow common tasks at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await installLangBotApiMocks(page, { authenticated: true });
    await page.goto('/home/monitoring');
    const actions = page.getByRole('region', { name: 'Common tasks' });
    const failures = page.getByRole('region', { name: 'Run failures' });
    const pending = page.getByRole('region', { name: 'Pending items' });
    await expect(actions).toBeVisible();
    await expect(failures).toBeVisible();
    await expect(pending).toBeVisible();

    const links = actions.getByRole('link');
    await expect(links).toHaveCount(5);
    const bounds = await links.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element.querySelector('span')!);
        const lines = Array.from(range.getClientRects());
        return {
          top: Math.round(box.top),
          width: box.width,
          height: box.height,
          lines: lines.length,
          fits: lines.every(
            (line) =>
              line.left >= box.left - 1 &&
              line.right <= box.right + 1 &&
              line.top >= box.top - 1 &&
              line.bottom <= box.bottom + 1,
          ),
        };
      }),
    );
    const shortcuts = (await actions.boundingBox())!;
    const expectedColumns =
      shortcuts.width >= 896 ? 5 : shortcuts.width >= 512 ? 3 : 2;
    const rowSizes = new Map<number, number>();
    for (const button of bounds) {
      rowSizes.set(button.top, (rowSizes.get(button.top) ?? 0) + 1);
      expect(button.width).toBeLessThanOrEqual(
        shortcuts.width / expectedColumns + 1,
      );
      expect(button.height).toBeGreaterThanOrEqual(44);
      expect(button.fits).toBe(true);
    }
    expect([...rowSizes.values()]).toEqual(
      expectedColumns === 5 ? [5] : expectedColumns === 3 ? [3, 2] : [2, 2, 1],
    );
    if (width === 320)
      expect(bounds.some((button) => button.lines > 1)).toBe(true);
    const runs = (await failures.boundingBox())!;
    const checks = (await pending.boundingBox())!;
    expect(runs.y).toBeGreaterThanOrEqual(shortcuts.y + shortcuts.height);
    if (width >= 1280) {
      expect(checks.y).toBe(runs.y);
      expect(checks.x).toBeGreaterThanOrEqual(runs.x + runs.width);
    } else {
      expect(checks.y).toBeGreaterThanOrEqual(runs.y + runs.height);
      expect(checks.x).toBe(runs.x);
    }
    expect(checks.x + checks.width).toBeLessThanOrEqual(width);
  });
}

for (const width of [390, 1280]) {
  test(`opens the complete failed run list from another tab at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    const messages = Array.from({ length: 55 }, (_, i) => ({
      ...monitoring.messages[0],
      id: 'run-' + i,
      status: i < 51 ? 'success' : 'error',
      message_content: 'Input ' + i,
      pipeline_name: 'Processor ' + i,
    }));
    await installLangBotApiMocks(page, {
      authenticated: true,
      monitoringData: { messages },
    });
    const queries: URLSearchParams[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/executions')) queries.push(url.searchParams);
    });
    await page.goto('/home/monitoring?botId=bot&pipelineId=pipe');
    await page.locator('#monitoring-filter-time').click();
    await page.getByRole('option', { name: 'Last 7 days' }).click();
    await page.getByTestId('monitoring-filters').click();
    for (const [id, label] of [
      ['mode', 'Debug only'],
      ['status', 'Completed'],
    ]) {
      await page.locator('#monitoring-filter-' + id).click();
      await page.getByRole('option', { name: label, exact: true }).click();
      await expect(page.locator('#monitoring-filter-' + id)).toBeFocused();
    }
    await page.keyboard.press('Escape');
    const tab = page.getByRole('tab', { name: 'Executions', exact: true });
    const panel = page.getByRole('tabpanel', {
      name: 'Executions',
      exact: true,
    });
    await panel.getByRole('button', { name: 'Next page' }).click();
    await expect(panel).toContainText('Input 50');
    await page.getByRole('tab', { name: 'User Feedback' }).click();
    const card = page.getByRole('region', { name: 'Run failures' });
    await expect(card.getByRole('listitem')).toHaveCount(3);
    const more = card.getByRole('button', { name: 'View failed runs (4)' });
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab).toBeFocused();
    await expect
      .poll(() =>
        tab.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          );
        }),
      )
      .toBe(true);
    const fourth = panel.getByRole('button').filter({ hasText: 'Input 54' });
    await expect(fourth).toBeVisible();
    await expect(panel).not.toContainText('Input 50');
    const preview = queries
      .filter((q) => q.get('summary') === 'false' && q.get('mode') === 'debug')
      .at(-1)!;
    const full = queries
      .filter((q) => q.get('limit') === '50' && q.get('status') === 'failed')
      .at(-1)!;
    expect(full.has('offset')).toBe(false);
    for (const key of [
      'botId',
      'pipelineId',
      'mode',
      'handling',
      'startTime',
      'endTime',
      'status',
    ])
      expect(full.getAll(key)).toEqual(preview.getAll(key));
    await fourth.click();
    await expect(page.getByRole('dialog')).toContainText('Input 54');
  });
}

test('homepage distinguishes employees and debug runs sharing a failed processor on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await installLangBotApiMocks(page, { authenticated: true });
  const target = 'Warehouse receiving and inspection processor';
  const failed = {
    ...row,
    status: 'error',
    status_group: 'failed',
    has_error: true,
  };
  const inspectorName = 'Inspection assistant ' + 'Receiving'.repeat(12);
  const items = [
    {
      ...failed,
      id: 'live',
      bot_id: 'receiving-bot',
      target_name: target,
      bot_name: 'Line receiving',
      debug: false,
    },
    {
      ...failed,
      id: 'test',
      bot_id: 'inspection-bot',
      target_name: target,
      bot_name: inspectorName,
      debug: true,
    },
    {
      ...failed,
      id: 'legacy',
      bot_id: null,
      target_name: null,
      title: 'Archived run',
      bot_name: null,
      created_at_ms: null,
      debug: false,
    },
  ];
  await page.route('**/executions?*', (r) => {
    const params = new URL(r.request().url()).searchParams;
    return params.get('status') === 'failed' &&
      params.get('summary') === 'false'
      ? r.fulfill({
          json: { code: 0, data: { items, total: 3, has_more: false } },
        })
      : r.fallback();
  });
  await page.goto('/home/monitoring');
  const card = page.getByRole('region', { name: 'Run failures' });
  const live = card.getByRole('button', { name: /Line receiving/ });
  const debug = card.getByRole('button', { name: /Inspection assistant/ });
  await expect(live).toContainText(target);
  await expect(live).not.toContainText('Debug');
  await expect(debug).toContainText(target);
  await expect(debug.getByText('Debug', { exact: true })).toBeVisible();
  await expect(
    card.getByRole('button', { name: 'Archived run', exact: true }),
  ).toBeVisible();
  const titleBox = (await debug.getByText(target).boundingBox())!;
  const nameBox = (await debug.getByText(inspectorName).boundingBox())!;
  const arrowBox = (await debug.locator('svg').boundingBox())!;
  expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(arrowBox.x);
  const timeBox = (await debug.locator('time').boundingBox())!;
  expect(timeBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect(timeBox.x + timeBox.width).toBeLessThanOrEqual(390);
});
test('removes the older failure shortcut on refresh when the remaining runs fit on the card', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let total = 4;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queries: URLSearchParams[] = [];
  await page.route('**/executions?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('summary') !== 'false') return route.fallback();
    queries.push(query);
    if (total === 3) await pending;
    return route.fulfill({
      json: {
        code: 0,
        data: {
          items: Array.from({ length: Math.min(total, 3) }, (_, i) => ({
            ...row,
            id: 'f' + i,
            status: 'error',
            status_group: 'failed',
          })),
          total,
          has_more: total > 3,
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  const card = page.getByRole('region', { name: 'Run failures' });
  await expect(
    card.getByRole('button', { name: 'View failed runs (4)' }),
  ).toBeVisible();
  const before = queries.at(-1)!.get('endTime');
  total = 3;
  await page.getByRole('button', { name: 'Refresh Data' }).click();
  await expect(card).toHaveAttribute('aria-busy', 'true');
  await expect(card.getByRole('button', { name: /Loading/ })).toBeDisabled();
  await expect(
    card.getByRole('button', { name: /View failed runs/ }),
  ).toBeHidden();
  release();
  await expect(card).toHaveAttribute('aria-busy', 'false');
  await expect(
    card.getByRole('button', { name: /View failed runs/ }),
  ).toBeHidden();
  await expect(card.getByRole('listitem')).toHaveCount(3);
  expect(queries.at(-1)!.get('endTime')).not.toBe(before);
});

for (const width of [390, 1280]) {
  test(`reopens acknowledged upgrade checks from the homepage at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await installLangBotApiMocks(page, { authenticated: true });
    let acknowledged = false;
    let writes = 0;
    await page.route('**/api/v1/platform/bots/_/upgrade-checks**', (route) => {
      if (route.request().method() === 'POST') {
        expect(route.request().url()).toMatch(/confirm-all$/);
        acknowledged = true;
        writes++;
        return route.fulfill({
          json: { code: 0, data: { confirmed: ['qa'] } },
        });
      }
      return route.fulfill({
        json: {
          code: 0,
          data: {
            items: [
              {
                id: 'qa',
                code: 'command_admin_missing',
                confirmed: acknowledged,
                params: {},
                actions: ['restore_prefixes'],
              },
            ],
            reports: [],
          },
        },
      });
    });
    await page.goto('/home/monitoring');
    const region = page.getByRole('region', { name: 'Pending items' });
    const review = region.getByRole('button', { name: 'Review' });
    const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
    await review.focus();
    await page.keyboard.press('Enter');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(review).toBeFocused();
    await review.click();
    await sheet.getByRole('button', { name: 'Acknowledge all' }).click();
    const history = region.getByRole('button', {
      name: 'View acknowledged (1)',
    });
    await expect(history).toBeFocused();
    await expect(region).toContainText('Nothing left to review.');
    await page.keyboard.press('Enter');
    await expect(
      sheet.getByText('Admin-only commands without admins', { exact: true }),
    ).toBeVisible();
    await expect(
      sheet.getByText('1 acknowledged', { exact: true }),
    ).toBeVisible();
    await expect(
      sheet
        .getByTestId('upgrade-check-command_admin_missing')
        .getByRole('button'),
    ).toHaveCount(0);
    await expect(
      sheet.getByRole('button', { name: 'Acknowledge all' }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(history).toBeFocused();
    expect(writes).toBe(1);
  });
}

test.describe('touchscreen homepage checks', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 680 } });

  test('opens a failed run and the full list by touch after retrying', async ({
    page,
  }) => {
    const messages = Array.from({ length: 4 }, (_, i) => ({
      ...monitoring.messages[0],
      id: 'touch-' + i,
      message_content: 'Failure input ' + i,
      pipeline_name: 'Processor ' + i,
      status: 'error',
    }));
    await installLangBotApiMocks(page, {
      authenticated: true,
      monitoringData: { messages },
    });
    const endpoint = '**/executions?*';
    await page.route(endpoint, (route) =>
      new URL(route.request().url()).searchParams.get('limit') === '3'
        ? route.fulfill({ status: 503, json: { code: 503 } })
        : route.fallback(),
    );
    await page.goto('/home/monitoring');
    const card = page.getByRole('region', { name: 'Run failures' });
    const retry = card.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeVisible();
    expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.unroute(endpoint);
    await retry.tap();
    const more = card.getByRole('button', { name: 'View failed runs (4)' });
    await expect(more).toBeVisible();
    for (const button of await card.getByRole('button').all()) {
      const box = (await button.boundingBox())!;
      expect(Math.min(box.height, box.width)).toBeGreaterThanOrEqual(44);
    }
    const first = card.getByRole('listitem').first().getByRole('button');
    await first.tap();
    await expect(page.getByRole('dialog')).toContainText(/Failure input/);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close', exact: true })
      .last()
      .tap();
    await more.tap();
    const panel = page.getByRole('tabpanel', {
      name: 'Executions',
      exact: true,
    });
    for (const message of messages)
      await expect(panel).toContainText(message.message_content);
  });

  test('offers finger-sized controls for pending and acknowledged records', async ({
    page,
  }) => {
    await installLangBotApiMocks(page, {
      authenticated: true,
      bots: [{ uuid: 'bot-1', name: 'Purchasing', adapter: 'aiocqhttp' }],
    });
    await page.route('**/api/v1/platform/bots/_/upgrade-checks', (route) =>
      route.fulfill({
        json: {
          code: 0,
          data: {
            items: [false, true].map((confirmed) => ({
              id: confirmed ? 'done' : 'pending',
              code: confirmed
                ? 'command_admin_missing'
                : 'command_plugin_enabled',
              confirmed,
              params: { bot_uuid: 'bot-1', plugin: 'Inventory' },
              actions: confirmed ? [] : ['remove_plugin'],
            })),
            reports: [],
          },
        },
      }),
    );
    await page.goto('/home/monitoring');
    const review = page
      .getByRole('region', { name: 'Pending items' })
      .getByRole('button', { name: 'Review' });
    await expect(review).toBeVisible();
    expect((await review.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await review.tap();
    const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
    const expand = sheet.getByRole('button', { name: '1 acknowledged' });
    await expand.tap();
    await expect(sheet.getByRole('link')).toHaveCount(2);
    for (const target of [
      ...(await sheet.getByRole('button').all()),
      ...(await sheet.getByRole('link').all()),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(320);
    }
    await sheet.getByRole('button', { name: /Remove/i }).tap();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation.getByRole('button')).toHaveCount(2);
    for (const button of await confirmation.getByRole('button').all()) {
      await expect
        .poll(async () => {
          const box = await button.boundingBox();
          return box ? Math.min(box.width, box.height) : 0;
        })
        .toBeGreaterThanOrEqual(44);
    }
    await confirmation.getByRole('button', { name: 'Cancel' }).tap();
    const origin = sheet.locator('[data-check-id="done"]').getByRole('link');
    await origin.tap();
    await expect(page).toHaveURL(/id=bot-1&tab=sessions/);
    await page.goBack();
    await expect(origin).toBeFocused();
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(sheet).toBeHidden();
  });
});

for (const list of ['pending', 'confirmed', 'mixed', 'moved focus']) {
  test(`returns from linked settings to the homepage check list (${list})`, async ({
    page,
  }) => {
    const mixed = list === 'mixed' || list === 'moved focus';
    if (mixed) await page.setViewportSize({ width: 390, height: 844 });
    const confirmed = list !== 'pending';
    await installLangBotApiMocks(page, {
      authenticated: true,
      bots: [{ uuid: 'bot-1', name: 'Purchasing', adapter: 'aiocqhttp' }],
    });
    await page.route('**/api/v1/platform/bots/_/upgrade-checks', (route) =>
      route.fulfill({
        json: {
          code: 0,
          data: {
            items: [
              ...(mixed
                ? [
                    {
                      id: 'other',
                      code: 'command_admin_missing',
                      confirmed: false,
                      params: {},
                      actions: [],
                    },
                  ]
                : []),
              {
                id: 'first',
                code: 'command_admin_missing',
                confirmed,
                params: { bot_uuid: 'bot-1' },
                actions: [],
              },
              {
                id: 'qa',
                code: 'command_admin_missing',
                confirmed,
                params: { bot_uuid: 'bot-1' },
                actions: [],
              },
              ...(mixed
                ? [
                    {
                      id: 'plugin',
                      code: 'command_plugin_enabled',
                      confirmed: true,
                      params: { bot_uuid: 'bot-1', plugin: 'Inventory' },
                      actions: ['remove_plugin'],
                    },
                  ]
                : []),
            ],
            reports: [],
          },
        },
      }),
    );
    await page.goto('/home/monitoring');
    const pending = page.getByRole('region', { name: 'Pending items' });
    const trigger = pending.getByRole('button', {
      name: list === 'confirmed' ? 'View acknowledged (2)' : 'Review',
    });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
    if (mixed) {
      await sheet.getByRole('button', { name: '3 acknowledged' }).click();
      const record = sheet.getByTestId('upgrade-check-command_plugin_enabled');
      await expect(record.getByRole('link')).toBeVisible();
      await expect(record.getByRole('button')).toHaveCount(0);
    }
    const origin = sheet
      .locator('[data-check-id="qa"]')
      .getByRole('link', { name: 'Set admins in Sessions' });
    await origin.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/id=bot-1&tab=sessions/);
    await expect(page.getByRole('tab', { name: /Sessions/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(sheet).not.toBeVisible();
    let release!: () => void;
    if (mixed) {
      const waiting = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/api/v1/platform/bots/_/upgrade-checks',
        async (route) => {
          await waiting;
          await route.fallback();
        },
      );
    }
    await page.goBack();
    const close = sheet.getByRole('button', { name: 'Close', exact: true });
    if (mixed) {
      try {
        await expect(sheet.getByRole('heading')).toBeFocused();
        if (list === 'moved focus') await close.focus();
      } finally {
        release();
      }
    }
    await expect(page).toHaveURL(new URL('/home/monitoring', page.url()).href);
    await expect(origin).toBeVisible();
    await expect(list === 'moved focus' ? close : origin).toBeFocused();
    await expect(
      sheet.getByRole('button', { name: 'Acknowledge all' }),
    ).toHaveCount(list === 'confirmed' ? 0 : 1);
    await expect(
      sheet.getByRole('button', { name: /\d+ acknowledged/ }),
    ).toHaveCount(mixed ? 1 : 0);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });
}

for (const change of ['account', 'workspace']) {
  test(`does not restore another ${change}'s homepage check list`, async ({
    page,
  }) => {
    const original = makeWorkspaceEntry(
      'workspace-a',
      'First workspace',
      'local',
    );
    const replacement =
      change === 'workspace'
        ? makeWorkspaceEntry('workspace-b', 'Second workspace', 'local')
        : {
            ...original,
            membership: {
              ...original.membership,
              account_uuid: 'another-account',
            },
          };
    await installLangBotApiMocks(page, {
      authenticated: true,
      workspaces: [original],
    });
    await page.route('**/api/v1/platform/bots/_/upgrade-checks', (r) =>
      r.fulfill({
        json: {
          code: 0,
          data: {
            items: [
              {
                id: 'qa',
                code: 'command_admin_missing',
                confirmed: false,
                params: {},
                actions: [],
              },
            ],
            reports: [],
          },
        },
      }),
    );
    await page.goto('/home/monitoring');
    const trigger = page
      .getByRole('region', { name: 'Pending items' })
      .getByRole('button', { name: 'Review' });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
    await expect(sheet).toBeVisible();
    await page.route('**/api/v1/workspaces/bootstrap', (r) =>
      r.fulfill({ json: { code: 0, data: { workspaces: [replacement] } } }),
    );
    await page.route('**/api/v1/workspaces/current', (r) =>
      r.fulfill({ json: { code: 0, data: replacement } }),
    );
    await page.reload();
    await expect(trigger).toBeVisible();
    await expect(sheet).toHaveCount(0);
  });
}

for (const moveFocus of [false, true]) {
  test(`preserves the focus destination after a delayed empty refresh (moved: ${moveFocus})`, async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    let confirmed = false;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      '**/api/v1/platform/bots/_/upgrade-checks**',
      async (route) => {
        if (route.request().method() === 'POST') {
          confirmed = true;
          return route.fulfill({
            json: { code: 0, data: { confirmed: ['qa'] } },
          });
        }
        if (confirmed) await pending;
        return route.fulfill({
          json: {
            code: 0,
            data: {
              items: confirmed
                ? []
                : [
                    {
                      id: 'qa',
                      code: 'command_admin_missing',
                      params: {},
                      actions: [],
                      confirmed: false,
                    },
                  ],
            },
          },
        });
      },
    );
    await page.goto('/home/monitoring');
    const section = page.getByRole('region', { name: 'Pending items' });
    const button = section.getByRole('button', { name: 'Review' });
    await button.click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Acknowledge all' })
      .click();
    await expect(button).toBeFocused();
    const next = moveFocus
      ? page.getByTestId('monitoring-filters')
      : section.getByRole('heading');
    if (moveFocus) await next.focus();
    release();
    await expect(section.getByText('Nothing left to review.')).toBeVisible();
    await expect(next).toBeFocused();
  });
}

for (const destination of ['settings', 'reopened list']) {
  test(`late bulk acknowledgement preserves the current ${destination}`, async ({
    page,
  }) => {
    await installLangBotApiMocks(page, {
      authenticated: true,
      bots: [{ uuid: 'bot-1', name: 'Purchasing', adapter: 'aiocqhttp' }],
    });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let confirmed = false;
    await page.route(
      '**/api/v1/platform/bots/_/upgrade-checks**',
      async (route) => {
        if (route.request().method() === 'POST') {
          await pending;
          confirmed = true;
          return route.fulfill({
            json: { code: 0, data: { confirmed: ['qa'] } },
          });
        }
        return route.fulfill({
          json: {
            code: 0,
            data: {
              reports: [],
              items: [
                {
                  id: 'qa',
                  code: 'command_admin_missing',
                  confirmed,
                  params: { bot_uuid: 'bot-1' },
                  actions: [],
                },
              ],
            },
          },
        });
      },
    );
    await page.goto('/home/monitoring');
    const review = page
      .getByRole('region', { name: 'Pending items' })
      .getByRole('button', { name: 'Review' });
    const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
    await review.click();
    await sheet.getByRole('button', { name: 'Acknowledge all' }).click();
    try {
      if (destination === 'settings') {
        await sheet
          .getByRole('link', { name: 'Set admins in Sessions' })
          .click();
        await expect(
          page.getByRole('tab', { name: /Sessions/i }),
        ).toHaveAttribute('aria-selected', 'true');
      } else {
        await page.keyboard.press('Escape');
        await expect(review).toBeFocused();
        await review.click();
        await expect(sheet).toBeVisible();
      }
    } finally {
      release();
    }
    await expect(
      page.getByText('All changes acknowledged', { exact: true }),
    ).toBeVisible();
    if (destination === 'settings') {
      await expect(page).toHaveURL(/id=bot-1&tab=sessions/);
      await expect(
        page.getByRole('tab', { name: /Sessions/i }),
      ).toHaveAttribute('aria-selected', 'true');
    } else {
      const history = sheet.getByRole('button', { name: '1 acknowledged' });
      await history.click();
      await expect(
        sheet.getByText('Admin-only commands without admins', { exact: true }),
      ).toBeHidden();
      await expect(sheet).toBeVisible();
    }
  });
}

test('keeps bulk acknowledgement focused and retryable after a failed request', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let attempts = 0;
  let acknowledged = false;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/platform/bots/_/upgrade-checks**',
    async (route) => {
      if (route.request().method() === 'POST') {
        attempts++;
        if (attempts === 1) {
          await pending;
          return route.fulfill({
            status: 503,
            json: { code: 1, msg: 'Try again' },
          });
        }
        acknowledged = true;
        return route.fulfill({
          json: { code: 0, data: { confirmed: ['qa'] } },
        });
      }
      return route.fulfill({
        json: {
          code: 0,
          data: {
            items: [
              {
                id: 'qa',
                code: 'command_admin_missing',
                confirmed: acknowledged,
                params: {},
                actions: [],
              },
            ],
            reports: [],
          },
        },
      });
    },
  );
  await page.goto('/home/monitoring');
  const region = page.getByRole('region', { name: 'Pending items' });
  await region.getByRole('button', { name: 'Review' }).click();
  const submit = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Acknowledge all' });
  await submit.focus();
  await page.keyboard.press('Enter');
  try {
    await expect(submit).toBeDisabled();
    await expect(submit).toBeFocused();
    await page.keyboard.press('Enter');
  } finally {
    release();
  }
  await expect(submit).toBeEnabled();
  await expect(submit).toBeFocused();
  expect(attempts).toBe(1);
  await page.keyboard.press('Enter');
  await expect(
    region.getByRole('button', { name: 'View acknowledged (1)' }),
  ).toBeFocused();
  expect(attempts).toBe(2);
});

test('acknowledges adjacent checks with the keyboard without resubmitting during refresh', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const codes = [
    'command_admin_missing',
    'chat_settings_moved',
    'command_prefix_changed',
  ];
  const acknowledged = new Set<string>();
  const posted: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/platform/bots/_/upgrade-checks**',
    async (route) => {
      if (route.request().method() === 'POST') {
        const id = route.request().postDataJSON().id;
        posted.push(id);
        acknowledged.add(id);
        return route.fulfill({ json: { code: 0, data: { confirmed: [id] } } });
      }
      if (acknowledged.size === 1) await pending;
      return route.fulfill({
        json: {
          code: 0,
          data: {
            items: codes.map((code) => ({
              id: code,
              code,
              params: {},
              actions: [],
              confirmed: acknowledged.has(code),
            })),
          },
        },
      });
    },
  );
  await page.goto('/home/monitoring');
  const section = page.getByRole('region', { name: 'Pending items' });
  await section.getByRole('button', { name: 'Review' }).click();
  const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
  const middle = sheet
    .getByTestId('upgrade-check-chat_settings_moved')
    .getByRole('button');
  await middle.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => posted.length).toBe(1);
  await expect(middle).toBeFocused();
  await expect(middle).toBeDisabled();
  await page.keyboard.press('Enter');
  release();
  const last = sheet.getByTestId('upgrade-check-command_prefix_changed');
  await expect(last).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(last.getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');
  const first = sheet.getByTestId('upgrade-check-command_admin_missing');
  await expect(first).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(sheet.getByText('Nothing left to review.')).toBeVisible();
  await expect(
    sheet.getByRole('heading', { name: 'Upgrade check' }),
  ).toBeFocused();
  expect(posted).toEqual([codes[1], codes[2], codes[0]]);
  await page.keyboard.press('Escape');
  await expect(
    section.getByRole('button', { name: 'View acknowledged (3)' }),
  ).toBeFocused();
});

test('keeps the next surviving check focused when a refresh precedes the confirmation response', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  const codes = [
    'command_admin_missing',
    'chat_settings_moved',
    'command_prefix_changed',
    'command_plugin_enabled',
  ];
  let accepted = false;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/platform/bots/_/upgrade-checks**',
    async (route) => {
      if (route.request().method() === 'POST') {
        expect(route.request().postDataJSON().id).toBe(codes[1]);
        accepted = true;
        await pending;
        return route.fulfill({
          json: { code: 0, data: { confirmed: [codes[1]] } },
        });
      }
      return route.fulfill({
        json: {
          code: 0,
          data: {
            items: codes.map((code, i) => ({
              code,
              id: code,
              confirmed: accepted && i < 2,
              actions: [],
              params: {},
            })),
          },
        },
      });
    },
  );
  await page.goto('/home/monitoring');
  await page
    .getByRole('region', { name: 'Pending items' })
    .getByRole('button', { name: 'Review' })
    .click();
  const sheet = page.getByRole('dialog');
  const middle = sheet
    .getByTestId('upgrade-check-chat_settings_moved')
    .getByRole('button');
  await middle.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => accepted).toBe(true);
  await page.evaluate(() =>
    window.dispatchEvent(new Event('langbot:upgrade-checks-changed')),
  );
  const next = sheet.getByTestId('upgrade-check-command_prefix_changed');
  await expect(next).toBeFocused();
  release();
  await expect(next.getByRole('button')).toBeEnabled();
  await expect(next).toBeFocused();
});

test('keeps a failed acknowledgement retryable and respects a later focus move', async ({
  page,
}) => {
  await installLangBotApiMocks(page, { authenticated: true });
  let fail = true,
    confirmed = false,
    posts = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/platform/bots/_/upgrade-checks**',
    async (route) => {
      if (route.request().method() === 'POST') {
        posts++;
        if (fail)
          return route.fulfill({
            status: 503,
            json: { code: 503, msg: 'Unavailable' },
          });
        await pending;
        confirmed = true;
        return route.fulfill({
          json: { code: 0, data: { confirmed: ['one'] } },
        });
      }
      return route.fulfill({
        json: {
          code: 0,
          data: {
            items: [
              {
                id: 'one',
                code: 'command_admin_missing',
                params: {},
                actions: [],
                confirmed,
              },
            ],
          },
        },
      });
    },
  );
  await page.goto('/home/monitoring');
  await page
    .getByRole('region', { name: 'Pending items' })
    .getByRole('button', { name: 'Review' })
    .click();
  const sheet = page.getByRole('dialog');
  const acknowledge = sheet.getByRole('button', { name: 'Got it' });
  await acknowledge.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Unavailable/).first()).toBeVisible();
  await expect(acknowledge).toBeFocused();
  await expect(acknowledge).toBeEnabled();
  fail = false;
  await page.keyboard.press('Enter');
  await expect.poll(() => posts).toBe(2);
  const close = sheet.getByRole('button', { name: 'Close', exact: true });
  await close.focus();
  release();
  await expect(sheet.getByText('Nothing left to review.')).toBeVisible();
  await expect(close).toBeFocused();
});

test('viewers can inspect acknowledged checks and return to the heading if the record disappears', async ({
  page,
}) => {
  const workspace = makeWorkspaceEntry('qa-viewer', 'QA workspace', 'local');
  workspace.permissions = ['resource.view', 'workspace.view'];
  workspace.membership.role = 'viewer';
  await installLangBotApiMocks(page, {
    authenticated: true,
    workspaces: [workspace],
  });
  let present = true;
  let writes = 0;
  await page.route('**/api/v1/platform/bots/_/upgrade-checks**', (route) => {
    if (route.request().method() !== 'GET') writes++;
    return route.fulfill({
      json: {
        code: 0,
        data: {
          reports: [],
          items: present
            ? [
                {
                  id: 'done',
                  code: 'command_prefix_changed',
                  actions: ['restore_prefixes'],
                  confirmed: true,
                  params: { original_prefixes: ['!'] },
                },
              ]
            : [],
        },
      },
    });
  });
  await page.goto('/home/monitoring');
  const region = page.getByRole('region', { name: 'Pending items' });
  const history = region.getByRole('button', { name: 'View acknowledged (1)' });
  await history.click();
  const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
  await expect(
    sheet.getByText('Command prefix changed', { exact: true }),
  ).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: /Also accept|Acknowledge all/ }),
  ).toHaveCount(0);
  present = false;
  await page.evaluate(() =>
    window.dispatchEvent(new Event('langbot:upgrade-checks-changed')),
  );
  await expect(
    sheet.getByText('Command prefix changed', { exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(
    region.getByRole('heading', { name: 'Pending items' }),
  ).toBeFocused();
  await expect(history).toHaveCount(0);
  expect(writes).toBe(0);
});

for (const outcome of ['failure', 'empty', 'moved'] as const) {
  test(`failure card keyboard retry retains the right focus destination (${outcome})`, async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    let retrying = false,
      release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route('**/executions?*', async (route) => {
      if (
        new URL(route.request().url()).searchParams.get('summary') !== 'false'
      )
        return route.fallback();
      if (retrying) await held;
      if (!retrying || outcome === 'failure')
        return route.fulfill({ status: 503, json: { code: 503 } });
      return route.fulfill({
        json: { code: 0, data: { items: [], total: 0, has_more: false } },
      });
    });
    await page.goto('/home/monitoring');
    const card = page.getByRole('region', { name: 'Run failures' }),
      retry = card.getByRole('button', { name: 'Retry' });
    const other = page.getByTestId('monitoring-filters');
    await retry.focus();
    retrying = true;
    await retry.press('Enter');
    try {
      await expect(card.getByRole('heading')).toBeFocused();
      if (outcome === 'moved') await other.focus();
    } finally {
      release();
    }
    await expect(card).toHaveAttribute('aria-busy', 'false');
    await expect(
      outcome === 'failure'
        ? retry
        : outcome === 'moved'
          ? other
          : card.locator('p'),
    ).toBeFocused();
  });
}

test('long plugin and bot names wrap in mobile upgrade checks and confirmation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const botName = 'PurchasingMESIntegration'.repeat(5);
  const pluginName = 'ProductionPlanningConnector'.repeat(5);
  await installLangBotApiMocks(page, {
    authenticated: true,
    bots: [{ uuid: 'bot-long', name: botName, adapter: 'aiocqhttp' }],
  });
  let releaseNames!: () => void;
  const namesReady = new Promise<void>((resolve) => {
    releaseNames = resolve;
  });
  await page.route('**/api/v1/platform/bots', async (route) => {
    await namesReady;
    await route.fallback();
  });
  await page.route('**/api/v1/platform/bots/_/upgrade-checks', (route) =>
    route.fulfill({
      json: {
        code: 0,
        data: {
          items: [
            {
              id: 'qa',
              code: 'command_plugin_enabled',
              confirmed: false,
              params: {
                bot_uuid: 'bot-long',
                plugin: pluginName,
                scopes: [null],
              },
              actions: ['remove_plugin'],
            },
          ],
          reports: [],
        },
      },
    }),
  );
  await page.goto('/home/monitoring');
  await page
    .getByRole('region', { name: 'Pending items' })
    .getByRole('button', { name: 'Review' })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
  const row = sheet.getByTestId('upgrade-check-command_plugin_enabled');
  const description = row.locator('p').filter({ hasText: pluginName });
  try {
    await expect(description).toContainText('bot-long');
    await row.getByRole('button', { name: 'Remove from bot' }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toContainText('bot-long');
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    releaseNames();
  }
  await expect(description).toContainText(botName);
  await expect
    .poll(() => description.evaluate((el) => el.getBoundingClientRect().right))
    .toBeLessThanOrEqual(390);
  expect(
    await description.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  const keep = row.getByRole('button', { name: 'Keep', exact: true });
  await expect(keep).toBeInViewport({ ratio: 1 });
  await row.getByRole('button', { name: 'Remove from bot' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Remove from bot' });
  await expect(dialog).toContainText(botName);
  const dialogDescription = dialog.locator('p').filter({ hasText: pluginName });
  expect(
    await dialogDescription.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  expect(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await expect(dialog.getByRole('button', { name: 'Confirm' })).toBeInViewport({
    ratio: 1,
  });
  await page.setViewportSize({ width: 320, height: 320 });
  await expect
    .poll(() => dialog.evaluate((el) => el.getBoundingClientRect().height))
    .toBeLessThanOrEqual(289);
  const confirmButton = dialog.getByRole('button', { name: 'Confirm' });
  await confirmButton.scrollIntoViewIfNeeded();
  await expect(confirmButton).toBeInViewport({ ratio: 1 });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(
    row.getByRole('button', { name: 'Remove from bot' }),
  ).toBeFocused();
});

test('keeps a readable upgrade check list during a temporary refresh failure', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('langbot-dashboard-refresh-interval', '5'),
  );
  await installLangBotApiMocks(page, { authenticated: true });
  let status = 200;
  let updated = false;
  await page.route('**/api/v1/platform/bots/_/upgrade-checks', (route) =>
    route.fulfill({
      status,
      json:
        status === 200
          ? {
              code: 0,
              data: {
                items: [
                  {
                    id: 'qa',
                    code: 'command_plugin_enabled',
                    confirmed: updated,
                    actions: ['remove_plugin'],
                    params: {
                      bot_uuid: 'bot-1',
                      plugin: 'Calendar',
                      scopes: [null],
                    },
                  },
                ],
                reports: [],
              },
            }
          : { code: status === 403 ? -1 : status, msg: 'Unavailable' },
    }),
  );
  await page.goto('/home/monitoring');
  const region = page.getByRole('region', { name: 'Pending items' });
  await region.getByRole('button', { name: 'Review' }).click();
  const sheet = page.getByRole('dialog', { name: 'Upgrade check' });
  const row = sheet.getByTestId('upgrade-check-command_plugin_enabled');
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Remove from bot' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove from bot' });
  await expect(confirm).toBeVisible();
  status = 503;
  await expect(sheet.getByRole('alert')).toContainText(
    'Showing the last loaded checks',
    { timeout: 15000 },
  );
  await expect(confirm).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Retry' })).toBeFocused();
  await expect(row).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'Acknowledge all' }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(region.getByRole('alert')).toBeVisible();
  await region.getByRole('button', { name: 'Review' }).click();
  await expect(row).toBeVisible();
  status = 200;
  await sheet.getByRole('button', { name: 'Retry' }).focus();
  await page.keyboard.press('Enter');
  await expect(row).toBeFocused();
  updated = true;
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  await expect(sheet.getByText('Nothing left to review.')).toBeVisible({
    timeout: 15000,
  });
  status = 403;
  await expect(sheet.getByRole('alert')).toContainText(
    'Could not load upgrade checks',
    { timeout: 15000 },
  );
  await expect(row).toHaveCount(0);
  let finishRetry!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finishRetry = resolve;
  });
  await page.route(
    '**/api/v1/platform/bots/_/upgrade-checks',
    async (route) => {
      await waiting;
      await route.fallback();
    },
  );
  status = 200;
  const retry = sheet.getByRole('button', { name: 'Retry' });
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  const close = sheet.getByRole('button', { name: 'Close' });
  await close.focus();
  finishRetry();
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  await expect(close).toBeFocused();
});

for (const destination of ['retry', 'other', 'body']) {
  test(`retrying empty homepage checks respects keyboard focus (${destination})`, async ({
    page,
  }) => {
    await installLangBotApiMocks(page, { authenticated: true });
    let available = false;
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const endpoint = '**/api/v1/platform/bots/_/upgrade-checks';
    await page.route(endpoint, async (route) => {
      if (!available)
        return route.fulfill({ status: 503, json: { code: 503 } });
      await waiting;
      return route.fulfill({
        json: { code: 0, data: { items: [], reports: [] } },
      });
    });
    await page.goto('/home/monitoring');
    const region = page.getByRole('region', { name: 'Pending items' });
    const retry = region.getByRole('button', { name: 'Retry' });
    await retry.focus();
    available = true;
    await page.keyboard.press('Enter');
    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    const other = page.getByRole('button', { name: 'Refresh Data' });
    if (destination === 'other') await other.focus();
    if (destination === 'body') await retry.blur();
    finish();
    await expect(region.getByText('Nothing left to review.')).toBeVisible();
    await expect(
      destination === 'body'
        ? page.locator('body')
        : destination === 'other'
          ? other
          : region.getByRole('heading', { name: 'Pending items' }),
    ).toBeFocused();
  });
}

test('homepage loads failures and pending checks independently, retries and opens their records', async ({
  page,
}) => {
  await installLangBotApiMocks(page, {
    authenticated: true,
    monitoringData: monitoring,
  });
  let checksAvailable = false;
  let confirmed = false;
  const checkEndpoint = '**/api/v1/platform/bots/_/upgrade-checks';
  await page.route(checkEndpoint, (route) =>
    checksAvailable
      ? route.fulfill({
          json: {
            code: 0,
            data: {
              items: [
                {
                  id: 'qa-check',
                  code: 'command_admin_missing',
                  confirmed,
                  actions: [],
                  params: {},
                },
              ],
            },
          },
        })
      : route.fulfill({ status: 503, json: { code: 503, msg: 'Unavailable' } }),
  );
  await page.route(checkEndpoint + '/confirm', (route) => {
    expect(route.request().postDataJSON().id).toBe('qa-check');
    confirmed = true;
    checksAvailable = false;
    return route.fulfill({
      json: { code: 0, data: { confirmed: ['qa-check'] } },
    });
  });
  let runsAvailable = false;
  await page.route('**/api/v1/monitoring/executions?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('limit') !== '3') return route.fallback();
    expect(params.get('status')).toBe('failed');
    expect(params.get('summary')).toBe('false');
    return runsAvailable
      ? route.fulfill({
          json: {
            code: 0,
            data: {
              ...buildExecutionList(monitoring),
              items: [{ ...row, status_group: 'failed', status: 'error' }],
            },
          },
        })
      : route.fulfill({ status: 503, json: { code: 503, msg: 'Unavailable' } });
  });
  await page.goto('/home/monitoring');
  const failures = page.getByRole('region', { name: 'Run failures' });
  const pending = page.getByRole('region', { name: 'Pending items' });
  await expect(failures.getByRole('alert')).toBeVisible();
  await expect(pending.getByRole('alert')).toBeVisible();
  runsAvailable = true;
  await failures.getByRole('button', { name: 'Retry' }).click();
  const failedRun = failures.getByRole('button', { name: /Processor A/ });
  await expect(failedRun).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(failedRun).toBeFocused();
  checksAvailable = true;
  await pending.getByRole('button', { name: 'Retry' }).focus();
  await page.keyboard.press('Enter');
  await expect(pending.getByRole('button', { name: 'Review' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page
    .getByTestId('upgrade-check-command_admin_missing')
    .getByRole('button')
    .last()
    .click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(
    page.getByTestId('upgrade-check-command_admin_missing'),
  ).toHaveCount(0);
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Retry' }),
  ).toBeFocused();
  checksAvailable = true;
  await page.getByRole('dialog').getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('dialog')).toContainText(
    'Nothing left to review.',
  );
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Upgrade check' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pending).toContainText('Nothing left to review.');
});
