import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { detailRoute } from '@/app/home/digital-employees/model';
import {
  Info,
  KeyRound,
  ListChecks,
  MoreHorizontal,
  Power,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  WorkbenchAdminEmployee,
  WorkbenchDepartment,
  WorkbenchRole,
} from '@/app/infra/http/BackendClient';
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
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { PageSearch } from '@/components/page/page-controls';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import {
  AccountDialog,
  PasswordRevealDialog,
  type AccountAction,
  type RevealedPassword,
} from './AccountDialogs';
import { BulkAccountsDialog } from './BulkAccountsDialog';
import { NewEmployeeDialog, type NewEmployeeResult } from './NewEmployeeDialog';
import { ChecklistButton, ChecklistPopover } from './ChecklistPopover';
import type { EmployeeRef } from './EmployeeTasksSheet';
import {
  departmentError,
  errorMessage,
  formatTime,
  roleError,
} from './helpers';
import { cn } from '@/lib/utils';
import { parseUTCTimestamp } from '@/app/home/monitoring/utils/dateUtils';

// The actions column stays in view while the eight columns scroll sideways;
// on a phone its buttons show only their icons so it stays narrow. Opaque, so
// the cells passing under it do not show through; a hovered row keeps its tint.
const STICKY_ACTIONS =
  'sticky right-0 bg-background shadow-[inset_1px_0_0_var(--border)] [tr:hover>&]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--background))]';

// Select values for "no department" and, in the filter, "every department";
// department IDs are numbers, so neither collides with one.
const NO_DEPARTMENT = 'none';
const ALL_DEPARTMENTS = 'all';

function displayName(employee: WorkbenchAdminEmployee): string {
  return employee.user_name || employee.user_id;
}

function AccountBadge({ employee }: { employee: WorkbenchAdminEmployee }) {
  const { t } = useTranslation();
  if (employee.account === null) {
    return <Badge variant="outline">{t('employeesAdmin.noAccount')}</Badge>;
  }
  return employee.account.status === 'active' ? (
    <Badge>{t('employeesAdmin.active')}</Badge>
  ) : (
    <Badge variant="secondary">{t('employeesAdmin.disabledStatus')}</Badge>
  );
}

