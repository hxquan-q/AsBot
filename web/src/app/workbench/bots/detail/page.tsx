// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/EmployeeProfilePage.tsx (the profile head) and
// frontend-enterprise/src/pages/chat/chatPageStyles.ts (CHAT_EMPTY_STAT_*, the
// joined count cells)
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../../third_party/staffdeck/LICENSE).
// Modified for AsBot: the head shows the digital employee's portrait, name,
// kind, category, description and counts of the employee's tasks and
// schedules with it and what its runs can use, a button to start a task and,
// for resource managers, a link to change the portrait in the administration
// pages; StaffDeck's chat history, editing and management actions are
// dropped; the starter prompts and the tabs of tasks, schedules and
// capabilities follow; colours come from theme tokens and texts are
// translated.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRightIcon,
  ChevronRightIcon,
  ImageIcon,
  MessagesSquareIcon,
  UserRoundXIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { detailRoute } from '@/app/home/digital-employees/model';
import { EMPLOYEE_AVATAR_ANCHOR } from '@/lib/employee-avatar';
import { cn } from '@/lib/utils';
import { getCapabilities, type WorkbenchCapabilities } from '../../api';
import { BotCapabilities } from '../../components/bot-capabilities';
import { EmployeeIcon } from '../../components/employee-icon';
import { EmptyState } from '@/components/page/empty-state';
import { ScheduleList } from '../../components/schedule-list';
import { StarterPrompts } from '../../components/starter-prompts';
import { StatusBadge } from '../../components/status-badge';
import { followedTasks } from '../../components/task-list';
import {
  PRIMARY_ACTION_CLASS,
  WorkbenchPage,
} from '../../components/workbench-page';
import { TaskListState } from '../../components/task-list-state';
import { useWorkbench } from '../../context';
import { useSchedules } from '../../schedules/use-schedules';
import { subscribe } from '../../store';
import { taskBadge } from '../../task-groups';

const BADGE_TONE = { running: 'blue', failed: 'red', stopped: 'gray' } as const;
const TAG_CLASS =
  'border-primary/15 bg-accent/60 text-accent-foreground rounded-full border px-2.5 py-0.5 text-xs';

/**
 * A digital employee's page in the shared page frame: a path back to the
 * gallery in the title row, then the employee's profile as the StaffDeck
 * employee page heads it, its starter prompts as the home page's cards (each
 * opens a new task with the text filled in), and tabs with the employee's
 * tasks and schedules with it and what its runs can use. The schedules tab
 * and the count share one list, so they stay in step.
 */
