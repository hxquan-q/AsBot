import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import type { ScheduledTask } from '@/app/infra/entities/schedule';
import {
  formatDateTime,
  localTimezone,
  relativeTime,
  scheduleDescription,
} from './helpers';
import { ActionTile, RunDots, StateBadge } from './parts';
import TaskActions, { type TaskOperations } from './TaskActions';

/**
 * One schedule in a list: what it does and when, its next run, its recent
 * runs and state, and its actions. Clicking the row opens it. The row lays
 * itself out by its own width (a container query), so it also fits a narrow
 * pane such as a digital employee's Triggers tab.
 */
export default function ScheduleRow({
  task,
  canManage,
  operations,
  onOpen,
}: {
  task: ScheduledTask;
  canManage: boolean;
  operations: TaskOperations;
  onOpen: (task: ScheduledTask, opener: HTMLButtonElement | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const nameButton = useRef<HTMLButtonElement>(null);
  return (
    <li
      data-testid="schedule-row"
      className="group @container flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/40"
      onClick={() => onOpen(task, nameButton.current)}
    >
      <ActionTile type={task.action_type} />
      <div className="min-w-0 flex-1 basis-56">
        <button
          ref={nameButton}
          type="button"
          className="flex max-w-full items-center gap-2 text-left font-medium"
        >
          <span className="truncate">{task.name}</span>
          {task.owner_type !== 'user' && (
            <Badge variant="secondary" className="font-normal">
              {t(`schedules.owners.${task.owner_type}`)}
            </Badge>
          )}
        </button>
        <p className="truncate text-xs text-muted-foreground">
          {scheduleDescription(task, t)}
          {task.timezone &&
            task.timezone !== localTimezone() &&
            ` · ${task.timezone}`}
          <span className="mx-1.5">·</span>
          {t(`schedules.actions.${task.action_type}`)}
        </p>
      </div>
      <div className="flex w-full flex-wrap items-center gap-3 @sm:pl-13 @2xl:w-auto @2xl:flex-nowrap @2xl:gap-4 @2xl:pl-0">
        <div
          className="text-xs @2xl:w-32"
          title={formatDateTime(task.next_run_at, task.timezone)}
        >
          <div className="hidden text-muted-foreground @2xl:block">
            {t('schedules.nextRun')}
          </div>
          <div className="tabular-nums">
            {task.status === 'active' && task.next_run_at
              ? relativeTime(task.next_run_at, i18n.language)
              : '—'}
          </div>
        </div>
        <div className="hidden @2xl:block">
          <RunDots task={task} />
        </div>
        <div className="@2xl:w-24">
          <StateBadge task={task} />
        </div>
        <div className="ml-auto">
          <TaskActions
            task={task}
            canManage={canManage}
            operations={operations}
            variant="row"
          />
        </div>
      </div>
    </li>
  );
}
