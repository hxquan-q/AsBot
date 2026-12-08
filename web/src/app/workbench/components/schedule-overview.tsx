// The schedules page's overview and run log, after the approved cobalt
// schedules draft (dev-docs/digital-employee/frontend-baseline.md, wb4): three
// summary cards over the last seven days, each an icon tile, the label, the
// figure and a sparkline, and the runs of all schedules in one table. The
// run table follows the StaffDeck "执行记录" dialog
// (https://github.com/OpenBMB/StaffDeck,
// frontend-enterprise/src/pages/dashboard/ScheduledTasksTab.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0, see
// ../third_party/staffdeck/LICENSE) as `schedule-runs.tsx` does, with the
// schedule and the digital employee as columns. The sparklines are recharts
// area charts (MIT), as the administration traffic chart, drawn in once
// unless motion is reduced.
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import {
  BarChart3Icon,
  CalendarCheckIcon,
  HistoryIcon,
  InfoIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  listScheduleRuns,
  type ScheduleRun,
  type WorkbenchSchedule,
} from '../api';
import { useWorkbench } from '../context';
import { errorText } from '../errors';
import { formatRunTime, runTone } from '../schedule-format';
import { EmployeeIcon } from './employee-icon';
import { EmptyState } from '@/components/page/empty-state';
import { scheduleMatches, scheduleTitle } from './schedule-list';
import { StatusBadge } from './status-badge';

const DAYS = 7;
// Runs that ended; a completed one ran on time, the others missed or broke.
const ENDED = new Set([
  'completed',
  'failed',
  'skipped',
  'interrupted',
  'misfired',
]);
// Runs the employee should look at.
const PROBLEMS = new Set(['failed', 'interrupted', 'misfired']);

export interface ScheduleRunEntry extends ScheduleRun {
  schedule_uuid: string;
}

export type AllRuns =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; runs: ScheduleRunEntry[] };

function runTime(run: ScheduleRun): number {
  const iso = run.scheduled_for ?? run.started_at;
  return iso ? new Date(iso).getTime() : 0;
}

/** The last runs of every schedule (the server keeps 20 each), newest first. */
export function useAllScheduleRuns(
  schedules: WorkbenchSchedule[] | null,
): AllRuns {
  const key = schedules?.map((schedule) => schedule.uuid).join(',') ?? null;
  const [loaded, setLoaded] = useState<{ key: string; runs: AllRuns }>();
  useEffect(() => {
    if (key === null) return;
    let live = true;
    const uuids = key ? key.split(',') : [];
    Promise.all(
      uuids.map((uuid) =>
        listScheduleRuns(uuid).then((runs) =>
          runs.map((run) => ({ ...run, schedule_uuid: uuid })),
        ),
      ),
    ).then(
      (lists) =>
        live &&
        setLoaded({
          key,
          runs: {
            status: 'ready',
            runs: lists.flat().sort((a, b) => runTime(b) - runTime(a)),
          },
        }),
      () => live && setLoaded({ key, runs: { status: 'failed' } }),
    );
    return () => {
      live = false;
    };
  }, [key]);
  return loaded && loaded.key === key ? loaded.runs : { status: 'loading' };
}

interface DayStats {
  runs: number;
  ended: number;
  completed: number;
  problems: number;
}

/** A day without a value keeps the one before it (the first known before that). */
function carryOver(values: (number | null)[]): (number | null)[] {
  const first = values.find((value) => value !== null) ?? null;
  let last = first;
  return values.map((value) => (value === null ? last : (last = value)));
}

/** The overview's figures over the last seven local days, today included. */
export function scheduleStats(
  schedules: WorkbenchSchedule[],
  runs: ScheduleRunEntry[],
  now = new Date(),
) {
  const days = Array.from({ length: DAYS }, (_, index) =>
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - (DAYS - 1 - index),
    ).getTime(),
  );
  const perDay: DayStats[] = days.map(() => ({
    runs: 0,
    ended: 0,
    completed: 0,
    problems: 0,
  }));
  for (const run of runs) {
    const time = runTime(run);
    if (!time) continue;
    const date = new Date(time);
    const at = days.indexOf(
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(),
    );
    if (at < 0) continue;
    const day = perDay[at];
    day.runs += 1;
    if (ENDED.has(run.status)) day.ended += 1;
    if (run.status === 'completed') day.completed += 1;
    if (PROBLEMS.has(run.status)) day.problems += 1;
  }
  const ended = perDay.reduce((sum, day) => sum + day.ended, 0);
  const completed = perDay.reduce((sum, day) => sum + day.completed, 0);
  return {
    active: schedules.filter((schedule) => schedule.status === 'active').length,
    onTimeRate: ended ? completed / ended : null,
    problems: perDay.reduce((sum, day) => sum + day.problems, 0),
    series: {
      runs: perDay.map((day) => day.runs),
      onTime: carryOver(
        perDay.map((day) => (day.ended ? day.completed / day.ended : null)),
      ),
      problems: perDay.map((day) => day.problems),
    },
  };
}

