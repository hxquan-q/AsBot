// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/RoutineList.tsx (RoutineListRow)
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE);
// and from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/scheduled-tasks/TaskActionsMenu.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: one card per schedule with the instruction (linking to
// the task it sends into), the digital employee, the frequency, the next and
// the last run; the enabled switch pauses and resumes; the card menu keeps
// runs, edit and delete (run-now, archive, selection, projects, assignees and
// the column grid are dropped) and delete asks first; the editor and the runs
// dialog live with the list so the schedules page and a digital employee's
// page share them, each passing the schedules it loaded. Laid out as the
// WorkBuddy automation page (dev-docs/digital-employee/frontend-baseline.md,
// R5) in the approved cobalt schedules draft (wb4): two columns of cards
// under count pills (all, active, paused); each card has a cobalt icon tile
// beside the title with the cobalt switch and the menu and two muted lines of
// the instruction, then the digital employee's portrait and name with the last
// run's badge, and the frequency and next run behind a divider; paused cards
// are dimmed; texts are translated.
import {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  BriefcaseIcon,
  CalendarClockIcon,
  CalendarDaysIcon,
  CalendarIcon,
  ListIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  deleteSchedule,
  pauseSchedule,
  resumeSchedule,
  type WorkbenchBot,
  type WorkbenchSchedule,
  type WorkbenchTask,
} from '../api';
import { useWorkbench } from '../context';
import { frequencyText, formatRunTime, runTone } from '../schedule-format';
import type { Schedules } from '../schedules/use-schedules';
import { EmployeeIcon } from './employee-icon';
import { EmptyState } from '@/components/page/empty-state';
import { ScheduleEditor, type EditorTarget } from './schedule-editor';
import { ScheduleRuns } from './schedule-runs';
import { StatusBadge } from './status-badge';
import { PRIMARY_ACTION_CLASS } from './workbench-page';
import { PageFilters, ResetListFilters } from '@/components/page/page-controls';

type Filter = 'all' | 'active' | 'paused';

const MENU_ITEM_CLASS = 'gap-2 rounded-lg px-2 py-1.5';

const FREQUENCY_ICON = {
  daily: CalendarClockIcon,
  weekdays: BriefcaseIcon,
  weekly: CalendarDaysIcon,
} as const;

/**
 * The schedule's name and what it says under it. The server names the task
 * a schedule sends into after the instruction's first characters; while the
 * task keeps that name, the instruction's first line is the title and the
 * rest goes under it, so its start is not shown twice. A name the employee
 * gave the task stands over the whole instruction.
 */
export function scheduleTitle(
  schedule: WorkbenchSchedule,
  taskTitle: string | undefined,
): { title: string; detail: string } {
  const { instruction } = schedule;
  if (taskTitle && !instruction.startsWith(taskTitle))
    return { title: taskTitle, detail: instruction };
  const [first, ...rest] = instruction.split('\n');
  return { title: first, detail: rest.join('\n').trim() };
}

/** Whether the schedule's name, instruction or digital employee contains `search`. */
export function scheduleMatches(
  schedule: WorkbenchSchedule,
  search: string,
  tasks: WorkbenchTask[] | null,
  bots: WorkbenchBot[] | null,
): boolean {
  const taskTitle = tasks?.find(
    (task) => task.uuid === schedule.task_uuid,
  )?.title;
  const botName = bots?.find((bot) => bot.uuid === schedule.bot_uuid)?.name;
  return `${taskTitle ?? ''} ${schedule.instruction} ${botName ?? ''}`
    .toLowerCase()
    .includes(search.trim().toLowerCase());
}

