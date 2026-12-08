// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/dashboard/ScheduledTasksTab.tsx (the
// "执行记录" dialog and its run columns)
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: the last 20 runs of one schedule in a plain table
// (planned time, status, finish time, reason), each linking to the task the
// schedule sends its instruction to; reasons are codes shown through the
// workbench error texts, never error text from the server; the DataTable,
// paginator, result summaries and session ids are dropped; colours come from
// the theme; texts are translated.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { HistoryIcon, ListIcon, Loader2Icon } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  listScheduleRuns,
  type ScheduleRun,
  type WorkbenchSchedule,
} from '../api';
import { errorText, failureText } from '../errors';
import { formatRunTime, runTone } from '../schedule-format';
import { EmptyState } from '@/components/page/empty-state';
import { StatusBadge } from './status-badge';

type Runs =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; runs: ScheduleRun[] };

function useScheduleRuns(scheduleUuid: string): Runs {
  const [runs, setRuns] = useState<Runs>({ status: 'loading' });
  useEffect(() => {
    let current = true;
    listScheduleRuns(scheduleUuid).then(
      (list) => current && setRuns({ status: 'ready', runs: list }),
      (error: unknown) => current && setRuns({ status: 'failed', error }),
    );
    return () => {
      current = false;
    };
  }, [scheduleUuid]);
  return runs;
}

const CELL_CLASS = 'border-border border-b px-3 py-2 align-top';
const HEAD_CLASS =
  'border-border text-muted-foreground border-b px-3 py-2 text-left text-xs font-medium whitespace-nowrap';

function RunTable({ schedule }: { schedule: WorkbenchSchedule }) {
  const { t, i18n } = useTranslation();
  const runs = useScheduleRuns(schedule.uuid);
  const time = (iso: string | null) =>
    iso ? formatRunTime(iso, i18n.language, schedule.timezone) : '—';

  if (runs.status === 'loading')
    return (
      <p
        role="status"
        className="text-muted-foreground flex items-center justify-center gap-2 py-10 text-sm"
      >
        <Loader2Icon
          className="size-4 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        {t('workbench.schedules.runsLoading')}
      </p>
    );
  if (runs.status === 'failed')
    return (
      <p role="alert" className="text-destructive py-10 text-center text-sm">
        {failureText(t, runs.error)}
      </p>
    );
  if (!runs.runs.length)
    return (
      <EmptyState
        compact
        testId="workbench-schedule-runs-empty"
        icon={HistoryIcon}
        title={t('workbench.schedules.noRuns')}
        description={t('workbench.empty.runsHint')}
      />
    );
  return (
    <div className="border-border relative overflow-x-auto rounded-xl border">
      <table
        data-testid="workbench-schedule-runs"
        className="w-full border-collapse text-sm"
      >
        <thead className="bg-muted/60">
          <tr>
            <th scope="col" className={HEAD_CLASS}>
              {t('workbench.schedules.plannedAt')}
            </th>
            <th scope="col" className={HEAD_CLASS}>
              {t('workbench.schedules.runStatus')}
            </th>
            <th scope="col" className={HEAD_CLASS}>
              {t('workbench.schedules.finishedAt')}
            </th>
            <th scope="col" className={HEAD_CLASS}>
              {t('workbench.schedules.reason')}
            </th>
            <th scope="col" className={HEAD_CLASS}>
              <span className="sr-only">
                {t('workbench.schedules.openTask')}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.runs.map((run) => (
            <tr
              key={run.uuid}
              data-testid="workbench-schedule-run"
              data-status={run.status}
              className="even:bg-muted/30 [&:last-child>td]:border-b-0"
            >
              <td className={`${CELL_CLASS} whitespace-nowrap tabular-nums`}>
                {time(run.scheduled_for ?? run.started_at)}
              </td>
              <td className={CELL_CLASS}>
                <StatusBadge tone={runTone(run.status)}>
                  {t(`workbench.schedules.runStatuses.${run.status}`, {
                    defaultValue: run.status,
                  })}
                </StatusBadge>
              </td>
              <td className={`${CELL_CLASS} whitespace-nowrap tabular-nums`}>
                {time(run.finished_at)}
              </td>
              <td
                className={`${CELL_CLASS} text-muted-foreground min-w-40 text-xs`}
              >
                {run.status_reason ? errorText(t, run.status_reason) : '—'}
              </td>
              <td className={`${CELL_CLASS} text-right whitespace-nowrap`}>
                <Link
                  to={`/workbench/tasks/${schedule.task_uuid}`}
                  data-testid="workbench-schedule-run-task"
                  className="text-primary text-xs hover:underline"
                >
                  {t('workbench.schedules.viewTask')}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The recent runs of a schedule; closed while `schedule` is null. */
export function ScheduleRuns({
  schedule,
  onClose,
}: {
  schedule: WorkbenchSchedule | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Keep the table while the dialog animates closed.
  const [shown, setShown] = useState(schedule);
  if (schedule && schedule !== shown) setShown(schedule);
  return (
    <Dialog
      open={schedule !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent
        data-testid="workbench-schedule-runs-dialog"
        className="flex max-h-[calc(100dvh-4rem)] flex-col gap-4 overflow-hidden rounded-2xl sm:max-w-3xl"
      >
        <div className="grid gap-1.5 pr-8">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ListIcon
              className="text-muted-foreground size-4"
              aria-hidden="true"
            />
            {t('workbench.schedules.runs')}
          </DialogTitle>
          <DialogDescription className="truncate" title={shown?.instruction}>
            {shown?.instruction}
          </DialogDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {shown ? <RunTable key={shown.uuid} schedule={shown} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