const TONES = {
  cobalt: {
    tile: 'bg-accent text-primary',
    value: 'text-primary',
    stroke: 'var(--chart-1)',
  },
  sky: {
    tile: 'bg-chart-2/10 text-chart-2',
    value: 'text-chart-2',
    stroke: 'var(--chart-2)',
  },
  amber: {
    tile: 'bg-chart-4/12 text-chart-4',
    value: 'text-chart-4',
    stroke: 'var(--chart-4)',
  },
} as const;

function Sparkline({
  values,
  tone,
}: {
  values: (number | null)[];
  tone: keyof typeof TONES;
}) {
  const data = values.map((value, index) => ({ index, value }));
  const fill = `workbench-spark-${tone}`;
  // The line draws in once (recharts eases it out), unless motion is reduced.
  const [animate] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  return (
    <div aria-hidden="true" className="h-8 w-full sm:h-11">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 4, right: 2, bottom: 0, left: 2 }}
        >
          <defs>
            <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={TONES[tone].stroke}
                stopOpacity={0.22}
              />
              <stop
                offset="100%"
                stopColor={TONES[tone].stroke}
                stopOpacity={0}
              />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={TONES[tone].stroke}
            strokeWidth={2}
            fill={`url(#${fill})`}
            dot={false}
            connectNulls
            isAnimationActive={animate}
            animationDuration={700}
            animationEasing="ease-out"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  hint,
  value,
  values,
  tone,
  testId,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  hint: string;
  value: string;
  values: (number | null)[];
  tone: keyof typeof TONES;
  testId: string;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-testid={testId}
      className="bg-card border-border shadow-card relative flex min-w-0 flex-col gap-1.5 rounded-2xl border px-3 pt-3 pb-1.5 sm:gap-2 sm:px-4 sm:pt-4 sm:pb-2"
    >
      {/* How the figure is counted, on hover, focus or a tap. */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-testid={`${testId}-hint`}
            aria-label={t('workbench.schedules.kpiAbout', { label })}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute end-1 top-1 grid size-7 place-items-center rounded-lg transition-colors duration-150 ease-standard outline-none focus-visible:ring-2 sm:end-2 sm:top-2"
          >
            <InfoIcon className="size-3.5" aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-64 text-pretty">
          {hint}
        </TooltipContent>
      </Tooltip>
      <div className="flex min-w-0 items-center gap-3 pe-5">
        <span
          aria-hidden="true"
          className={cn(
            'hidden size-11 shrink-0 place-items-center rounded-xl sm:grid',
            TONES[tone].tile,
          )}
        >
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="text-muted-foreground line-clamp-2 text-xs leading-4 sm:truncate sm:text-sm sm:leading-5">
            {label}
          </span>
          <span
            className={cn(
              'text-xl leading-tight font-bold tracking-tight tabular-nums sm:text-title',
              TONES[tone].value,
            )}
          >
            {value}
          </span>
        </div>
      </div>
      <Sparkline values={values} tone={tone} />
    </div>
  );
}

