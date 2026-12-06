import type { TaskRunStatus, WorkbenchTask } from './api';

export type TaskGroupKey =
  'pinned' | 'today' | 'yesterday' | 'last7Days' | 'earlier';

export interface TaskGroup<T> {
  key: TaskGroupKey;
  tasks: T[];
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Group tasks by the local day they were last updated, newest first: pinned
 * tasks, then today, yesterday, the five days before, and earlier. Empty groups
 * are left out.
 */
export function groupTasks<
  T extends Pick<WorkbenchTask, 'updated_at' | 'pinned'>,
>(tasks: readonly T[], now: Date = new Date()): TaskGroup<T>[] {
  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const groups: Record<TaskGroupKey, T[]> = {
    pinned: [],
    today: [],
    yesterday: [],
    last7Days: [],
    earlier: [],
  };
  const sorted = [...tasks].sort(
    (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at),
  );
  for (const task of sorted) {
    const time = Date.parse(task.updated_at);
    const key: TaskGroupKey = task.pinned
      ? 'pinned'
      : time >= today
        ? 'today'
        : time >= today - DAY
          ? 'yesterday'
          : time >= today - 6 * DAY
            ? 'last7Days'
            : 'earlier';
    groups[key].push(task);
  }
  return (Object.keys(groups) as TaskGroupKey[]).flatMap((key) =>
    groups[key].length ? [{ key, tasks: groups[key] }] : [],
  );
}

export type TaskBadge = 'running' | 'failed' | 'stopped';

/**
 * The badge of a task row. A run this tab follows shows as running before the
 * list is reloaded; otherwise the latest run's status from the list decides.
 */
export function taskBadge(
  status: TaskRunStatus | null | undefined,
  following: boolean,
): TaskBadge | null {
  if (following || status === 'running') return 'running';
  if (status === 'failed') return 'failed';
  if (status === 'cancelled') return 'stopped';
  return null;
}
