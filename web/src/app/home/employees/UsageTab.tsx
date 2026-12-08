import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { detailRoute } from '@/app/home/digital-employees/model';
import { ListChecks, Loader2, ThumbsDown, ThumbsUp } from 'lucide-react';
import { toast } from 'sonner';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  WorkbenchEmployeeUsage,
  WorkbenchUsage,
} from '@/app/infra/http/BackendClient';
import { EmptyState } from '@/components/page/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import type { EmployeeRef } from './EmployeeTasksSheet';
import { errorMessage, formatTime } from './helpers';

type Days = 7 | 30;
type Grouping = 'employee' | 'department';

interface DepartmentUsage {
  /** The department's name; null groups the employees without one. */
  department: string | null;
  employees: number;
  tasks: number;
  runs: number;
  failed_runs: number;
  tokens: number;
  likes: number;
  dislikes: number;
}

/** The per-employee usage summed by department, busiest first like the per-employee rows. */
function byDepartment(employees: WorkbenchEmployeeUsage[]): DepartmentUsage[] {
  const groups = new Map<string | null, DepartmentUsage>();
  for (const employee of employees) {
    const group = groups.get(employee.department) ?? {
      department: employee.department,
      employees: 0,
      tasks: 0,
      runs: 0,
      failed_runs: 0,
      tokens: 0,
      likes: 0,
      dislikes: 0,
    };
    group.employees += 1;
    group.tasks += employee.tasks;
    group.runs += employee.runs;
    group.failed_runs += employee.failed_runs;
    group.tokens += employee.tokens;
    group.likes += employee.likes;
    group.dislikes += employee.dislikes;
    groups.set(employee.department, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.runs - a.runs || b.tokens - a.tokens,
  );
}

function count(value: number): string {
  return value.toLocaleString();
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-28 flex-1 flex-col gap-1 rounded-lg border px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{children}</span>
    </div>
  );
}

function Failed({ value }: { value: number }) {
  return (
    <span className={cn(value > 0 && 'text-destructive')}>{count(value)}</span>
  );
}