/** The three summary cards over the schedules and their runs of the last seven days. */
export function ScheduleKpis({
  schedules,
  runs,
}: {
  schedules: WorkbenchSchedule[] | null;
  runs: AllRuns;
}) {
  const { t, i18n } = useTranslation();
  const stats = useMemo(
    () =>
      scheduleStats(schedules ?? [], runs.status === 'ready' ? runs.runs : []),
    [schedules, runs],
  );
  const known = schedules !== null && runs.status === 'ready';
  const percent = new Intl.NumberFormat(i18n.language, {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  return (
    <div
      data-testid="workbench-schedule-kpis"
      className="grid grid-cols-3 gap-2 sm:gap-4"
    >
      <KpiCard
        testId="workbench-schedule-kpi-active"
        icon={CalendarCheckIcon}
        tone="cobalt"
        label={t('workbench.schedules.kpi.active')}
        hint={t('workbench.schedules.kpi.activeHint')}
        value={schedules === null ? '–' : String(stats.active)}
        values={stats.series.runs}
      />
      <KpiCard
        testId="workbench-schedule-kpi-on-time"
        icon={BarChart3Icon}
        tone="sky"
        label={t('workbench.schedules.kpi.onTime')}
        hint={t('workbench.schedules.kpi.onTimeHint')}
        value={
          known && stats.onTimeRate !== null
            ? percent.format(stats.onTimeRate)
            : '–'
        }
        values={stats.series.onTime}
      />
      <KpiCard
        testId="workbench-schedule-kpi-review"
        icon={TriangleAlertIcon}
        tone="amber"
        label={t('workbench.schedules.kpi.review')}
        hint={t('workbench.schedules.kpi.reviewHint')}
        value={known ? String(stats.problems) : '–'}
        values={stats.series.problems}
      />
    </div>
  );
}

const CELL_CLASS =
  'border-border px-3 py-2.5 align-middle max-sm:p-0 sm:border-b';
const HEAD_CLASS =
  'border-border text-muted-foreground border-b px-3 py-2 text-left text-xs font-medium whitespace-nowrap';

/**
 * The runs of every schedule matching `search`, newest first, in one table.
 * On a phone each run is a two-line row instead: the plan and its status,
 * then the digital employee and the planned time, and the reason under them
 * when there is one; the finish time is left to the run's task.
 */
export function ScheduleRunLog({
  schedules,
  runs,
  search,
}: {
  schedules: WorkbenchSchedule[] | null;
  runs: AllRuns;
  search: string;
}) {
  const { t, i18n } = useTranslation();
  const { bots, tasks } = useWorkbench();
  const byUuid = useMemo(
    () => new Map(schedules?.map((schedule) => [schedule.uuid, schedule])),
    [schedules],
  );

  if (runs.status === 'loading')
    return (
      <div
        role="status"
        aria-label={t('workbench.schedules.runsLoading')}
        className="border-border bg-card flex flex-col gap-3 rounded-2xl border p-4"
      >
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-9 rounded-xl" />
        ))}
      </div>
    );
  if (runs.status === 'failed')
    return (
      <EmptyState
        failed
        icon={TriangleAlertIcon}
        title={t('workbench.schedules.runsFailed')}
      />
    );
  const shown = runs.runs.filter((run) => {
    const schedule = byUuid.get(run.schedule_uuid);
    return (
      schedule &&
      (!search.trim() || scheduleMatches(schedule, search, tasks, bots))
    );
  });
  if (!shown.length)
    return (
      <EmptyState
        testId="workbench-schedule-log-empty"
        icon={HistoryIcon}
        title={t('workbench.schedules.noRuns')}
        description={t('workbench.empty.runsHint')}
      />
    );
  return (
    <div className="border-border bg-card relative overflow-x-auto rounded-2xl border">
      <table
        data-testid="workbench-schedule-log"
        className="w-full border-collapse text-sm max-sm:block"
      >
        <thead className="bg-muted/60 max-sm:hidden">
          <tr>
            <th scope="col" className={HEAD_CLASS}>
              {t('workbench.schedules.plan')}
            </th>
            <th scope="col" className={HEAD_CLASS}>
              {t('workbench.schedules.bot')}
            </th>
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
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {shown.map((run) => {
            const schedule = byUuid.get(run.schedule_uuid)!;
            const bot = bots?.find((item) => item.uuid === schedule.bot_uuid);
            const { title } = scheduleTitle(
              schedule,
              tasks?.find((task) => task.uuid === schedule.task_uuid)?.title,
            );
            const time = (iso: string | null) =>
              iso ? formatRunTime(iso, i18n.language, schedule.timezone) : '—';
            return (
              <tr
                key={run.uuid}
                data-testid="workbench-schedule-log-run"
                data-status={run.status}
                className="hover:bg-muted/40 max-sm:border-border [&:last-child>td]:border-b-0 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1.5 max-sm:border-b max-sm:px-4 max-sm:py-3 max-sm:last:border-b-0"
              >
                <td
                  className={`${CELL_CLASS} max-w-64 max-sm:col-start-1 max-sm:row-start-1 max-sm:max-w-none max-sm:min-w-0`}
                >
                  <Link
                    to={`/workbench/tasks/${schedule.task_uuid}`}
                    className="block truncate font-medium hover:underline"
                  >
                    {title}
                  </Link>
                </td>
                <td
                  className={`${CELL_CLASS} max-sm:text-muted-foreground max-sm:col-start-1 max-sm:row-start-2 max-sm:min-w-0 max-sm:text-xs`}
                >
                  <span className="flex min-w-0 items-center gap-2 whitespace-nowrap">
                    <EmployeeIcon
                      bot={bot}
                      size="sm"
                      className="max-sm:size-5"
                    />
                    <span className="truncate">
                      {bot?.name ?? t('workbench.schedules.unknownBot')}
                    </span>
                  </span>
                </td>
                <td
                  className={`${CELL_CLASS} max-sm:text-muted-foreground whitespace-nowrap tabular-nums max-sm:col-start-2 max-sm:row-start-2 max-sm:justify-self-end max-sm:text-xs`}
                >
                  <span className="sm:hidden">
                    {t('workbench.schedules.plannedAt')}{' '}
                  </span>
                  {time(run.scheduled_for ?? run.started_at)}
                </td>
                <td
                  className={`${CELL_CLASS} max-sm:col-start-2 max-sm:row-start-1 max-sm:justify-self-end`}
                >
                  <StatusBadge tone={runTone(run.status)}>
                    {t(`workbench.schedules.runStatuses.${run.status}`, {
                      defaultValue: run.status,
                    })}
                  </StatusBadge>
                </td>
                <td
                  className={`${CELL_CLASS} whitespace-nowrap tabular-nums max-sm:hidden`}
                >
                  {time(run.finished_at)}
                </td>
                <td
                  className={cn(
                    CELL_CLASS,
                    'text-muted-foreground min-w-40 text-xs max-sm:col-span-2 max-sm:row-start-3 max-sm:min-w-0',
                    !run.status_reason && 'max-sm:hidden',
                  )}
                >
                  {run.status_reason ? errorText(t, run.status_reason) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