function ScheduleRow({
  schedule,
  showBot,
  pending,
  onToggle,
  onRuns,
  onEdit,
  onDelete,
}: {
  schedule: WorkbenchSchedule;
  showBot: boolean;
  pending: boolean;
  onToggle: (schedule: WorkbenchSchedule, active: boolean) => void;
  onRuns: (schedule: WorkbenchSchedule) => void;
  onEdit: (schedule: WorkbenchSchedule) => void;
  onDelete: (schedule: WorkbenchSchedule) => void;
}) {
  const { t, i18n } = useTranslation();
  const { bots, tasks } = useWorkbench();
  const active = schedule.status === 'active';
  const time = (iso: string) =>
    formatRunTime(iso, i18n.language, schedule.timezone);
  const bot = bots?.find((item) => item.uuid === schedule.bot_uuid);
  const { title, detail } = scheduleTitle(
    schedule,
    tasks?.find((task) => task.uuid === schedule.task_uuid)?.title,
  );
  const hasDetail = Boolean(detail) && detail !== title.trim();
  const Icon = FREQUENCY_ICON[schedule.schedule.frequency] ?? CalendarClockIcon;

  return (
    <div
      data-testid="workbench-schedule-row"
      data-schedule-uuid={schedule.uuid}
      data-status={schedule.status}
      className="bg-card border-border shadow-card flex min-w-0 flex-col rounded-2xl border px-5 pt-4 pb-3.5 transition-[box-shadow,border-color] duration-200 ease-standard hover:border-primary/30 hover:shadow-raised motion-reduce:transition-none"
    >
      <div className="flex min-w-0 gap-3.5">
        <span
          aria-hidden="true"
          className={cn(
            'grid size-12 shrink-0 place-items-center rounded-xl [&>svg]:size-6',
            active
              ? 'bg-accent text-primary'
              : 'bg-muted text-muted-foreground',
          )}
        >
          <Icon />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to={`/workbench/tasks/${schedule.task_uuid}`}
              title={t('workbench.schedules.openTask')}
              data-testid="workbench-schedule-title"
              className={cn(
                'text-heading min-w-0 flex-1 font-semibold hover:underline',
                // With nothing under it, a long instruction takes two lines.
                hasDetail
                  ? 'truncate'
                  : 'line-clamp-2 [overflow-wrap:anywhere]',
                !active && 'text-muted-foreground',
              )}
            >
              {title}
            </Link>
            <div className="-me-1.5 flex shrink-0 items-center gap-1">
              <Switch
                checked={active}
                disabled={pending}
                onCheckedChange={(on) => onToggle(schedule, on)}
                data-testid="workbench-schedule-toggle"
                aria-label={t(
                  active
                    ? 'workbench.schedules.pause'
                    : 'workbench.schedules.resume',
                )}
                title={t(
                  active
                    ? 'workbench.schedules.pause'
                    : 'workbench.schedules.resume',
                )}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-testid="workbench-schedule-menu"
                    aria-label={t('workbench.schedules.moreOptions')}
                    className="text-muted-foreground size-7"
                  >
                    <MoreHorizontalIcon aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-44 rounded-xl p-1.5"
                >
                  <DropdownMenuItem
                    className={MENU_ITEM_CLASS}
                    data-testid="workbench-schedule-runs-item"
                    onSelect={() => onRuns(schedule)}
                  >
                    <ListIcon aria-hidden="true" />
                    {t('workbench.schedules.runs')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className={MENU_ITEM_CLASS}
                    data-testid="workbench-schedule-edit"
                    onSelect={() => onEdit(schedule)}
                  >
                    <PencilIcon aria-hidden="true" />
                    {t('workbench.schedules.edit')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    className={MENU_ITEM_CLASS}
                    data-testid="workbench-schedule-delete"
                    onSelect={() => onDelete(schedule)}
                  >
                    <Trash2Icon aria-hidden="true" />
                    {t('workbench.schedules.delete')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          {hasDetail ? (
            <p
              className={cn(
                'text-muted-foreground mt-0.5 line-clamp-2 text-sm leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]',
                !active && 'opacity-70',
              )}
            >
              {detail}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex min-h-8 flex-1 flex-wrap content-start items-center gap-x-3 gap-y-1.5 pb-3 text-sm">
        {showBot ? (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <EmployeeIcon bot={bot} size="md" />
              <span className="truncate font-medium">
                {bot?.name ?? t('workbench.schedules.unknownBot')}
              </span>
            </span>
            {!active || schedule.last_run_status ? (
              <span aria-hidden="true" className="bg-border h-4 w-px" />
            ) : null}
          </>
        ) : null}
        {!active ? (
          <StatusBadge tone="gray">
            {t('workbench.schedules.paused')}
          </StatusBadge>
        ) : schedule.last_run_status ? (
          <span className="flex min-w-0 items-center gap-2">
            <StatusBadge tone={runTone(schedule.last_run_status)}>
              {t(
                `workbench.schedules.runStatuses.${schedule.last_run_status}`,
                { defaultValue: schedule.last_run_status },
              )}
            </StatusBadge>
            {schedule.last_run_at ? (
              <span
                data-testid="workbench-schedule-last-run"
                className="text-muted-foreground truncate text-xs tabular-nums"
              >
                {t('workbench.schedules.lastRun', {
                  time: time(schedule.last_run_at),
                })}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
      <div
        className={cn(
          'border-border text-muted-foreground mt-auto flex min-w-0 items-center gap-1.5 border-t pt-3 text-sm',
          !active && 'opacity-60',
        )}
      >
        <CalendarIcon className="size-4 shrink-0" aria-hidden="true" />
        <span
          data-testid="workbench-schedule-frequency-text"
          className="truncate"
        >
          {frequencyText(t, i18n.language, schedule.schedule)}
        </span>
        {active && schedule.next_run_at ? (
          <span
            data-testid="workbench-schedule-next"
            className="shrink-0 tabular-nums"
          >
            {'· '}
            {t('workbench.schedules.nextRun', {
              time: time(schedule.next_run_at),
            })}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export interface ScheduleListHandle {
  /** Opens the editor for a new schedule. */
  create: () => void;
}

/**
 * The schedules the caller loaded, optionally only those of one digital
 * employee and those matching `search`, with a button to add one beside the
 * count pills unless the page puts it in its title row (`withNew={false}` and
 * the handle's `create`).
 */
export const ScheduleList = forwardRef<
  ScheduleListHandle,
  {
    data: Schedules;
    botUuid?: string;
    /** Keeps the schedules whose name, instruction or digital employee contains it. */
    search?: string;
    onClearSearch?: () => void;
    emptyText: string;
    withNew?: boolean;
  }
>(function ScheduleList(
  { data, botUuid, search = '', onClearSearch, emptyText, withNew = true },
  ref,
) {
  const { t } = useTranslation();
  const { bots, tasks, refreshTasks, showError } = useWorkbench();
  const { schedules, failed, reload, upsert, remove } = data;
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [runsOf, setRunsOf] = useState<WorkbenchSchedule | null>(null);
  const [deleting, setDeleting] = useState<WorkbenchSchedule | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  useImperativeHandle(ref, () => ({ create: () => setEditing({ botUuid }) }), [
    botUuid,
  ]);
  const mine = useMemo(
    () =>
      botUuid
        ? schedules?.filter((schedule) => schedule.bot_uuid === botUuid)
        : schedules,
    [schedules, botUuid],
  );
  const own = useMemo(
    () =>
      search.trim()
        ? mine?.filter((schedule) =>
            scheduleMatches(schedule, search, tasks, bots),
          )
        : mine,
    [mine, search, tasks, bots],
  );
  const activeCount =
    own?.filter((schedule) => schedule.status === 'active').length ?? 0;
  const shown =
    filter === 'all'
      ? own
      : own?.filter(
          (schedule) =>
            (schedule.status === 'active') === (filter === 'active'),
        );

  async function toggle(schedule: WorkbenchSchedule, active: boolean) {
    setPending(schedule.uuid);
    try {
      upsert(await (active ? resumeSchedule : pauseSchedule)(schedule.uuid));
    } catch (error) {
      // Deleted in another tab (404) or a lost connection: say so and reload,
      // so the switch shows the state the server has.
      showError(error);
      void reload();
    } finally {
      setPending(null);
    }
  }

  function confirmDelete() {
    const schedule = deleting;
    if (!schedule) return;
    setDeleting(null);
    remove(schedule.uuid);
    deleteSchedule(schedule.uuid).catch((error: unknown) => {
      // The row went away before the server answered; bring the real list back.
      showError(error);
      void reload();
    });
  }

  function saved(schedule: WorkbenchSchedule, created: boolean) {
    upsert(schedule);
    // A new schedule brings a new task into the task list.
    if (created) void refreshTasks();
    setEditing(null);
  }

  let body: ReactNode;
  if (shown == null && failed)
    body = (
      <EmptyState
        failed
        icon={TriangleAlertIcon}
        title={t('workbench.schedules.loadFailed')}
        action={
          <Button
            type="button"
            variant="outline"
            data-testid="workbench-schedule-retry"
            onClick={() => void reload()}
            className="rounded-xl"
          >
            {t('workbench.schedules.retry')}
          </Button>
        }
      />
    );
  else if (shown == null)
    body = (
      <div
        role="status"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        aria-label={t('workbench.schedules.loading')}
      >
        {[0, 1].map((index) => (
          // A card's shape: the icon tile and title, two lines, the footer.
          <div
            key={index}
            className="border-border flex flex-col gap-3 rounded-2xl border px-5 pt-4 pb-3.5"
          >
            <div className="flex gap-3.5">
              <Skeleton className="size-12 rounded-xl" />
              <div className="flex flex-1 flex-col gap-2 pt-1">
                <Skeleton className="h-4 w-2/3 rounded-md" />
                <Skeleton className="h-3.5 w-full rounded-md" />
              </div>
            </div>
            <Skeleton className="h-8 w-1/2 rounded-full" />
            <Skeleton className="h-4 w-3/5 rounded-md" />
          </div>
        ))}
      </div>
    );
  else if (!shown.length)
    body = (
      <EmptyState
        testId="workbench-schedules-empty"
        icon={mine?.length ? SearchIcon : CalendarClockIcon}
        title={mine?.length ? t('workbench.schedules.noMatch') : emptyText}
        description={
          mine?.length
            ? t('workbench.empty.noMatchHint')
            : t('workbench.empty.schedulesHint')
        }
        action={
          mine?.length ? (
            <ResetListFilters
              onReset={() => {
                onClearSearch?.();
                setFilter('all');
              }}
            />
          ) : !bots?.length ? undefined : (
            <Button
              type="button"
              onClick={() => setEditing({ botUuid })}
              className="rounded-xl"
            >
              <PlusIcon aria-hidden="true" />
              {t('workbench.schedules.new')}
            </Button>
          )
        }
      />
    );
  else
    body = (
      <div
        data-testid="workbench-schedule-list"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      >
        {shown.map((schedule) => (
          <ScheduleRow
            key={schedule.uuid}
            schedule={schedule}
            showBot={!botUuid}
            pending={pending === schedule.uuid}
            onToggle={toggle}
            onRuns={setRunsOf}
            onEdit={(item) => setEditing({ schedule: item })}
            onDelete={setDeleting}
          />
        ))}
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageFilters
          label={t('workbench.schedules.title')}
          value={filter}
          onChange={setFilter}
          options={[
            {
              value: 'all',
              label: `${t('workbench.schedules.all')} (${own?.length ?? 0})`,
            },
            {
              value: 'active',
              label: `${t('workbench.schedules.active')} (${activeCount})`,
            },
            {
              value: 'paused',
              label: `${t('workbench.schedules.paused')} (${(own?.length ?? 0) - activeCount})`,
            },
          ]}
        />
        {withNew ? (
          <Button
            type="button"
            size="sm"
            data-testid="workbench-schedule-new"
            disabled={!bots?.length}
            onClick={() => setEditing({ botUuid })}
            className={PRIMARY_ACTION_CLASS}
          >
            <PlusIcon aria-hidden="true" />
            {t('workbench.schedules.new')}
          </Button>
        ) : null}
      </div>
      {body}

      <ScheduleEditor
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={saved}
      />
      <ScheduleRuns schedule={runsOf} onClose={() => setRunsOf(null)} />
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl sm:rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('workbench.schedules.deleteTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('workbench.schedules.deleteDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('workbench.schedules.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="workbench-schedule-confirm-delete"
              onClick={confirmDelete}
            >
              {t('workbench.schedules.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
});
