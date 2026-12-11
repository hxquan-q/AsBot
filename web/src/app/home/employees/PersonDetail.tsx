import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  KeyRound,
  ListChecks,
  MoreHorizontal,
  Power,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { detailRoute } from '@/app/home/digital-employees/model';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  WorkbenchAdminEmployee,
  WorkbenchDepartment,
  WorkbenchRole,
} from '@/app/infra/http/BackendClient';
import EntityLoadState from '@/components/EntityLoadState';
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
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  AccountDialog,
  PasswordRevealDialog,
  type AccountAction,
  type RevealedPassword,
} from './AccountDialogs';
import {
  DetailHeader,
  DetailMissing,
  DetailSection,
  SaveActions,
  UnsavedGuard,
} from './detail';
import {
  departmentError,
  errorMessage,
  formatTime,
  roleError,
} from './helpers';
import type { EmployeeRef } from './EmployeeTasksSheet';

// The department select's value for "no department"; IDs are numbers.
const NO_DEPARTMENT = 'none';

export function displayName(employee: WorkbenchAdminEmployee): string {
  return employee.user_name || employee.user_id;
}

export function AccountBadge({
  employee,
}: {
  employee: WorkbenchAdminEmployee;
}) {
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

/** The digital employees the given roles grant, by UUID. */
function botsGrantedBy(
  roles: WorkbenchRole[],
  roleIds: number[],
): Map<string, string> {
  return new Map(
    roles
      .filter((role) => roleIds.includes(role.id))
      .flatMap((role) => role.bots.map((bot) => [bot.uuid, bot.name] as const)),
  );
}

function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * One business person: the department, edited and saved on its own; the
 * roles, which alone decide the digital employees the person may use; and those
 * digital employees as the saved roles grant them.
 */
export default function PersonDetail({
  employee,
  loaded,
  departments,
  roles,
  rolesFailed,
  backLabel,
  onBack,
  onSaved,
  onViewTasks,
}: {
  employee: WorkbenchAdminEmployee | undefined;
  /** Whether the people have loaded, so a missing person is really gone. */
  loaded: boolean;
  departments: WorkbenchDepartment[] | null;
  roles: WorkbenchRole[] | null;
  rolesFailed: boolean;
  /** Where the way back leads, as the back button names it. */
  backLabel: string;
  onBack: () => void;
  /**
   * A change was saved; `employee` is the person as saved, when known. Settles
   * once the people are read again.
   */
  onSaved: (employee?: WorkbenchAdminEmployee) => Promise<void>;
  onViewTasks: (employee: EmployeeRef) => void;
}) {
  const { t } = useTranslation();
  if (!loaded) return <EntityLoadState />;
  if (!employee)
    return (
      <DetailMissing
        backLabel={backLabel}
        onBack={onBack}
        message={t('peopleAdmin.person.notFound')}
      />
    );
  return (
    <PersonDetailContent
      key={employee.user_id}
      employee={employee}
      departments={departments}
      roles={roles}
      rolesFailed={rolesFailed}
      backLabel={backLabel}
      onBack={onBack}
      onSaved={onSaved}
      onViewTasks={onViewTasks}
    />
  );
}

function PersonDetailContent({
  employee,
  departments,
  roles,
  rolesFailed,
  backLabel,
  onBack,
  onSaved,
  onViewTasks,
}: {
  employee: WorkbenchAdminEmployee;
  departments: WorkbenchDepartment[] | null;
  roles: WorkbenchRole[] | null;
  rolesFailed: boolean;
  backLabel: string;
  onBack: () => void;
  onSaved: (employee?: WorkbenchAdminEmployee) => Promise<void>;
  onViewTasks: (employee: EmployeeRef) => void;
}) {
  const { t } = useTranslation();
  const name = displayName(employee);
  const savedDepartment = String(employee.department?.id ?? NO_DEPARTMENT);
  const savedRoleIds = employee.roles.map((role) => role.id);
  const [department, setDepartment] = useState(savedDepartment);
  const [roleIds, setRoleIds] = useState(savedRoleIds);
  const [savingDepartment, setSavingDepartment] = useState(false);
  const [savingRoles, setSavingRoles] = useState(false);
  // The saved roles' digital employees are on their way from the server.
  const [refreshing, setRefreshing] = useState(false);
  const [action, setAction] = useState<AccountAction | null>(null);
  const [revealed, setRevealed] = useState<RevealedPassword | null>(null);
  const [toggling, setToggling] = useState(false);
  const [busy, setBusy] = useState(false);
  // The account button, which becomes the account menu once an account exists.
  // The account dialogs, opened from it or from its menu, return the focus to
  // whichever of the two is there when they close.
  const accountButton = useRef<HTMLButtonElement>(null);
  function returnToAccountButton(event: Event) {
    if (!accountButton.current?.isConnected) return;
    event.preventDefault();
    accountButton.current.focus();
  }

  const departmentDirty = department !== savedDepartment;
  const rolesDirty = !sameIds(roleIds, savedRoleIds);

  const preview = useMemo(() => {
    const before = botsGrantedBy(roles ?? [], savedRoleIds);
    const after = botsGrantedBy(roles ?? [], roleIds);
    return {
      gains: [...after].filter(([uuid]) => !before.has(uuid)),
      losses: [...before].filter(([uuid]) => !after.has(uuid)),
    };
  }, [roles, roleIds, savedRoleIds]);

  async function saveDepartment() {
    setSavingDepartment(true);
    try {
      const saved = await httpClient.setWorkbenchEmployeeDepartment(
        employee.user_id,
        department === NO_DEPARTMENT ? null : Number(department),
      );
      toast.success(t('peopleAdmin.person.departmentSaved'));
      onSaved({ ...employee, department: saved.department });
    } catch (error) {
      toast.error(t('employeesAdmin.departmentError'), {
        description: departmentError(error, t),
      });
    } finally {
      setSavingDepartment(false);
    }
  }

  async function saveRoles() {
    setSavingRoles(true);
    try {
      const saved = await httpClient.setWorkbenchEmployeeRoles(
        employee.user_id,
        roleIds,
      );
      toast.success(t('peopleAdmin.person.rolesSaved'));
      // The server works out the digital employees anew; the reload brings them.
      setRefreshing(true);
      void onSaved({ ...employee, roles: saved.roles }).finally(() =>
        setRefreshing(false),
      );
    } catch (error) {
      toast.error(t('employeesAdmin.employeeRolesError'), {
        description: roleError(error, t),
      });
      // A role deleted meanwhile leaves the choices stale.
      if ((error as { code?: unknown } | null)?.code === 'role_not_found')
        onSaved();
    } finally {
      setSavingRoles(false);
    }
  }

  function accountSaved(password?: string) {
    const kind = action?.kind;
    setAction(null);
    if (password) {
      setRevealed({ name, userId: employee.user_id, password });
    } else {
      toast.success(
        t(
          kind === 'create'
            ? 'employeesAdmin.created'
            : 'employeesAdmin.passwordReset',
        ),
      );
    }
    onSaved();
  }

  const disabling = employee.account?.status === 'active';

  async function toggleStatus() {
    setBusy(true);
    try {
      await httpClient.setWorkbenchAccountStatus(
        employee.user_id,
        disabling ? 'disabled' : 'active',
      );
      toast.success(
        t(
          disabling
            ? 'employeesAdmin.accountDisabled'
            : 'employeesAdmin.accountEnabled',
        ),
      );
      setToggling(false);
      onSaved();
    } catch (error) {
      toast.error(t('employeesAdmin.statusError'), {
        description: errorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  }

  // Which saved roles grant each digital employee the person may use.
  const grantingRoles = (botUuid: string) =>
    (roles ?? [])
      .filter(
        (role) =>
          savedRoleIds.includes(role.id) &&
          role.bots.some((bot) => bot.uuid === botUuid),
      )
      .map((role) => role.name);

  return (
    <div className="flex flex-col gap-4 pb-6">
      <DetailHeader
        backLabel={backLabel}
        onBack={onBack}
        title={name}
        badges={<AccountBadge employee={employee} />}
        subtitle={
          <>
            <span className="font-mono">{employee.user_id}</span>
            {employee.last_seen_at ? (
              <span>
                {' · '}
                {t('employeesAdmin.lastActive')}{' '}
                {formatTime(employee.last_seen_at)}
              </span>
            ) : null}
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onViewTasks({
                  user_id: employee.user_id,
                  user_name: employee.user_name,
                })
              }
            >
              <ListChecks />
              {t('employeesAdmin.tasks.view')}
            </Button>
            {employee.account === null ? (
              <Button
                ref={accountButton}
                variant="outline"
                size="sm"
                onClick={() => setAction({ kind: 'create', employee })}
              >
                <UserPlus />
                {t('employeesAdmin.createAccount')}
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={accountButton}
                    variant="outline"
                    size="sm"
                    aria-label={t('employeesAdmin.moreActions', { name })}
                  >
                    <MoreHorizontal />
                    {t('peopleAdmin.person.accountActions')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={() => setAction({ kind: 'reset', employee })}
                  >
                    <KeyRound />
                    {t('employeesAdmin.resetPassword')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant={disabling ? 'destructive' : 'default'}
                    onSelect={() => setToggling(true)}
                  >
                    <Power />
                    {t(
                      disabling
                        ? 'employeesAdmin.disable'
                        : 'employeesAdmin.enable',
                    )}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <DetailSection
            title={t('peopleAdmin.person.departmentTitle')}
            description={t('peopleAdmin.person.departmentHint')}
            actions={
              <SaveActions
                dirty={departmentDirty}
                saving={savingDepartment}
                onSave={() => void saveDepartment()}
                onCancel={() => setDepartment(savedDepartment)}
              />
            }
          >
            <Select
              value={department}
              disabled={savingDepartment}
              onValueChange={setDepartment}
            >
              <SelectTrigger
                className="w-full sm:w-64"
                aria-label={t('employeesAdmin.departmentOf', { name })}
              >
                {/* The person carries the name, so it shows before the departments load. */}
                <SelectValue>
                  {department === NO_DEPARTMENT
                    ? t('peopleAdmin.departments.unassigned')
                    : ((departments ?? []).find(
                        (item) => String(item.id) === department,
                      )?.name ?? employee.department?.name)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_DEPARTMENT}>
                  {t('peopleAdmin.departments.unassigned')}
                </SelectItem>
                {(departments ?? []).map((item) => (
                  <SelectItem key={item.id} value={String(item.id)}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DetailSection>

          <DetailSection
            title={t('peopleAdmin.person.rolesTitle')}
            description={t('peopleAdmin.person.rolesHint')}
            actions={
              <SaveActions
                dirty={rolesDirty}
                saving={savingRoles}
                onSave={() => void saveRoles()}
                onCancel={() => setRoleIds(savedRoleIds)}
              />
            }
          >
            {roles === null ? (
              rolesFailed ? (
                <p className="text-sm text-muted-foreground">
                  {t('employeesAdmin.roles.loadError')}
                </p>
              ) : (
                <EntityLoadState />
              )
            ) : roles.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('peopleAdmin.person.noRolesYet')}
              </p>
            ) : (
              <div
                role="group"
                aria-label={t('employeesAdmin.employeeRolesOf', { name })}
                className="grid gap-2 sm:grid-cols-2"
              >
                {roles.map((role) => (
                  <label
                    key={role.id}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary/40 has-[[data-state=checked]]:bg-primary/5"
                  >
                    <Checkbox
                      className="mt-0.5"
                      checked={roleIds.includes(role.id)}
                      disabled={savingRoles}
                      onCheckedChange={(checked) =>
                        setRoleIds((current) =>
                          checked === true
                            ? [...current, role.id]
                            : current.filter((id) => id !== role.id),
                        )
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium [overflow-wrap:anywhere]">
                        {role.name}
                      </span>
                      <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {role.bots.length === 0
                          ? t('peopleAdmin.person.grantsNone')
                          : t('peopleAdmin.person.grants', {
                              bots: role.bots.map((bot) => bot.name).join(', '),
                            })}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {rolesDirty &&
              (preview.gains.length > 0 || preview.losses.length > 0) && (
                <div
                  role="status"
                  className="space-y-1 rounded-lg bg-muted/50 px-3 py-2 text-xs"
                >
                  {preview.gains.length > 0 && (
                    <p>
                      {t('peopleAdmin.person.gains', {
                        bots: preview.gains.map(([, bot]) => bot).join(', '),
                      })}
                    </p>
                  )}
                  {preview.losses.length > 0 && (
                    <>
                      <p>
                        {t('peopleAdmin.person.losses', {
                          bots: preview.losses.map(([, bot]) => bot).join(', '),
                        })}
                      </p>
                      <p className="text-muted-foreground">
                        {t('peopleAdmin.person.lossesHint')}
                      </p>
                    </>
                  )}
                </div>
              )}
          </DetailSection>
        </div>

        <DetailSection
          title={t('peopleAdmin.person.effectiveTitle')}
          description={t('peopleAdmin.person.effectiveHint')}
        >
          {refreshing ? (
            <EntityLoadState />
          ) : employee.bots.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('peopleAdmin.person.effectiveEmpty')}
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {employee.bots.map((bot) => {
                const from = grantingRoles(bot.uuid);
                return (
                  <li key={bot.uuid} className="px-3 py-2.5">
                    <Link
                      to={`${detailRoute(bot.uuid)}&section=access`}
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      {bot.name}
                    </Link>
                    {from.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {t('peopleAdmin.person.fromRoles', {
                          roles: from.join(', '),
                        })}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </DetailSection>
      </div>

      <UnsavedGuard dirty={departmentDirty || rolesDirty} />
      <AccountDialog
        action={action}
        onClose={() => setAction(null)}
        onDone={accountSaved}
        onCloseAutoFocus={returnToAccountButton}
      />
      <PasswordRevealDialog
        revealed={revealed}
        onClose={() => setRevealed(null)}
        onCloseAutoFocus={returnToAccountButton}
      />
      <AlertDialog
        open={toggling}
        onOpenChange={(open) => !open && !busy && setToggling(false)}
      >
        <AlertDialogContent onCloseAutoFocus={returnToAccountButton}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                disabling
                  ? 'employeesAdmin.disableTitle'
                  : 'employeesAdmin.enableTitle',
                { name },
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
