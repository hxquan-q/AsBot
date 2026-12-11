import { expect, test } from '@playwright/test';

test('renewal with a different employee clears private state before replaying a binding', async ({
  page,
}) => {
  let employee = 'alice';
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url');
  const writes: string[] = [];
  await page.route('**/switch-host', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>addEventListener('message',e=>{if(e.data.type==='bizsystem.token_request')
    e.source.postMessage({type:'bizsystem.token',token:(window.user||'alice')+'.${payload}.fixture'},e.origin)})</script>
    <iframe src="/embed/chat/switch-test"></iframe>`,
    }),
  );
  await page.route('**/bots/switch-test/**', async (route) => {
    const req = route.request();
    const headers = req.headers();
    const id = headers.authorization.split(' ')[1].split('.')[0];
    const expected = headers['x-asbot-employee-id'];
    const path = new URL(req.url()).pathname.split('/').at(-1);
    if (path === 'personal-knowledge') {
      writes.push(id);
      if (writes.length === 1) {
        employee = 'bob';
        await page.evaluate(() => {
          Object.assign(window, { user: 'bob' });
        });
        return route.fulfill({ status: 401, json: { code: 'unauthorized' } });
      }
    }
    if (expected && expected !== id)
      return route.fulfill({ status: 409, json: { code: 'identity_changed' } });
    if (path === 'session')
      return route.fulfill({
        json: {
          data: {
            bot: { name: 'fixture' },
            user: { id, name: id },
            personal_knowledge: true,
          },
        },
      });
    if (path === 'messages')
      return route.fulfill({
        json: {
          data: {
            messages: [{ id: 'old', role: 'user', text: id + ' history' }],
          },
        },
      });
    return route.fulfill({ json: { data: { libraries: [] } } });
  });
  await page.goto('/switch-host');
  const chat = page.frameLocator('iframe');
  await expect(chat.getByText('alice history')).toBeVisible();
  await chat.locator('textarea').fill('alice draft');
  await chat.locator('summary').click();
  await chat.locator('details input').fill('synthetic grant');
  await chat.locator('details button').first().click();
  await expect(chat.getByText('bob history')).toBeVisible();
  await expect(chat.getByText('alice history')).toHaveCount(0);
  await expect(chat.locator('textarea')).toHaveValue('');
  expect(employee).toBe('bob');
  expect(writes).toEqual(['alice']);
});

test('private chat binds a grant and sends only a selected library and model consent', async ({
  page,
}) => {
  const grant = 'asbot1.' + 'a'.repeat(64) + '.' + 'b'.repeat(64);
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url');
  await page.route('**/fixture-host', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>addEventListener('message', e => {
      if (e.data.type === 'bizsystem.token_request') e.source.postMessage({type:'bizsystem.token',token:'x.${payload}.x'},e.origin)
    })</script><iframe src="/embed/chat/fixture-bot"></iframe>`,
    }),
  );
  await page.route('**/bots/fixture-bot/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.split('/').at(-1);
    const envelope = (data: unknown) =>
      route.fulfill({ json: { code: 0, data } });
    if (path === 'session')
      return envelope({
        bot: { name: 'Fixture bot' },
        user: { id: 'alice', name: 'Alice' },
        personal_knowledge: true,
        knowledge_answer: true,
      });
    if (path === 'messages' && req.method() === 'GET')
      return envelope({ messages: [] });
    if (path === 'personal-knowledge') {
      expect(req.postDataJSON()).toEqual({ token: grant });
      return envelope({ libraries: [{ id: 'A', name: 'Fixture library' }] });
    }
    expect(req.postDataJSON()).toEqual({
      text: 'Fixture question',
      library_id: 'A',
      model_answer: true,
    });
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'event: accepted\ndata: {"message_id":"q"}\n\nevent: reply\ndata: {"reply_id":"a","text":"Fixture answer [1] · A/doc/chunk","final":true}\n\nevent: done\ndata: {}\n\n',
    });
  });
  await page.goto('/fixture-host');
  const chat = page.frameLocator('iframe');
  await chat.locator('summary').click();
  await chat.locator('input[type=password]').fill(grant);
  await chat.locator('details button').first().click();
  await expect(chat.locator('input[type=password]')).toHaveValue('');
  await chat.getByRole('combobox').selectOption('A');
  await chat.getByRole('checkbox').check();
  await chat.locator('textarea').fill('Fixture question');
  await chat.locator('textarea').press('Enter');
  await expect(
    chat.getByText('Fixture answer [1] · A/doc/chunk'),
  ).toBeVisible();
});
