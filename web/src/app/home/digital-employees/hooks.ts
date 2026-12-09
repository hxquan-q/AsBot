import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { systemInfo, useCurrentWorkspace } from '@/app/infra/http';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { WorkbenchRole } from '@/app/infra/http/BackendClient';
import type { Bot } from '@/app/infra/entities/api';
import type { ScheduledTask } from '@/app/infra/entities/schedule';
import { isRestricted, sharingBots } from './model';

/** Load the workspace schedules on demand, or whenever a consuming view opens. */
export function useEmployeeSchedules(active = false) {
  const [tasks, setTasks] = useState<ScheduledTask[] | null>(null);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setTasks(null);
    setFailed(false);
    try {
      const response = await httpClient.getSchedules(
        {},
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) setTasks(response.schedules ?? []);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (active) void reload();
    return () => {
      pending.current?.abort();
    };
  }, [active, reload]);
  return { tasks, failed, reload };
}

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

/** "Shares its settings with N digital employees", or nothing. */
export function useSharedLabel() {
  const { t } = useTranslation();
  return (bots: Bot[], bot: Bot): string | null => {
    const others = sharingBots(bots, bot);
    return others.length
      ? t('asbot.digitalEmployees.sharedWithEmployees', {
          count: others.length,
        })
      : null;
  };
}
