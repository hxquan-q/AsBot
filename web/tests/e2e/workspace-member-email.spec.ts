import { expect, test } from '@playwright/test';

import {
  installLangBotApiMocks,
  makeWorkspaceEntry,
  type WorkspaceEntryMock,
} from './fixtures/langbot-api';

const members = [
  {
    uuid: 'membership-owner',
    workspace_uuid: 'workspace-email-test',
    account_uuid: 'account-playwright',
    display_name: 'RockChinQ',
    email: 'rock@example.com',
    role: 'owner',
    status: 'active',
    joined_at: '2026-08-01T00:00:00Z',
    created_at: '2026-08-01T00:00:00Z',
  },
  {
    uuid: 'membership-admin',
    workspace_uuid: 'workspace-email-test',
    account_uuid: 'account-admin',
    display_name: 'Junyan Qin',
    email: 'a.very.long.workspace.member.email.address@example-company.test',
    role: 'admin',
    status: 'active',
    joined_at: '2026-08-02T00:00:00Z',
    created_at: '2026-08-02T00:00:00Z',
  },
];

test.use({ viewport: { width: 390, height: 844 } });

test('the admin member list shows each email beside the role on a phone', async ({
  page,
}, testInfo) => {
  const workspace = makeWorkspaceEntry(
    'workspace-email-test',
    'Email Test Workspace',
    'cloud_projection',
  );
  workspace.membership.display_name = 'RockChinQ';
  workspace.membership.email = 'rock@example.com';
  await installLangBotApiMocks(page, {
    authenticated: true,
    singleAdmin: false,
    workspaces: [workspace],
    workspaceMembers: members as WorkspaceEntryMock['membership'][],
  });

  await page.goto('/home/employees?tab=members');
  await expect(page.getByText('RockChinQ')).toBeVisible();
  await expect(page.getByText('rock@example.com')).toBeVisible();
  const ownerRow = page.getByRole('row').filter({ hasText: 'RockChinQ' });
  await expect(ownerRow.getByText('Owner', { exact: true })).toBeVisible();

  const longEmail = page.getByText(
    'a.very.long.workspace.member.email.address@example-company.test',
  );
  await expect(longEmail).toBeVisible();
  const role = page
    .getByRole('row')
    .filter({ has: longEmail })
    .getByText('Admin', { exact: true });
  await expect(role).toBeInViewport();
  const [emailBox, roleBox] = await Promise.all([
    longEmail.boundingBox(),
    role.boundingBox(),
  ]);
  expect(emailBox).not.toBeNull();
  expect(roleBox).not.toBeNull();
  expect(emailBox!.x + emailBox!.width).toBeLessThanOrEqual(roleBox!.x);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({
    path: testInfo.outputPath('workspace-member-emails-mobile.png'),
    fullPage: true,
  });

  // Settings > Members keeps the invitations and leads here for the rest,
  // from the settings page and from the settings dialog, which then closes.
  for (const start of [
    '/home/settings/members',
    '/home/monitoring?action=showWorkspaceMembers',
  ]) {
    await page.goto(start);
    await expect(page.getByRole('combobox', { name: /^Role of / })).toHaveCount(
      0,
    );
    await page
      .locator('[data-slot="item"]')
      .filter({ hasText: 'Change the Workspace role of a member' })
      .getByRole('link', { name: 'Members and people' })
      .click();
    await expect(page).toHaveURL(/\/home\/employees\?tab=members$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByRole('row').filter({ has: longEmail }),
    ).toBeVisible();
    // One step back returns to where the link was followed.
    await page.goBack();
    await expect(page).toHaveURL(
      new RegExp(start.replace(/[?]/g, '\\?') + '$'),
    );
  }
});
