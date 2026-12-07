// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/dashboard/ConversationLogsTab.tsx (the
// conversation log toolbar, its columns and the export button)
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../../workbench/third_party/staffdeck/LICENSE).
// Modified for AsBot: one row per workbench run, read from the server a page
// at a time and filtered there by time window, employee, department, bot and
// status; the task opens the read-only conversation sheet; the
// CSV is built in the browser from the same pages; the DataTable, paginator,
// row selection, feedback analysis and trace dialogs are dropped; colours come
// from the theme; texts are translated.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronsUpDown,
  Download,
  Loader2,
  Paperclip,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  WorkbenchActivity,
  WorkbenchActivityQuery,
  WorkbenchActivityStatus,
  WorkbenchAdminEmployee,
  WorkbenchDepartment,
} from '@/app/infra/http/BackendClient';
import { saveBlob } from '@/app/workbench/artifacts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { errorMessage, formatTime, toCsv } from './helpers';

type Days = WorkbenchActivityQuery['days'];

const DAYS: Days[] = [1, 7, 30, 90];
const STATUSES: WorkbenchActivityStatus[] = [
  'running',
  'completed',
  'failed',
  'cancelled',
];
// The select value of "no filter"; department IDs are numbers and the other
// values never take this one.
const ALL = 'all';
// The export reads the largest pages the server gives, and stops at the newest
// EXPORT_MAX runs.
const EXPORT_PAGE = 100;
const EXPORT_MAX = 5000;

function employeeName(item: { user_name: string | null; user_id: string }) {
  return item.user_name || item.user_id;
}

