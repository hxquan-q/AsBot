import { useTranslation } from 'react-i18next';
import { systemInfo, useCurrentWorkspace } from '@/app/infra/http';
import type { WorkbenchRole } from '@/app/infra/http/BackendClient';
import type { Bot } from '@/app/infra/entities/api';
import { isDigitalEmployee, isRestricted, sharingBots } from './model';

/** Whether the member may read employee roles (the Employees page's rule). */
export function useCanSeeRoles() {
  const workspace = useCurrentWorkspace();
  return (
    (workspace?.permissions.includes('member.invite') ?? false) &&
    systemInfo.deployment_mode !== 'cloud'
  );
}

/**
 * Who may use the digital employee, in words: everyone, or the roles that
 * grant it. `null` when the member cannot see the bot's settings.
 */
export function useAccessLabel() {
  const { t } = useTranslation();
  return (bot: Bot, roles: WorkbenchRole[] | null): string | null => {
    if (!bot.adapter_config) return null;
    if (!isRestricted(bot)) return t('asbot.digitalEmployees.accessAll');
    if (!roles) return t('asbot.digitalEmployees.accessByRole');
    const names = roles
      .filter((role) => role.bots.some((granted) => granted.uuid === bot.uuid))
      .map((role) => role.name);
    return names.length
      ? t('asbot.digitalEmployees.accessRoles', {
          roles: names.join(t('asbot.digitalEmployees.nameSeparator')),
        })
      : t('asbot.digitalEmployees.accessNoRole');
  };
}

/** "Shares its settings with N …", or nothing when the processor is its own. */
export function useSharedLabel() {
  const { t } = useTranslation();
  return (bots: Bot[], bot: Bot): string | null => {
    const others = sharingBots(bots, bot);
    if (!others.length) return null;
    return others.every(isDigitalEmployee)
      ? t('asbot.digitalEmployees.sharedWithEmployees', {
          count: others.length,
        })
      : t('asbot.digitalEmployees.sharedWithBots', { count: others.length });
  };
}
