// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/RoutineList.tsx (RoutineListRow)
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE);
// and from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/scheduled-tasks/TaskActionsMenu.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: one row per schedule with the instruction (linking to the
// task it sends into), the digital employee, the frequency, the next and the
// last run; the enabled switch pauses and resumes; the row menu keeps
// runs, edit and delete (run-now, archive, selection, projects, assignees and
// the column grid are dropped) and delete asks first; the list, the editor
// and the runs dialog live together so the schedules page and a digital
// employee's page share them; colours come from the theme; texts are
// translated.
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  BotIcon,
  ListIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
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
import {
  deleteSchedule,
  pauseSchedule,
  resumeSchedule,
  type WorkbenchSchedule,
} from '../api';
import { useWorkbench } from '../context';
import { frequencyText, formatRunTime, runTone } from '../schedule-format';
import { useSchedules } from '../schedules/use-schedules';
import { ScheduleEditor, type EditorTarget } from './schedule-editor';
import { ScheduleRuns } from './schedule-runs';
import { StatusBadge } from './status-badge';

const MENU_ITEM_CLASS = 'gap-2 rounded-lg px-2 py-1.5 text-[13px]';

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
  const { bots } = useWorkbench();
  const active = schedule.status === 'active';
  const time = (iso: string) =>
    formatRunTime(iso, i18n.language, schedule.timezone);
  const botName =
    bots?.find((bot) => bot.uuid === schedule.bot_uuid)?.name ??
    t('workbench.schedules.unknownBot');

  return (
    <div
      data-testid="workbench-schedule-row"
      data-schedule-uuid={schedule.uuid}
      data-status={schedule.status}
      className="border-border hover:bg-accent/50 flex items-start gap-3 border-b px-4 py-3 transition-colors last:border-b-0"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/workbench/tasks/${schedule.task_uuid}`}
            title={t('workbench.schedules.openTask')}
            data-testid="workbench-schedule-title"
            className="line-clamp-2 text-sm font-medium whitespace-pre-wrap [overflow-wrap:anywhere] hover:underline"
          >
            {schedule.instruction}
          </Link>
          {active ? null : (
            <StatusBadge tone="gray" className="px-2 py-0.5">
              {t('workbench.schedules.paused')}
            </StatusBadge>
          )}
        </div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {showBot ? (
            <span className="flex min-w-0 items-center gap-1">
              <BotIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{botName}</span>
            </span>
          ) : null}
          <span data-testid="workbench-schedule-frequency-text">
            {frequencyText(t, i18n.language, schedule.schedule)}
          </span>
          {active && schedule.next_run_at ? (
            <span
              data-testid="workbench-schedule-next"
              className="tabular-nums"
            >
              {t('workbench.schedules.nextRun', {
                time: time(schedule.next_run_at),
              })}
            </span>
          ) : null}
          {schedule.last_run_at ? (
            <span className="flex items-center gap-1.5 tabular-nums">
              {t('workbench.schedules.lastRun', {
                time: time(schedule.last_run_at),
              })}
              {schedule.last_run_status ? (
                <StatusBadge
                  tone={runTone(schedule.last_run_status)}
                  className="px-2 py-0.5"
                >
                  {t(
                    `workbench.schedules.runStatuses.${schedule.last_run_status}`,
                    { defaultValue: schedule.last_run_status },
                  )}
                </StatusBadge>
              ) : null}
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <Switch
          checked={active}
          disabled={pending}
          onCheckedChange={(on) => onToggle(schedule, on)}
          data-testid="workbench-schedule-toggle"
          aria-label={t(
            active ? 'workbench.schedules.pause' : 'workbench.schedules.resume',
          )}
          title={t(
            active ? 'workbench.schedules.pause' : 'workbench.schedules.resume',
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
          <DropdownMenuContent align="end" className="w-44 rounded-xl p-1.5">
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
  );
}

/**
 * The employee's schedules, optionally only those of one digital employee,
 * with a button to add one; `header` sits beside that button.
 */
export function ScheduleList({
  botUuid,
  header,
  emptyText,
}: {
  botUuid?: string;
  header?: ReactNode;
  emptyText: string;
}) {
  const { t } = useTranslation();
  const { bots, refreshTasks, showError } = useWorkbench();
  const { schedules, failed, reload, upsert, remove } = useSchedules();
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [runsOf, setRunsOf] = useState<WorkbenchSchedule | null>(null);
  const [deleting, setDeleting] = useState<WorkbenchSchedule | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const shown = botUuid
    ? schedules?.filter((schedule) => schedule.bot_uuid === botUuid)
    : schedules;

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
      <div
        role="alert"
        className="border-border flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center text-sm"
      >
        <span className="text-destructive">
          {t('workbench.schedules.loadFailed')}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="workbench-schedule-retry"
          onClick={() => void reload()}
        >
          {t('workbench.schedules.retry')}
        </Button>
      </div>
    );
  else if (shown == null)
    body = (
      <div
        className="flex flex-col gap-2"
        aria-label={t('workbench.schedules.loading')}
      >
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-16 rounded-xl" />
        ))}
      </div>
    );
  else if (!shown.length)
    body = (
      <p
        data-testid="workbench-schedules-empty"
        className="text-muted-foreground border-border rounded-xl border border-dashed px-4 py-6 text-center text-sm"
      >
        {emptyText}
      </p>
    );
  else
    body = (
      <div
        data-testid="workbench-schedule-list"
        className="border-border bg-card overflow-hidden rounded-xl border"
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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">{header}</div>
        <Button
          type="button"
          size="sm"
          data-testid="workbench-schedule-new"
          disabled={!bots?.length}
          onClick={() => setEditing({ botUuid })}
        >
          <PlusIcon aria-hidden="true" />
          {t('workbench.schedules.new')}
        </Button>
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
        <AlertDialogContent>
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
}
