import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { WorkbenchRole } from '@/app/infra/http/BackendClient';
import BotEmployeesPanel from '@/app/home/bots/components/bot-employees/BotEmployeesPanel';
import { showBotError } from '@/app/home/bots/bot-error';
import LoadErrorState from '@/components/LoadErrorState';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SectionHeader } from '@/app/home/components/setting-row/SettingRow';
import { useCanSeeRoles } from './hooks';

/**
 * Who may use the digital employee: everyone signed in through the business
 * system, or the employees holding a role that grants it. Both apply at once;
 * the employee list below shows the result.
 */
export default function AccessTab({
  botUuid,
  access,
  canManage,
  dirty,
  onAccessChange,
}: {
  botUuid: string;
  /** The `employee_access` setting as saved; unknown without manage rights. */
  access: string | undefined;
  canManage: boolean;
  dirty: boolean;
  onAccessChange: (access: 'all' | 'assigned') => Promise<void>;
}) {
  const { t } = useTranslation();
  const canSeeRoles = useCanSeeRoles();
  const [roles, setRoles] = useState<WorkbenchRole[] | null>(null);
  const [rolesFailed, setRolesFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const roleSection = useRef<HTMLElement>(null);
  const emptyRoles = useRef<HTMLParagraphElement>(null);
  const [pendingRole, setPendingRole] = useState<number | null>(null);
  const [changingAccess, setChangingAccess] = useState(false);
  // Reloads the employee list after a grant changes.
  const [revision, setRevision] = useState(0);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!canSeeRoles || access !== 'assigned') {
      setRoles(null);
      setRolesFailed(false);
      setRetrying(false);
      return;
    }
    const controller = new AbortController();
    setRoles(null);
    setRolesFailed(false);
    httpClient.listWorkbenchRoles({ signal: controller.signal }).then(
      (response) => {
        if (controller.signal.aborted) return;
        setRoles(response.roles);
        setRetrying(false);
      },
      () => {
        if (controller.signal.aborted) return;
        setRolesFailed(true);
        setRetrying(false);
      },
    );
    return () => controller.abort();
  }, [canSeeRoles, access, attempt]);

  useLayoutEffect(() => {
    const section = roleSection.current;
    if (retrying || !section || document.activeElement !== section) return;
    const next = section.querySelector<HTMLButtonElement>('button:enabled');
    (next ?? emptyRoles.current)?.focus();
  }, [retrying]);

  async function changeAccess(next: string) {
    if (next !== 'all' && next !== 'assigned') return;
    setChangingAccess(true);
    try {
      await onAccessChange(next);
      setRevision((value) => value + 1);
    } finally {
      setChangingAccess(false);
    }
  }

  async function toggleRole(role: WorkbenchRole, granted: boolean) {
    setPendingRole(role.id);
    try {
      // The write replaces the role's whole set, so it starts from the role
      // as saved now, not as loaded: others may have changed it meanwhile.
      const { roles: latest } = await httpClient.listWorkbenchRoles();
      const current = latest.find((item) => item.id === role.id);
      setRoles(latest);
      if (!current || current.name !== role.name) {
        toast.info(t('asbot.digitalEmployees.rolesChanged'));
        setRevision((value) => value + 1);
        return;
      }
      if (current.bots.some((bot) => bot.uuid === botUuid) === granted) {
        setRevision((value) => value + 1);
        return;
      }
      const others = current.bots
        .map((bot) => bot.uuid)
        .filter((uuid) => uuid !== botUuid);
      const response = await httpClient.setWorkbenchRoleBots(
        role.id,
        granted ? [...others, botUuid] : others,
      );
      setRoles((current) =>
        (current ?? []).map((item) =>
          item.id === role.id ? response.role : item,
        ),
      );
      setRevision((value) => value + 1);
      toast.success(
        t(
          granted
            ? 'asbot.digitalEmployees.roleGranted'
            : 'asbot.digitalEmployees.roleRevoked',
          { role: role.name },
        ),
      );
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.roleUpdateFailed'), t);
    } finally {
      setPendingRole(null);
    }
  }

  return (
    <>
      <section className="space-y-3">
        <SectionHeader
          title={t('asbot.digitalEmployees.accessTitle')}
          hint={t('asbot.digitalEmployees.accessDescription')}
          action={
            canSeeRoles &&
            (dirty || changingAccess || pendingRole !== null ? (
              <div className="flex flex-wrap items-center gap-2">
                {dirty && (
                  <span className="text-xs text-muted-foreground">
                    {t('asbot.digitalEmployees.saveFirst')}
                  </span>
                )}
                <Button size="sm" variant="outline" disabled>
                  {t('bots.employees.manageRoles')}
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="outline" asChild>
                <Link to="/home/employees?tab=roles">
                  {t('bots.employees.manageRoles')}
                </Link>
              </Button>
            ))
          }
        />
        <RadioGroup
          value={access === 'assigned' ? 'assigned' : access ? 'all' : ''}
          onValueChange={(next) => void changeAccess(next)}
          disabled={!canManage || changingAccess || pendingRole !== null}
          className="grid gap-2 @md:grid-cols-2"
          aria-label={t('asbot.digitalEmployees.accessTitle')}
        >
          {(
            [
              {
                value: 'all',
                title: t('asbot.digitalEmployees.accessAll'),
                hint: t('asbot.digitalEmployees.accessAllHint'),
              },
              {
                value: 'assigned',
                title: t('asbot.digitalEmployees.accessByRole'),
                hint: t('asbot.digitalEmployees.accessByRoleHint'),
              },
            ] as const
          ).map((option) => (
            <Label
              key={option.value}
              htmlFor={`access-${option.value}`}
              className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 font-normal has-[[data-state=checked]]:border-primary/60 has-[[data-state=checked]]:bg-primary/5"
            >
              <RadioGroupItem
                id={`access-${option.value}`}
                value={option.value}
                className="mt-0.5"
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">
                  {option.title}
                </span>
                <span className="block text-xs leading-relaxed text-muted-foreground">
                  {option.hint}
                </span>
              </span>
            </Label>
          ))}
        </RadioGroup>
      </section>

      {access === 'assigned' && (
        <section
          className="space-y-3"
          ref={roleSection}
          tabIndex={-1}
          aria-label={t('asbot.digitalEmployees.grantingRoles')}
          aria-busy={canSeeRoles && roles === null && !rolesFailed}
        >
          <SectionHeader
            title={t('asbot.digitalEmployees.grantingRoles')}
            hint={t('asbot.digitalEmployees.grantingRolesHint')}
          />
          {!canSeeRoles ? (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.rolesNoPermission')}
            </p>
          ) : roles === null && (rolesFailed || retrying) ? (
            <LoadErrorState
              compact
              title={t('asbot.digitalEmployees.rolesLoadFailed')}
              busy={retrying}
              onRetry={() => {
                const section = roleSection.current;
                if (section?.contains(document.activeElement)) section.focus();
                setRetrying(true);
                setAttempt((previous) => previous + 1);
              }}
            />
          ) : roles === null ? (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Loader2
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
              {t('common.loading')}
            </p>
          ) : roles.length === 0 ? (
            <p
              ref={emptyRoles}
              tabIndex={-1}
              className="text-sm text-muted-foreground"
            >
              {t('asbot.digitalEmployees.noRoles')}
            </p>
          ) : (
            <ul
              className="grid gap-2 @md:grid-cols-2 @2xl:grid-cols-3"
              data-testid="digital-employee-roles"
            >
              {roles.map((role) => {
                const granted = role.bots.some((bot) => bot.uuid === botUuid);
                const id = `role-${role.id}`;
                return (
                  <li key={role.id}>
                    <Label
                      htmlFor={id}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2.5 font-normal"
                    >
                      <Checkbox
                        id={id}
                        checked={granted}
                        disabled={
                          !canManage || changingAccess || pendingRole !== null
                        }
                        onCheckedChange={(checked) =>
                          void toggleRole(role, checked === true)
                        }
                      />
                      <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">
                        {role.name}
                      </span>
                      {pendingRole === role.id ? (
                        <Loader2 className="size-4 animate-spin text-muted-foreground" />
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {t('bots.employees.roleMembers', {
                            count: role.members,
                          })}
                        </span>
                      )}
                    </Label>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-3">
        <SectionHeader
          title={t('asbot.digitalEmployees.employeesTitle')}
          hint={t('asbot.digitalEmployees.employeesHint')}
        />
        <BotEmployeesPanel
          key={botUuid}
          refreshRevision={revision}
          botId={botUuid}
          employeeAccess={access}
          tableOnly
          emptyText={t('asbot.digitalEmployees.employeesEmpty')}
        />
      </section>
    </>
  );
}