/** Every employee of the Workspace with their workbench account, roles and the digital employees those grant. */
export default function EmployeesTab({
  onViewTasks,
}: {
  onViewTasks: (employee: EmployeeRef) => void;
}) {
  const { t, i18n } = useTranslation();
  const [employees, setEmployees] = useState<WorkbenchAdminEmployee[] | null>(
    null,
  );
  const [departments, setDepartments] = useState<WorkbenchDepartment[]>([]);
  // The Workspace's roles to choose from, with the digital employees each grants;
  // null until they load.
  const [roles, setRoles] = useState<WorkbenchRole[] | null>(null);
  const [rolesFailed, setRolesFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState(ALL_DEPARTMENTS);
  const [moving, setMoving] = useState<Set<string>>(new Set());
  const [settingRoles, setSettingRoles] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<AccountAction | null>(null);
  const [revealed, setRevealed] = useState<RevealedPassword | null>(null);
  const [toggling, setToggling] = useState<WorkbenchAdminEmployee | null>(null);
  // The actions cell whose account control opened an account dialog.
  // Closing the dialog, or the generated password that follows it, returns
  // to that row's account control: "Create account", or the account menu
  // that replaces it once the account exists.
  const actionCell = useRef<HTMLElement | null>(null);
  function rememberAccountControl(control: HTMLElement | null) {
    actionCell.current = control?.closest('td') ?? null;
  }
  function returnToAccountControl(event: Event) {
    const control = actionCell.current?.querySelector<HTMLElement>(
      '[data-account-control]',
    );
    if (!control?.isConnected) return;
    event.preventDefault();
    control.focus();
  }
  const [busy, setBusy] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);

  // Only the latest employee list applies: an older one read before a later role change.
  const employeesRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++employeesRequest.current;
    httpClient
      .getWorkbenchEmployees()
      .then((res) => {
        if (request === employeesRequest.current) setEmployees(res.employees);
      })
      .catch((error) => {
        if (request !== employeesRequest.current) return;
        setEmployees([]);
        toast.error(t('employeesAdmin.loadError'), {
          description: errorMessage(error),
        });
      });
    httpClient
      .listWorkbenchDepartments()
      .then((res) => {
        setDepartments(res.departments);
        // A department deleted meanwhile no longer filters the list.
        setDepartmentFilter((current) =>
          current === ALL_DEPARTMENTS ||
          current === NO_DEPARTMENT ||
          res.departments.some(
            (department) => String(department.id) === current,
          )
            ? current
            : ALL_DEPARTMENTS,
        );
      })
      .catch((error) =>
        toast.error(t('employeesAdmin.departments.loadError'), {
          description: errorMessage(error),
        }),
      );
    setRolesFailed(false);
    httpClient
      .listWorkbenchRoles()
      .then((res) => setRoles(res.roles))
      .catch((error) => {
        setRolesFailed(true);
        toast.error(t('employeesAdmin.roles.loadError'), {
          description: errorMessage(error),
        });
      });
  }, [t]);

  useEffect(load, [load]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (employees ?? []).filter(
      (employee) =>
        (departmentFilter === ALL_DEPARTMENTS ||
          String(employee.department?.id ?? NO_DEPARTMENT) ===
            departmentFilter) &&
        (!needle ||
          employee.user_name.toLowerCase().includes(needle) ||
          employee.user_id.toLowerCase().includes(needle)),
    );
  }, [employees, query, departmentFilter]);

  async function moveEmployee(userId: string, value: string) {
    setMoving((current) => new Set(current).add(userId));
    try {
      const { department } = await httpClient.setWorkbenchEmployeeDepartment(
        userId,
        value === NO_DEPARTMENT ? null : Number(value),
      );
      setEmployees((current) =>
        (current ?? []).map((employee) =>
          employee.user_id === userId ? { ...employee, department } : employee,
        ),
      );
    } catch (error) {
      toast.error(t('employeesAdmin.departmentError'), {
        description: departmentError(error, t),
      });
    } finally {
      setMoving((current) => {
        const next = new Set(current);
        next.delete(userId);
        return next;
      });
    }
  }

  async function setEmployeeRoles(userId: string, roleIds: number[]) {
    setSettingRoles((current) => new Set(current).add(userId));
    try {
      const { roles: saved } = await httpClient.setWorkbenchEmployeeRoles(
        userId,
        roleIds,
      );
      setEmployees((current) =>
        (current ?? []).map((employee) =>
          employee.user_id === userId
            ? { ...employee, roles: saved }
            : employee,
        ),
      );
      // The roles decide which digital employees the row lists.
      load();
    } catch (error) {
      toast.error(t('employeesAdmin.employeeRolesError'), {
        description: roleError(error, t),
      });
      // A role deleted meanwhile leaves the choices stale.
      if ((error as { code?: unknown } | null)?.code === 'role_not_found')
        load();
    } finally {
      setSettingRoles((current) => {
        const next = new Set(current);
        next.delete(userId);
        return next;
      });
    }
  }

  function accountSaved(password?: string) {
    if (!action) return;
    const employee = action.employee;
    setAction(null);
    if (password) {
      setRevealed({
        name: displayName(employee),
        userId: employee.user_id,
        password,
      });
    } else {
      toast.success(
        t(
          action.kind === 'create'
            ? 'employeesAdmin.created'
            : 'employeesAdmin.passwordReset',
        ),
      );
    }
    load();
  }

  async function toggleStatus() {
    if (!toggling?.account) return;
    const status = toggling.account.status === 'active' ? 'disabled' : 'active';
    setBusy(true);
    try {
      await httpClient.setWorkbenchAccountStatus(toggling.user_id, status);
      toast.success(
        t(
          status === 'active'
            ? 'employeesAdmin.accountEnabled'
            : 'employeesAdmin.accountDisabled',
        ),
      );
      setToggling(null);
      load();
    } catch (error) {
      toast.error(t('employeesAdmin.statusError'), {
        description: errorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  }

  const disabling = toggling?.account?.status === 'active';

  // The new-employee dialog reports the account it created; reuse the one-time
  // password reveal and refresh the list.
  function newEmployeeSaved(result: NewEmployeeResult) {
    setNewOpen(false);
    if (result.password) {
      setRevealed({
        name: result.userName,
        userId: result.userId,
        password: result.password,
      });
    } else {
      toast.success(t('employeesAdmin.created'));
    }
    load();
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      <p className="text-sm text-muted-foreground">
        {t('employeesAdmin.intro')}
      </p>
      <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span>{t('employeesAdmin.openToAllNote')}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PageSearch
          className="basis-full sm:max-w-sm sm:basis-0"
          value={query}
          onChange={setQuery}
          label={t('employeesAdmin.search')}
        />
        <Select value={departmentFilter} onValueChange={setDepartmentFilter}>
          <SelectTrigger
            size="sm"
            className="w-44 rounded-lg"
            aria-label={t('employeesAdmin.departmentFilter')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_DEPARTMENTS}>
              {t('employeesAdmin.allDepartments')}
            </SelectItem>
            <SelectItem value={NO_DEPARTMENT}>
              {t('employeesAdmin.noDepartment')}
            </SelectItem>
            {departments.map((department) => (
              <SelectItem key={department.id} value={String(department.id)}>
                {department.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          className="ml-auto rounded-lg"
          onClick={() => setNewOpen(true)}
        >
          <Users />
          {t('employeesAdmin.newEmployee')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="rounded-lg"
          onClick={() => setBulkOpen(true)}
        >
          <UserPlus />
          {t('employeesAdmin.bulk.title')}
        </Button>
      </div>
      {employees === null ? (
        <EntityLoadState />
      ) : shown.length === 0 ? (
        <EmptyState
          compact
          description={t(
            employees.length === 0
              ? 'employeesAdmin.empty'
              : 'employeesAdmin.noMatch',
          )}
        />
      ) : (
        <Table containerClassName="rounded-xl border">
          <TableHeader>
            <TableRow>
              <TableHead>{t('employeesAdmin.name')}</TableHead>
              <TableHead>{t('employeesAdmin.userId')}</TableHead>
              <TableHead>{t('employeesAdmin.department')}</TableHead>
              <TableHead>{t('employeesAdmin.employeeRoles')}</TableHead>
              <TableHead>{t('employeesAdmin.account')}</TableHead>
              <TableHead>{t('employeesAdmin.bots')}</TableHead>
              <TableHead>{t('employeesAdmin.lastActive')}</TableHead>
              <TableHead className={cn('text-right', STICKY_ACTIONS)}>
                {t('employeesAdmin.actions')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((employee) => (
              <TableRow key={employee.user_id}>
                <TableCell className="font-medium">
                  {displayName(employee)}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {employee.user_id}
                </TableCell>
                <TableCell>
                  <Select
                    value={String(employee.department?.id ?? NO_DEPARTMENT)}
                    disabled={moving.has(employee.user_id)}
                    onValueChange={(value) =>
                      void moveEmployee(employee.user_id, value)
                    }
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-36"
                      aria-label={t('employeesAdmin.departmentOf', {
                        name: displayName(employee),
                      })}
                    >
                      {/* The employee row carries the name, so it shows before the departments load. */}
                      <SelectValue>
                        {employee.department?.name ??
                          t('employeesAdmin.noDepartment')}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_DEPARTMENT}>
                        {t('employeesAdmin.noDepartment')}
                      </SelectItem>
                      {departments.map((department) => (
                        <SelectItem
                          key={department.id}
                          value={String(department.id)}
                        >
                          {department.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <ChecklistPopover
                    label={t('employeesAdmin.employeeRolesOf', {
                      name: displayName(employee),
                    })}
                    trigger={
                      // The employee row carries the role names, so they show before the roles load.
                      <ChecklistButton
                        label={t('employeesAdmin.employeeRolesOf', {
                          name: displayName(employee),
                        })}
                        summary={
                          employee.roles.length === 0
                            ? t('employeesAdmin.noRoles')
                            : employee.roles.map((role) => role.name).join(', ')
                        }
                      />
                    }
                    options={(roles ?? []).map((role) => ({
                      value: String(role.id),
                      label: role.name,
                    }))}
                    selected={employee.roles.map((role) => String(role.id))}
                    disabled={settingRoles.has(employee.user_id)}
                    empty={t(
                      rolesFailed
                        ? 'employeesAdmin.roles.loadError'
                        : roles === null
                          ? 'common.loading'
                          : 'employeesAdmin.noRolesYet',
                    )}
                    onChange={(next) =>
                      void setEmployeeRoles(employee.user_id, next.map(Number))
                    }
                  />
                </TableCell>
                <TableCell>
                  <AccountBadge employee={employee} />
                </TableCell>
                <TableCell className="max-w-72 whitespace-normal">
                  {employee.bots.length === 0 ? (
                    <span className="text-muted-foreground">
                      {t('employeesAdmin.noBots')}
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {employee.bots.map((bot) => (
                        <Link
                          key={bot.uuid}
                          to={`${detailRoute(bot.uuid)}&section=access`}
                          className="text-primary hover:underline"
                        >
                          {bot.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {/* Minutes are enough here; the full time is in the title. */}
                  <span title={formatTime(employee.last_seen_at)}>
                    {employee.last_seen_at
                      ? parseUTCTimestamp(employee.last_seen_at).toLocaleString(
                          i18n.resolvedLanguage,
                          {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          },
                        )
                      : '—'}
                  </span>
                </TableCell>
                <TableCell className={STICKY_ACTIONS}>
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="max-sm:px-2"
                      onClick={() => onViewTasks(employee)}
                    >
                      <ListChecks />
                      <span className="max-sm:sr-only">
                        {t('employeesAdmin.tasks.view')}
                      </span>
                    </Button>
                    {employee.account === null ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:px-2"
                        data-account-control
                        onClick={(event) => {
                          rememberAccountControl(event.currentTarget);
                          setAction({ kind: 'create', employee });
                        }}
                      >
                        <UserPlus />
                        <span className="max-sm:sr-only">
                          {t('employeesAdmin.createAccount')}
                        </span>
                      </Button>
                    ) : (
                      <AccountMenu
                        employee={employee}
                        onReset={(origin) => {
                          rememberAccountControl(origin);
                          setAction({ kind: 'reset', employee });
                        }}
                        onToggle={(origin) => {
                          rememberAccountControl(origin);
                          setToggling(employee);
                        }}
                      />
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <AccountDialog
        action={action}
        onClose={() => setAction(null)}
        onDone={accountSaved}
        onCloseAutoFocus={returnToAccountControl}
      />
      <PasswordRevealDialog
        revealed={revealed}
        onClose={() => setRevealed(null)}
        onCloseAutoFocus={returnToAccountControl}
      />
      <BulkAccountsDialog
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onDone={load}
      />
      <NewEmployeeDialog
        open={newOpen}
        departments={departments}
        roles={roles ?? []}
        onClose={() => setNewOpen(false)}
        onDone={newEmployeeSaved}
      />
      <AlertDialog
        open={toggling !== null}
        onOpenChange={(open) => !open && !busy && setToggling(null)}
      >
        <AlertDialogContent onCloseAutoFocus={returnToAccountControl}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {toggling &&
                t(
                  disabling
                    ? 'employeesAdmin.disableTitle'
                    : 'employeesAdmin.enableTitle',
                  { name: displayName(toggling) },
                )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                disabling
                  ? 'employeesAdmin.disableDescription'
                  : 'employeesAdmin.enableDescription',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className={
                disabling
                  ? buttonVariants({ variant: 'destructive' })
                  : undefined
              }
              onClick={(event) => {
                event.preventDefault();
                void toggleStatus();
              }}
            >
              {t(
                disabling ? 'employeesAdmin.disable' : 'employeesAdmin.enable',
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Password reset and account status: occasional, so they share a menu. */
function AccountMenu({
  employee,
  onReset,
  onToggle,
}: {
  employee: WorkbenchAdminEmployee;
  onReset: (origin: HTMLButtonElement | null) => void;
  onToggle: (origin: HTMLButtonElement | null) => void;
}) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  const active = employee.account?.status === 'active';
  const label = t('employeesAdmin.moreActions', {
    name: displayName(employee),
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          size="icon"
          className="size-8"
          data-account-control
          aria-label={label}
          title={label}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onReset(trigger.current)}>
          <KeyRound />
          {t('employeesAdmin.resetPassword')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant={active ? 'destructive' : 'default'}
          onSelect={() => onToggle(trigger.current)}
        >
          <Power />
          {t(active ? 'employeesAdmin.disable' : 'employeesAdmin.enable')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
