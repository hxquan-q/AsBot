import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftIcon, ArrowRightIcon, MessageSquareIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BotCapabilities } from '../../components/bot-capabilities';
import { EmployeeIcon } from '../../components/employee-icon';
import { ScheduleList } from '../../components/schedule-list';
import { SidebarNavItem } from '../../components/sidebar-nav-item';
import { StarterPrompts } from '../../components/starter-prompts';
import { followedTasks } from '../../components/task-list';
import { useWorkbench } from '../../context';
import { subscribe } from '../../store';
import { taskBadge } from '../../task-groups';

/**
 * A digital employee's page: what it does, its starter prompts (each opens a
 * new task with the text filled in), the employee's tasks and schedules with
 * it, and what its runs can use.
 */
export default function WorkbenchBotPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { botUuid = '' } = useParams();
  const { bots, tasks } = useWorkbench();
  const followed = useSyncExternalStore(subscribe, followedTasks);
  const bot = bots?.find((item) => item.uuid === botUuid);

  const back = (
    <Link
      to="/workbench/bots"
      className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 self-start text-sm transition-colors"
    >
      <ArrowLeftIcon className="size-4" aria-hidden="true" />
      {t('workbench.bots.detail.back')}
    </Link>
  );

  if (bots && !bot)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-8 pb-10">
          {back}
          <p
            role="status"
            className="text-muted-foreground border-border rounded-[20px] border border-dashed px-6 py-10 text-center text-sm"
          >
            {t('workbench.bots.detail.notFound')}
          </p>
        </div>
      </div>
    );

  const following = new Set(followed.split(','));
  const botTasks = tasks?.filter((task) => task.bot_uuid === botUuid) ?? null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div
        className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-8 pb-10"
        aria-busy={!bot}
      >
        {back}
        {bot ? (
          <section
            data-testid="workbench-bot-detail"
            className="bg-card flex flex-col gap-4 rounded-[20px] px-3 py-3 shadow-[0_0_6px_rgba(0,0,0,0.05)]"
          >
            <div className="bg-muted flex min-h-[84px] flex-wrap items-center gap-3 rounded-[18px] p-3">
              <EmployeeIcon kind={bot.kind} className="size-[60px]" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h1 className="truncate text-lg font-semibold">{bot.name}</h1>
                <span className="text-muted-foreground truncate text-xs">
                  {t(`workbench.bots.kind.${bot.kind}`)}
                </span>
              </div>
              <Button
                className="rounded-full"
                onClick={() =>
                  navigate(`/workbench?bot=${encodeURIComponent(bot.uuid)}`)
                }
              >
                {t('workbench.bots.start')}
                <ArrowRightIcon aria-hidden="true" />
              </Button>
            </div>
            <p className="text-muted-foreground px-2 pb-1 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
              {bot.description || t('workbench.bots.noDescription')}
            </p>
            {bot.starter_prompts.length ? (
              <div className="flex flex-col gap-2 px-2 pb-1">
                <h2 className="text-muted-foreground text-xs font-medium">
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
          <Skeleton className="h-40 rounded-[20px]" />
        )}
        <Tabs defaultValue="tasks" className="gap-3">
          <TabsList>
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
          <TabsContent value="tasks" className="flex flex-col gap-2">
            <h2 className="text-muted-foreground px-1 text-xs font-medium">
              {t('workbench.bots.detail.recentTasks')}
            </h2>
            {botTasks === null ? (
              <Skeleton className="h-24 rounded-xl" />
            ) : botTasks.length ? (
              <div className="border-border bg-sidebar flex flex-col gap-0.5 rounded-xl border py-1.5">
                {botTasks.map((task) => {
                  const badge = taskBadge(
                    task.status,
                    following.has(task.uuid),
                  );
                  return (
                    <SidebarNavItem
                      key={task.uuid}
                      to={`/workbench/tasks/${task.uuid}`}
                      label={task.title || t('workbench.tasks.untitled')}
                      icon={MessageSquareIcon}
                      liveLabel={
                        badge === 'running'
                          ? t('workbench.tasks.status.running')
                          : undefined
                      }
                      textBadge={
                        badge && badge !== 'running'
                          ? t(`workbench.tasks.status.${badge}`)
                          : undefined
                      }
                      textBadgeTone={badge === 'failed' ? 'danger' : 'default'}
                    />
                  );
                })}
              </div>
            ) : (
              <p className="text-muted-foreground border-border rounded-xl border border-dashed px-4 py-6 text-center text-sm">
                {t('workbench.bots.detail.noTasks')}
              </p>
            )}
          </TabsContent>
          <TabsContent value="schedules">
            <ScheduleList
              botUuid={botUuid}
              emptyText={t('workbench.bots.detail.noSchedules')}
              header={
                <h2 className="text-muted-foreground px-1 text-xs font-medium">
                  {t('workbench.bots.detail.schedules')}
                </h2>
              }
            />
          </TabsContent>
          <TabsContent value="capabilities">
            <BotCapabilities
              botUuid={botUuid}
              withTokens={bot?.kind === 'digital_employee'}
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
