import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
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
import { buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { backendClient } from '@/app/infra/http';
import type {
  ScheduledTask,
  ScheduledTaskRun,
} from '@/app/infra/entities/schedule';
import { serverDate } from './helpers';
import type { TaskOperations } from './TaskActions';

type Confirm =
  | { kind: 'remove' | 'archive'; task: ScheduledTask }
  | { kind: 'resume'; task: ScheduledTask; runAt: string };

/**
 * What the row and sheet actions of a schedule list do: one-click operations
 * reload the list, and archiving, deleting and resuming an expired one-off
 * task ask first in the returned dialog.
 */
export function useScheduleOperations({
  load,
  edit,
  runs,
  onRemoved,
}: {
  /** Reloads the list after an operation. */
  load: () => Promise<void>;
  edit: (task: ScheduledTask) => void;
  runs: (task: ScheduledTask) => void;
  onRemoved?: (task: ScheduledTask) => void;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  // Bumped after each operation so an open sheet reloads its runs.
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((value) => value + 1), []);

  const run = useCallback(
    async (action: () => Promise<unknown>, message: string) => {
      try {
        await action();
        toast.success(message);
      } catch (cause) {
        toast.error(
          (cause as { msg?: string }).msg || t('schedules.operationFailed'),
        );
      } finally {
        await load();
        bump();
      }
    },
    [bump, load, t],
  );

  const operations: TaskOperations = useMemo(
    () => ({
      trigger: (task) =>
        run(
          () => backendClient.triggerSchedule(task.uuid),
          t('schedules.triggered'),
        ),
      pause: (task) =>
        run(
          () => backendClient.pauseSchedule(task.uuid),
          t('schedules.paused'),
        ),
      resume: async (task) => {
        const expiredOnce =
          task.schedule_type === 'once' &&
          (serverDate(task.run_at) ?? new Date(0)) <= new Date();
        if (expiredOnce) {
          setConfirm({ kind: 'resume', task, runAt: '' });
          return;
        }
        await run(
          () => backendClient.resumeSchedule(task.uuid),
          t('schedules.resumed'),
        );
      },
      edit,
      runs,
      archive: (task) => setConfirm({ kind: 'archive', task }),
      remove: (task) => setConfirm({ kind: 'remove', task }),
      cancelRun: (task: ScheduledTask, item: ScheduledTaskRun) =>
        run(
          () => backendClient.cancelScheduleRun(task.uuid, item.uuid),
          t('schedules.cancelled'),
        ),
    }),
    [edit, run, runs, t],
  );

  async function confirmAction() {
    if (!confirm) return;
    const { task } = confirm;
    if (confirm.kind === 'resume') {
      const date = new Date(confirm.runAt);
      if (Number.isNaN(date.valueOf()) || date <= new Date()) {
        toast.error(t('schedules.invalidRunAt'));
        return;
      }
      setConfirm(null);
      await run(
        () => backendClient.resumeSchedule(task.uuid, date.toISOString()),
        t('schedules.resumed'),
      );
      return;
    }
    setConfirm(null);
    if (confirm.kind === 'archive')
      await run(
        () => backendClient.archiveSchedule(task.uuid),
        t('schedules.archived'),
      );
    else {
      onRemoved?.(task);
      await run(
        () => backendClient.deleteSchedule(task.uuid),
        t('schedules.deleted'),
      );
    }
  }

  const dialog = (
    <AlertDialog
      open={!!confirm}
      onOpenChange={(open) => !open && setConfirm(null)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {confirm &&
              t(`schedules.confirm.${confirm.kind}.title`, {
                name: confirm.task.name,
              })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {confirm && t(`schedules.confirm.${confirm.kind}.description`)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {confirm?.kind === 'resume' && (
          <Input
            type="datetime-local"
            aria-label={t('schedules.runAt')}
            value={confirm.runAt}
            onChange={(event) =>
              setConfirm({ ...confirm, runAt: event.target.value })
            }
          />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            className={cn(
              confirm?.kind === 'remove' &&
                buttonVariants({ variant: 'destructive' }),
            )}
            onClick={(event) => {
              event.preventDefault();
              void confirmAction();
            }}
          >
            {confirm && t(`schedules.confirm.${confirm.kind}.action`)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { operations, version, bump, dialog };
}