/** Workbench usage over the last 7 or 30 days, by employee or department and by digital employee. */
export default function UsageTab({
  onViewTasks,
}: {
  onViewTasks: (employee: EmployeeRef) => void;
}) {
  const { t } = useTranslation();
  const [days, setDays] = useState<Days>(7);
  const [usage, setUsage] = useState<WorkbenchUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [grouping, setGrouping] = useState<Grouping>('employee');
  const departments = useMemo(
    () => byDepartment(usage?.employees ?? []),
    [usage],
  );

  useEffect(() => {
    // A slower response for the previous window must not replace the current one.
    let stale = false;
    setLoading(true);
    httpClient
      .getWorkbenchUsage(days)
      .then((res) => !stale && setUsage(res))
      .catch(
        (error) =>
          !stale &&
          toast.error(t('employeesAdmin.usage.loadError'), {
            description: errorMessage(error),
          }),
      )
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [days, t]);

  const totals = usage?.totals;

  return (
    <div className="flex flex-col gap-4 pb-4">
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={String(days)}
          onValueChange={(value) => value && setDays(Number(value) as Days)}
        >
          <ToggleGroupItem value="7" className="px-3">
            {t('employeesAdmin.usage.days7')}
          </ToggleGroupItem>
          <ToggleGroupItem value="30" className="px-3">
            {t('employeesAdmin.usage.days30')}
          </ToggleGroupItem>
        </ToggleGroup>
        {loading && (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        )}
        {usage && (
          <span className="text-sm text-muted-foreground">
            {t('employeesAdmin.usage.since', {
              since: formatTime(usage.since),
            })}
          </span>
        )}
      </div>

      {totals && (
        <div className="flex flex-wrap gap-3">
          <Stat label={t('employeesAdmin.usage.employees')}>
            {count(totals.employees)}
          </Stat>
          <Stat label={t('employeesAdmin.usage.tasks')}>
            {count(totals.tasks)}
          </Stat>
          <Stat label={t('employeesAdmin.usage.runs')}>
            {count(totals.runs)}
          </Stat>
          <Stat label={t('employeesAdmin.usage.failedRuns')}>
            <Failed value={totals.failed_runs} />
          </Stat>
          <Stat label={t('employeesAdmin.usage.tokens')}>
            {count(totals.tokens)}
          </Stat>
          <Stat label={t('employeesAdmin.usage.ratings')}>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <ThumbsUp className="size-4 text-muted-foreground" />
                {count(totals.likes)}
              </span>
              <span className="flex items-center gap-1">
                <ThumbsDown className="size-4 text-muted-foreground" />
                {count(totals.dislikes)}
              </span>
            </span>
          </Stat>
        </div>
      )}

      {usage && (
        <>
          <section className="flex flex-col gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              className="self-start"
              value={grouping}
              onValueChange={(value) => value && setGrouping(value as Grouping)}
            >
              <ToggleGroupItem value="employee" className="px-3">
                {t('employeesAdmin.usage.byEmployee')}
              </ToggleGroupItem>
              <ToggleGroupItem value="department" className="px-3">
                {t('employeesAdmin.usage.byDepartment')}
              </ToggleGroupItem>
            </ToggleGroup>
            {usage.employees.length === 0 ? (
              <EmptyState
                compact
                description={t('employeesAdmin.usage.empty')}
              />
            ) : grouping === 'department' ? (
              <Table containerClassName="rounded-xl border">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('employeesAdmin.department')}</TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.employees')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.tasks')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.runs')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.failedRuns')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.tokens')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.likes')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.dislikes')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {departments.map((group) => (
                    <TableRow key={group.department ?? ''}>
                      <TableCell
                        className={cn(
                          'font-medium',
                          group.department === null && 'text-muted-foreground',
                        )}
                      >
                        {group.department ?? t('employeesAdmin.noDepartment')}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(group.employees)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(group.tasks)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(group.runs)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Failed value={group.failed_runs} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(group.tokens)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(group.likes)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(group.dislikes)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Table containerClassName="rounded-xl border">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('employeesAdmin.usage.employee')}</TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.tasks')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.runs')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.failedRuns')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.tokens')}
                    </TableHead>
                    <TableHead>{t('employeesAdmin.lastActive')}</TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.actions')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usage.employees.map((employee) => (
                    <TableRow key={employee.user_id}>
                      <TableCell>
                        <span className="font-medium">
                          {employee.user_name || employee.user_id}
                        </span>
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          {employee.user_id}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(employee.tasks)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(employee.runs)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Failed value={employee.failed_runs} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(employee.tokens)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatTime(employee.last_active_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onViewTasks(employee)}
                        >
                          <ListChecks />
                          {t('employeesAdmin.tasks.view')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">
              {t('employeesAdmin.usage.byBot')}
            </h3>
            {usage.bots.length === 0 ? (
              <EmptyState
                compact
                description={t('employeesAdmin.usage.empty')}
              />
            ) : (
              <Table containerClassName="rounded-xl border">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('employeesAdmin.usage.bot')}</TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.employees')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.runs')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.failedRuns')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.tokens')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.likes')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('employeesAdmin.usage.dislikes')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usage.bots.map((bot) => (
                    <TableRow key={bot.bot_uuid}>
                      <TableCell>
                        <Link
                          to={detailRoute(bot.bot_uuid)}
                          className="font-medium text-primary hover:underline"
                        >
                          {bot.name}
                        </Link>
                        {bot.kind === 'assistant' ? (
                          <Badge variant="secondary" className="ml-2">
                            {t('bots.employees.assistant')}
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(bot.employees)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(bot.runs)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Failed value={bot.failed_runs} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(bot.tokens)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(bot.likes)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(bot.dislikes)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