/** The employee filter: every employee of the Workspace, searchable by name or ID. */
function EmployeePicker({
  employees,
  value,
  onChange,
}: {
  employees: WorkbenchAdminEmployee[];
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const picked = employees.find((employee) => employee.user_id === value);
  const pick = (userId: string) => {
    onChange(userId);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-label={t('employeesAdmin.activity.employeeFilter')}
          className="w-48 justify-between font-normal"
        >
          <span className="truncate">
            {value === ALL
              ? t('employeesAdmin.activity.allEmployees')
              : picked
                ? employeeName(picked)
                : value}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <Command>
          <CommandInput placeholder={t('employeesAdmin.search')} />
          <CommandList className="max-h-64">
            <CommandEmpty>{t('employeesAdmin.noMatch')}</CommandEmpty>
            <CommandGroup>
              <CommandItem value={ALL} onSelect={() => pick(ALL)}>
                <Check className={cn('size-4', value !== ALL && 'opacity-0')} />
                {t('employeesAdmin.activity.allEmployees')}
              </CommandItem>
              {employees.map((employee) => (
                <CommandItem
                  key={employee.user_id}
                  // Searched by name and ID; the ID keeps the value unique.
                  value={`${employee.user_name} ${employee.user_id}`}
                  onSelect={() => pick(employee.user_id)}
                >
                  <Check
                    className={cn(
                      'size-4',
                      value !== employee.user_id && 'opacity-0',
                    )}
                  />
                  <span className="truncate">{employeeName(employee)}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {employee.user_id}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** What the employee sent: the text, then the names of the files. */
function Sent({ item }: { item: WorkbenchActivity }) {
  if (!item.text && item.attachments.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {item.text && (
        <span className="line-clamp-2 break-words" title={item.text}>
          {item.text}
        </span>
      )}
      {item.attachments.length > 0 && (
        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          <Paperclip className="size-3 shrink-0" />
          <span className="truncate" title={item.attachments.join(', ')}>
            {item.attachments.join(', ')}
          </span>
        </span>
      )}
    </div>
  );
}

/**
 * Every workbench run, newest first: who sent what to which bot in which
 * task, and how it went. Runs of deleted tasks stay listed.
 */
export default function ActivityTab({
  onViewTask,
}: {
  onViewTask: (employee: EmployeeRef) => void;
}) {
  const { t } = useTranslation();
  const { bots } = useSidebarData();
  const [days, setDays] = useState<Days>(7);
  const [employee, setEmployee] = useState(ALL);
  const [department, setDepartment] = useState(ALL);
  const [bot, setBot] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [reload, setReload] = useState(0);
  const [employees, setEmployees] = useState<WorkbenchAdminEmployee[]>([]);
  const [departments, setDepartments] = useState<WorkbenchDepartment[]>([]);
  const [items, setItems] = useState<WorkbenchActivity[] | null>(null);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Bumped for each first page asked for: a response to an older one, or a
  // later page of it, is dropped.
  const generation = useRef(0);

  const query = useMemo<WorkbenchActivityQuery>(
    () => ({
      days,
      user_id: employee === ALL ? undefined : employee,
      department_id: department === ALL ? undefined : Number(department),
      bot_uuid: bot === ALL ? undefined : bot,
      status: status === ALL ? undefined : (status as WorkbenchActivityStatus),
    }),
    [days, employee, department, bot, status],
  );

  useEffect(() => {
    httpClient
      .getWorkbenchEmployees()
      .then((res) => setEmployees(res.employees))
      .catch((error) =>
        toast.error(t('employeesAdmin.loadError'), {
          description: errorMessage(error),
        }),
      );
    httpClient
      .listWorkbenchDepartments()
      .then((res) => setDepartments(res.departments))
      .catch((error) =>
        toast.error(t('employeesAdmin.departments.loadError'), {
          description: errorMessage(error),
        }),
      );
  }, [t]);

  useEffect(() => {
    const current = ++generation.current;
    setLoading(true);
    setLoadingMore(false);
    httpClient
      .getWorkbenchActivity(query)
      .then((page) => {
        if (current !== generation.current) return;
        setItems(page.items);
        setNextBefore(page.next_before);
      })
      .catch(
        (error) =>
          current === generation.current &&
          toast.error(t('employeesAdmin.activity.loadError'), {
            description: errorMessage(error),
          }),
      )
      .finally(() => current === generation.current && setLoading(false));
  }, [query, reload, t]);

  async function loadMore() {
    if (nextBefore === null) return;
    const current = generation.current;
    setLoadingMore(true);
    try {
      const page = await httpClient.getWorkbenchActivity({
        ...query,
        before: nextBefore,
      });
      if (current !== generation.current) return;
      setItems((shown) => [...(shown ?? []), ...page.items]);
      setNextBefore(page.next_before);
    } catch (error) {
      if (current === generation.current) {
        toast.error(t('employeesAdmin.activity.loadError'), {
          description: errorMessage(error),
        });
      }
    } finally {
      if (current === generation.current) setLoadingMore(false);
    }
  }

  const statusText = (value: WorkbenchActivityStatus) =>
    t(`employeesAdmin.tasks.status.${value}`);
  const taskTitle = (item: WorkbenchActivity) =>
    item.task
      ? item.task.title || t('workbench.tasks.untitled')
      : t('employeesAdmin.activity.deletedTask');
  const feedbackText = (item: WorkbenchActivity) =>
    item.feedback === 'like'
      ? t('employeesAdmin.usage.likes')
      : item.feedback === 'dislike'
        ? t('employeesAdmin.usage.dislikes')
        : '';

  async function exportCsv() {
    setExporting(true);
    try {
      const rows: WorkbenchActivity[] = [];
      let before: number | undefined;
      let cut = false;
      for (;;) {
        const page = await httpClient.getWorkbenchActivity({
          ...query,
          before,
          limit: EXPORT_PAGE,
        });
        rows.push(...page.items);
        if (page.next_before === null) break;
        if (rows.length >= EXPORT_MAX) {
          cut = true;
          break;
        }
        before = page.next_before;
      }
      const header = [
        t('employeesAdmin.activity.time'),
        t('employeesAdmin.name'),
        t('employeesAdmin.userId'),
        t('employeesAdmin.department'),
        t('employeesAdmin.usage.bot'),
        t('employeesAdmin.activity.task'),
        t('employeesAdmin.activity.sent'),
        t('employeesAdmin.activity.attachments'),
        t('employeesAdmin.activity.status'),
        t('employeesAdmin.activity.rating'),
        t('employeesAdmin.activity.runId'),
      ];
      const csv = toCsv([
        header,
        ...rows.map((item) => [
          formatTime(item.created_at),
          item.user_name ?? '',
          item.user_id,
          item.department ?? '',
          item.bot_name ?? item.bot_uuid ?? '',
          taskTitle(item),
          item.text,
          item.attachments.join('; '),
          statusText(item.status),
          feedbackText(item),
          item.run_id,
        ]),
      ]);
      // The byte order mark tells spreadsheet programs the file is UTF-8.
      saveBlob(
        new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
        `workbench-activity-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      if (cut) {
        toast.warning(
          t('employeesAdmin.activity.exportCut', { max: EXPORT_MAX }),
        );
      } else {
        toast.success(
          t('employeesAdmin.activity.exported', { count: rows.length }),
        );
      }
    } catch (error) {
      toast.error(t('employeesAdmin.activity.exportError'), {
        description: errorMessage(error),
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      <p className="text-sm text-muted-foreground">
        {t('employeesAdmin.activity.intro')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={String(days)}
          onValueChange={(value) => value && setDays(Number(value) as Days)}
        >
          {DAYS.map((value) => (
            <ToggleGroupItem key={value} value={String(value)} className="px-3">
              {t(`employeesAdmin.activity.days${value}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <EmployeePicker
          employees={employees}
          value={employee}
          onChange={setEmployee}
        />
        <Select value={department} onValueChange={setDepartment}>
          <SelectTrigger
            className="w-40"
            aria-label={t('employeesAdmin.departmentFilter')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>
              {t('employeesAdmin.allDepartments')}
            </SelectItem>
            {departments.map((item) => (
              <SelectItem key={item.id} value={String(item.id)}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={bot} onValueChange={setBot}>
          <SelectTrigger
            className="w-44"
            aria-label={t('employeesAdmin.activity.botFilter')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>
              {t('employeesAdmin.activity.allBots')}
            </SelectItem>
            {bots.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger
            className="w-32"
            aria-label={t('employeesAdmin.activity.statusFilter')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>
              {t('employeesAdmin.activity.allStatuses')}
            </SelectItem>
            {STATUSES.map((value) => (
              <SelectItem key={value} value={value}>
                {statusText(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => setReload((value) => value + 1)}
          >
            <RefreshCw className={cn(loading && 'animate-spin')} />
            {t('employeesAdmin.activity.refresh')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={exporting || !items?.length}
            onClick={exportCsv}
          >
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            {t('employeesAdmin.activity.export')}
          </Button>
        </div>
      </div>

      {items === null ? (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t('employeesAdmin.activity.empty')}
        </p>
      ) : (
        <>
          <Table className={cn(loading && 'opacity-60')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('employeesAdmin.activity.time')}</TableHead>
                <TableHead>{t('employeesAdmin.activity.employee')}</TableHead>
                <TableHead>{t('employeesAdmin.department')}</TableHead>
                <TableHead>{t('employeesAdmin.usage.bot')}</TableHead>
                <TableHead>{t('employeesAdmin.activity.task')}</TableHead>
                <TableHead>{t('employeesAdmin.activity.sent')}</TableHead>
                <TableHead>{t('employeesAdmin.activity.status')}</TableHead>
                <TableHead>{t('employeesAdmin.activity.rating')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.run_id}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {formatTime(item.created_at)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-medium">{employeeName(item)}</span>
                      {item.user_name && (
                        <span className="text-xs text-muted-foreground">
                          {item.user_id}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{item.department ?? '—'}</TableCell>
                  <TableCell>{item.bot_name ?? '—'}</TableCell>
                  <TableCell className="max-w-48">
                    {item.task ? (
                      <button
                        type="button"
                        className="block max-w-full truncate text-left text-primary hover:underline"
                        title={taskTitle(item)}
                        onClick={() =>
                          item.task &&
                          onViewTask({
                            user_id: item.user_id,
                            user_name: item.user_name ?? '',
                            task_uuid: item.task.uuid,
                          })
                        }
                      >
                        {taskTitle(item)}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">
                        {taskTitle(item)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-80 whitespace-normal">
                    <Sent item={item} />
                  </TableCell>
                  <TableCell>
                    <Badge status={item.status}>
                      {statusText(item.status)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {item.feedback === 'like' ? (
                      <ThumbsUp
                        className="size-4 text-muted-foreground"
                        aria-label={feedbackText(item)}
                      />
                    ) : item.feedback === 'dislike' ? (
                      <ThumbsDown
                        className="size-4 text-destructive"
                        aria-label={feedbackText(item)}
                      />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {t('employeesAdmin.activity.shown', { count: items.length })}
            </span>
            {nextBefore !== null && (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingMore || loading}
                onClick={loadMore}
              >
                {loadingMore && <Loader2 className="animate-spin" />}
                {t('employeesAdmin.activity.loadMore')}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
