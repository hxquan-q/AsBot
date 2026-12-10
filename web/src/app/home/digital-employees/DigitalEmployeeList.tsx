import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SquareUserRound, Users } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import { useCurrentWorkspace } from '@/app/infra/http';
import type { WorkbenchRole } from '@/app/infra/http/BackendClient';
import type { Bot } from '@/app/infra/entities/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import EntityListPage, {
  type EntityListFilter,
  type EntityListItem,
} from '@/app/home/components/entity-list/EntityListPage';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import { useCreateOptions } from '@/app/home/components/quick-actions/useCreateOptions';
import CreateDigitalEmployeeDialog from './CreateDigitalEmployeeDialog';
import EmployeeAvatar from './EmployeeAvatar';
import {
  adapterConfigOf,
  categoryOf,
  channelBots,
  detailRoute,
  eventTriggers,
  isDigitalEmployee,
  isEmployeeSchedule,
  isRestricted,
  linkedWorkflowIds,
  primaryProcessor,
  triggerBots,
} from './model';
import {
  useAccessLabel,
  useCanSeeRoles,
  useEmployeeSchedules,
  useSharedLabel,
} from './hooks';

const SHOWN_CHANNELS = 4;

interface EmployeeItem extends EntityListItem {
  bot: Bot;
  category: string;
  access: string | null;
  shared: string | null;
  channels: Bot[];
  triggers: number | null;
}

function SummaryError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <div
      role="alert"
      aria-busy={busy}
      className="mb-2 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
    >
      <span>{message}</span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onRetry();
          } finally {
            setBusy(false);
          }
        }}
      >
        {t(busy ? 'common.loading' : 'common.retry')}
      </Button>
    </div>
  );
}

/** Every digital employee of the workspace, on the shared list page. */
export default function DigitalEmployeeList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const workspace = useCurrentWorkspace();
  const canManage = workspace?.permissions.includes('resource.manage') ?? false;
  const canSeeRoles = useCanSeeRoles();
  const { refreshBots } = useSidebarData();
  const { options } = useCreateOptions();
  const accessLabel = useAccessLabel();
  const sharedLabel = useSharedLabel();

  const [bots, setBots] = useState<Bot[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [roles, setRoles] = useState<WorkbenchRole[] | null>(null);
  const [rolesFailed, setRolesFailed] = useState(false);
  const pendingRoles = useRef<AbortController | null>(null);
  const reloadRoles = useCallback(async () => {
    pendingRoles.current?.abort();
    const controller = new AbortController();
    pendingRoles.current = controller;
    setRoles(null);
    try {
      const response = await httpClient.listWorkbenchRoles({
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setRoles(response.roles);
      setRolesFailed(false);
    } catch {
      if (!controller.signal.aborted) setRolesFailed(true);
    }
  }, []);
  const needsRoles = Boolean(
    canSeeRoles &&
    bots?.some((bot) => isDigitalEmployee(bot) && isRestricted(bot)),
  );
  useEffect(() => {
    if (!needsRoles) {
      setRoles(null);
      setRolesFailed(false);
      return;
    }
    void reloadRoles();
    return () => pendingRoles.current?.abort();
  }, [bots, needsRoles, reloadRoles]);
  const {
    tasks: schedules,
    failed: schedulesFailed,
    reload: reloadSchedules,
  } = useEmployeeSchedules();
  const createOpen = canManage && searchParams.get('action') === 'create';

  const refresh = useCallback(async () => {
    void reloadSchedules();
    try {
      const botsResponse = await httpClient.getBots();
      setLoadFailed(false);
      setBots(botsResponse.bots);
    } catch {
      setLoadFailed(true);
    }
  }, [reloadSchedules]);

  const items = useMemo<EmployeeItem[]>(() => {
    const all = bots ?? [];
    return all.filter(isDigitalEmployee).map((bot) => {
      const processor = primaryProcessor(bot);
      const channels = channelBots(all, bot);
      const sources = [bot, ...channels];
      const channelUuids = sources.map((channel) => channel.uuid!);
      const workflowIds = linkedWorkflowIds(sources);
      const activeSchedules = schedules?.filter(
        (task) =>
          task.status === 'active' &&
          isEmployeeSchedule(
            task,
            processor?.uuid ?? null,
            channelUuids,
            workflowIds,
          ),
      ).length;
      const activeEvents = processor
        ? triggerBots(all, processor).flatMap((channel) =>
            eventTriggers(channel, processor).filter(
              (binding) => binding.enabled !== false,
            ),
          ).length
        : 0;
      return {
        id: bot.uuid!,
        name: bot.name,
        description: bot.description,
        searchTerms: channels.map((channel) => channel.name),
        updatedAt: bot.updated_at,
        bot,
        category: categoryOf(bot),
        access: accessLabel(bot, needsRoles ? roles : null),
        shared: sharedLabel(all, bot),
        channels,
        triggers:
          activeSchedules === undefined ? null : activeSchedules + activeEvents,
      };
    });
  }, [bots, roles, needsRoles, schedules, accessLabel, sharedLabel]);

  const filters = useMemo<EntityListFilter<EmployeeItem>[]>(
    () =>
      Array.from(new Set(items.map((item) => item.category).filter(Boolean)))
        .sort((a, b) => a.localeCompare(b))
        .map((category) => ({
          value: category,
          label: category,
          matches: (item) => item.category === category,
        })),
    [items],
  );

  function closeCreate() {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('action');
        return next;
      },
      { replace: true },
    );
  }

  return (
    <>
      <EntityListPage
        title={t('asbot.digitalEmployees.title')}
        description={t('asbot.digitalEmployees.description')}
        icon={SquareUserRound}
        items={items}
        loadFailed={loadFailed}
        listHeader={
          <>
            {!loadFailed && needsRoles && rolesFailed && (
              <SummaryError
                message={t('asbot.digitalEmployees.rolesLoadFailed')}
                onRetry={reloadRoles}
              />
            )}
            {!loadFailed && items.length > 0 && schedules === null ? (
              schedulesFailed ? (
                <SummaryError
                  message={t('asbot.digitalEmployees.triggerCountsFailed')}
                  onRetry={reloadSchedules}
                />
              ) : (
                <p role="status" className="text-sm text-muted-foreground">
                  {t('asbot.digitalEmployees.triggerCountsLoading')}
                </p>
              )
            ) : undefined}
          </>
        }
        stackedBadges
        refresh={refresh}
        itemRoute={(item, query) => {
          const detail = detailRoute(item.id);
          const needle = query.toLowerCase();
          if (
            !needle ||
            item.name.toLowerCase().includes(needle) ||
            item.description?.toLowerCase().includes(needle)
          )
            return detail;
          return (
            detail +
            '&' +
            new URLSearchParams({
              section: 'channels',
              channelSearch: query,
            }).toString()
          );
        }}
        itemIcon={(item) => (
          <EmployeeAvatar
            botUuid={item.id}
            value={adapterConfigOf(item.bot).workbench_avatar}
            className="size-full rounded-none bg-transparent ring-0 [&_img]:size-full!"
          />
        )}
        itemMuted={(item) => !item.bot.enable}
        searchLabel={t('asbot.digitalEmployees.searchEmployees')}
        itemBadges={(item, query) => (
          <EmployeeBadges item={item} query={query} />
        )}
        itemActions={(item, query) => (
          <EmployeeActions item={item} query={query} />
        )}
        create={options.find((option) => option.id === 'digital-employee')}
        filters={filters}
      />
      {createOpen && bots && (
        <CreateDigitalEmployeeDialog
          open
          onOpenChange={(open) => {
            if (!open) closeCreate();
          }}
          bots={bots}
          onCreated={(uuid) => {
            void refreshBots();
            navigate(detailRoute(uuid));
          }}
        />
      )}
    </>
  );
}