export default function WorkbenchBotPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { botUuid = '' } = useParams();
  const { bots, botsError, tasks, tasksError, canManage } = useWorkbench();
  const followed = useSyncExternalStore(subscribe, followedTasks);
  const bot = bots?.find((item) => item.uuid === botUuid);
  const capabilities = useCapabilities(botUuid);
  const schedules = useSchedules();
  const scheduleCount = schedules.schedules?.filter(
    (item) => item.bot_uuid === botUuid,
  ).length;

  const title = bot?.name ?? t('workbench.bots.title');
  const heading = (
    <nav className="flex min-w-0 items-center gap-1.5 text-sm">
      <Link
        to="/workbench/bots"
        className="text-muted-foreground hover:text-foreground shrink-0 transition-colors duration-150 ease-standard"
      >
        {t('workbench.bots.title')}
      </Link>
      <ChevronRightIcon
        className="text-muted-foreground size-4 shrink-0"
        aria-hidden="true"
      />
      <span className="truncate">{bot?.name ?? ''}</span>
    </nav>
  );

  if (bots === null && botsError)
    return (
      <WorkbenchPage title={title} heading={heading}>
        {null}
      </WorkbenchPage>
    );

  if (bots && !bot)
    return (
      <WorkbenchPage title={title} heading={heading}>
        <EmptyState
          icon={UserRoundXIcon}
          title={t('workbench.bots.detail.notFound')}
          action={
            <Button asChild variant="outline" className="rounded-xl">
              <Link to="/workbench/bots">
                {t('workbench.empty.backToBots')}
              </Link>
            </Button>
          }
        />
      </WorkbenchPage>
    );

  const following = new Set(followed.split(','));
  const botTasks = tasks?.filter((task) => task.bot_uuid === botUuid) ?? null;
  const time = new Intl.DateTimeFormat(i18n.language, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <WorkbenchPage title={title} heading={heading} busy={!bot}>
      {bot ? (
        <section
          data-testid="workbench-bot-detail"
          className="flex flex-col gap-6"
        >
          <div className="bg-card border-border flex flex-col gap-5 rounded-2xl border p-5 sm:flex-row sm:items-start sm:p-6">
            <div className="flex shrink-0 flex-col items-center gap-2 self-start">
              <EmployeeIcon bot={bot} size="3xl" />
              {/* Only digital employees have the avatar setting. */}
              {canManage && bot.kind === 'digital_employee' ? (
                <Link
                  to={detailRoute(bot.uuid) + '#' + EMPLOYEE_AVATAR_ANCHOR}
                  data-testid="workbench-bot-change-avatar"
                  className="text-muted-foreground hover:text-primary focus-visible:ring-ring/50 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs transition-colors outline-none focus-visible:ring-2"
                >
                  <ImageIcon className="size-3.5" aria-hidden="true" />
                  {t('workbench.bots.changeAvatar')}
                </Link>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h1 className="text-title truncate font-bold">{bot.name}</h1>
                <span className="text-muted-foreground text-sm">
                  {t(`workbench.bots.kind.${bot.kind}`)}
                </span>
              </div>
              {bot.category ? (
                <div className="flex flex-wrap gap-1.5">
                  <span className={TAG_CLASS}>{bot.category}</span>
                </div>
              ) : null}
              <p className="text-foreground/80 max-w-3xl text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                {bot.description || t('workbench.bots.noDescription')}
              </p>
              <dl
                data-testid="workbench-bot-counts"
                className="mt-1.5 grid max-w-xl grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-1.5 sm:flex sm:items-stretch sm:gap-0"
              >
                {[
                  [botTasks?.length, t('workbench.bots.detail.tasksTab')],
                  // A count that cannot be read is left out; its tab says why.
                  ...(schedules.failed
                    ? []
                    : [
                        [
                          scheduleCount,
                          t('workbench.bots.detail.schedulesTab'),
                        ],
                      ]),
                  // What the runs can use takes a prepared run to list; the
                  // cells wait for it and are left out when it cannot be read
                  // (the capabilities tab says why).
                  ...(capabilities.status === 'failed'
                    ? []
                    : (
                        [
                          ['skills', 'workbench.capabilities.skills'],
                          [
                            'knowledge_bases',
                            'workbench.capabilities.knowledgeBases',
                          ],
                          ['tools', 'workbench.capabilities.tools'],
                        ] as const
                      ).map(([field, label]) => [
                        capabilities.status === 'ready'
                          ? capabilities.value[field].length
                          : undefined,
                        t(label),
                      ])),
                ].map(([value, label]) => (
                  <div
                    key={label}
                    className="border-border bg-muted/40 flex min-w-0 flex-1 flex-col-reverse justify-center gap-1 rounded-xl border-[0.5px] px-3 py-2 sm:rounded-none sm:px-4 sm:first:rounded-l-[14px] sm:last:rounded-r-[14px] sm:[&:not(:first-child)]:ml-[-0.5px]"
                  >
                    <dt className="text-muted-foreground text-caption truncate leading-none sm:text-xs">
                      {label}
                    </dt>
                    <dd className="text-lg leading-none font-medium tabular-nums">
                      {value === undefined ? (
                        <Skeleton className="h-[1em] w-6 rounded" />
                      ) : (
                        value
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <Button
              className={cn('h-10 shrink-0 px-4', PRIMARY_ACTION_CLASS)}
              onClick={() =>
                navigate(`/workbench?bot=${encodeURIComponent(bot.uuid)}`)
              }
            >
              {t('workbench.bots.chat')}
              <ArrowRightIcon aria-hidden="true" />
            </Button>
          </div>
          {bot.starter_prompts.length ? (
            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-medium">
                {t('workbench.bots.detail.starters')}
              </h2>
              <StarterPrompts
                prompts={bot.starter_prompts}
                onPick={(prompt) =>
                  navigate(
                    `/workbench?bot=${encodeURIComponent(bot.uuid)}&prompt=${encodeURIComponent(prompt)}`,
                  )
                }
              />
            </div>
          ) : null}
        </section>
      ) : (
        <Skeleton className="h-40 rounded-2xl" />
      )}
      <Tabs defaultValue="tasks" className="gap-4">
        <TabsList variant="line" className="-ml-2">
          <TabsTrigger value="tasks" data-testid="workbench-bot-tab-tasks">
            {t('workbench.bots.detail.tasksTab')}
          </TabsTrigger>
          <TabsTrigger
            value="schedules"
            data-testid="workbench-bot-tab-schedules"
          >
            {t('workbench.bots.detail.schedulesTab')}
          </TabsTrigger>
          <TabsTrigger
            value="capabilities"
            data-testid="workbench-bot-tab-capabilities"
          >
            {t('workbench.bots.detail.capabilitiesTab')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="tasks">
          {(botTasks === null || tasksError) && <TaskListState />}
          {botTasks === null ||
          (!botTasks.length && tasksError) ? null : botTasks.length ? (
            <ul
              aria-label={t('workbench.bots.detail.recentTasks')}
              className="border-border divide-border divide-y rounded-xl border"
            >
              {botTasks.map((task) => {
                const badge = taskBadge(task.status, following.has(task.uuid));
                return (
                  <li key={task.uuid}>
                    <Link
                      to={`/workbench/tasks/${task.uuid}`}
                      data-testid="workbench-bot-task"
                      className="hover:bg-muted/50 focus-visible:ring-ring/50 flex min-w-0 items-center gap-3 px-4 py-3 text-sm transition-colors outline-none first:rounded-t-xl last:rounded-b-xl focus-visible:ring-2 focus-visible:ring-inset"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {task.title || t('workbench.tasks.untitled')}
                      </span>
                      {badge ? (
                        <StatusBadge tone={BADGE_TONE[badge]}>
                          {t(`workbench.tasks.status.${badge}`)}
                        </StatusBadge>
                      ) : null}
                      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                        {time.format(
                          new Date(task.last_run_at ?? task.updated_at),
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              compact
              icon={MessagesSquareIcon}
              title={t('workbench.bots.detail.noTasks')}
              description={t('workbench.empty.tasksHint')}
              action={
                <Button
                  className="rounded-xl"
                  onClick={() =>
                    navigate(`/workbench?bot=${encodeURIComponent(botUuid)}`)
                  }
                >
                  {t('workbench.bots.chat')}
                  <ArrowRightIcon aria-hidden="true" />
                </Button>
              }
            />
          )}
        </TabsContent>
        <TabsContent value="schedules">
          <ScheduleList
            data={schedules}
            botUuid={botUuid}
            emptyText={t('workbench.bots.detail.noSchedules')}
          />
        </TabsContent>
        <TabsContent value="capabilities">
          <BotCapabilities
            botUuid={botUuid}
            withTokens={bot?.kind === 'digital_employee'}
          />
        </TabsContent>
      </Tabs>
    </WorkbenchPage>
  );
}

type CapabilityCounts =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; value: WorkbenchCapabilities };

/** What the digital employee's runs can use, for the counts in the profile. */
function useCapabilities(botUuid: string): CapabilityCounts {
  const [loaded, setLoaded] = useState<{
    bot: string;
    counts: CapabilityCounts;
  }>();
  useEffect(() => {
    let live = true;
    // The counts are a summary; the capabilities tab shows its own errors.
    getCapabilities(botUuid).then(
      (value) =>
        live && setLoaded({ bot: botUuid, counts: { status: 'ready', value } }),
      () => live && setLoaded({ bot: botUuid, counts: { status: 'failed' } }),
    );
    return () => {
      live = false;
    };
  }, [botUuid]);
  return loaded?.bot === botUuid ? loaded.counts : { status: 'loading' };
}