function EmployeeBadges({
  item,
  query,
}: {
  item: EmployeeItem;
  query: string;
}) {
  const { t } = useTranslation();
  const matchingChannels = query
    ? item.channels.filter((channel) =>
        channel.name.toLowerCase().includes(query),
      )
    : [];
  return (
    <>
      <Badge
        status={item.bot.enable ? 'enabled' : 'disabled'}
        className="font-normal"
      >
        {t(
          item.bot.enable
            ? 'asbot.digitalEmployees.enabled'
            : 'asbot.digitalEmployees.disabled',
        )}
      </Badge>
      {item.category && (
        <Badge
          variant="secondary"
          className="max-w-24 truncate font-normal"
          title={item.category}
        >
          {item.category}
        </Badge>
      )}
      {item.access && (
        <Badge
          variant="outline"
          className="max-w-36 font-normal text-muted-foreground"
          title={item.access}
          data-testid="digital-employee-access"
        >
          <Users />
          <span className="truncate">{item.access}</span>
        </Badge>
      )}
      {matchingChannels.length > 0 && (
        <span className="line-clamp-2 min-w-0 max-w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {matchingChannels
            .map((channel) => channel.name)
            .join(t('asbot.digitalEmployees.nameSeparator'))}
        </span>
      )}
      {item.shared && (
        <Badge
          variant="outline"
          className="border-amber-200 bg-amber-50 font-normal text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
          title={item.shared}
          data-testid="digital-employee-shared"
        >
          {t('asbot.digitalEmployees.sharedShort')}
        </Badge>
      )}
    </>
  );
}

function EmployeeActions({
  item,
  query,
}: {
  item: EmployeeItem;
  query: string;
}) {
  const { t } = useTranslation();
  const detail = detailRoute(item.id);
  const channelParams = new URLSearchParams({ section: 'channels' });
  if (
    query &&
    item.channels.some((channel) =>
      channel.name.toLowerCase().includes(query.toLowerCase()),
    )
  )
    channelParams.set('channelSearch', query);
  const hidden = item.channels.length - SHOWN_CHANNELS;
  const linkClass =
    'inline-flex min-h-9 items-center gap-1.5 rounded px-1 text-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11 font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring';
  return (
    <>
      <Link
        data-list-action="channels"
        className={linkClass}
        to={detail + '&' + channelParams.toString()}
      >
        {t('asbot.digitalEmployees.tabChannels')}
        <span className="sr-only"> · {item.name}</span>
        {item.channels.length > 0 && (
          <span
            className="flex items-center gap-0.5"
            role="img"
            aria-label={t('asbot.digitalEmployees.channelCount', {
              count: item.channels.length,
            })}
            title={item.channels.map((channel) => channel.name).join('\n')}
            data-testid="digital-employee-channels"
          >
            {item.channels.slice(0, SHOWN_CHANNELS).map((channel) => (
              <img
                key={channel.uuid}
                src={httpClient.getAdapterIconURL(channel.adapter)}
                alt=""
                className="size-4 rounded-sm object-contain"
              />
            ))}
            {hidden > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                +{hidden}
              </span>
            )}
          </span>
        )}
      </Link>
      <Link
        data-list-action="triggers"
        className={linkClass}
        to={detail + '&section=triggers'}
      >
        {t('asbot.digitalEmployees.tabTriggers')}
        <span className="sr-only"> · {item.name}</span>
        {item.triggers !== null && (
          <span
            title={t('asbot.digitalEmployees.activeTriggers', {
              count: item.triggers,
            })}
            className="tabular-nums text-muted-foreground"
            data-testid="digital-employee-triggers"
          >
            {item.triggers}
          </span>
        )}
      </Link>
    </>
  );
}
