import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Info, Loader2, ShieldCheck } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import { systemInfo, useCurrentWorkspace } from '@/app/infra/http';
import type {
  BizSystemEmployee,
  BizSystemGrantingRole,
} from '@/app/infra/entities/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ClearableInput } from '@/components/ui/clearable-input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  formatDateTime,
  parseUTCTimestamp,
} from '@/app/home/monitoring/utils/dateUtils';
import { showBotError } from '../../bot-error';

interface BotEmployeesPanelProps {
  botId: string;
  refreshRevision?: number;
  /** The bot's ``employee_access`` setting; undefined when the config is not visible. */
  employeeAccess?: string;
  /**
   * Shows only the employee table, for pages that explain access and edit the
   * granting roles themselves.
   */
  tableOnly?: boolean;
  /** Replaces the text shown when no employee is registered yet. */
  emptyText?: string;
}

/**
 * Business system users registered through any bot, and the employee roles through
 * which they may use this bot. Read-only: roles are managed on the Employees page.
 */
export default function BotEmployeesPanel({
  botId,
  employeeAccess,
  refreshRevision = 0,
  tableOnly = false,
  emptyText,
}: BotEmployeesPanelProps) {
  const { t, i18n } = useTranslation();
  const workspace = useCurrentWorkspace();
  // The Employees page, where roles are managed, needs this permission and a local deployment.
  const canManageRoles =
    (workspace?.permissions.includes('member.invite') ?? false) &&
    systemInfo.deployment_mode !== 'cloud';
  const [employees, setEmployees] = useState<BizSystemEmployee[] | null>(null);
  const [roles, setRoles] = useState<BizSystemGrantingRole[]>([]);
  const [query, setQuery] = useState('');
  // Kept apart from an empty list, which would read as "no employees yet".
  const [loadFailed, setLoadFailed] = useState(false);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoadFailed(false);
    httpClient
      .getBotEmployees(botId, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setEmployees(res.employees);
        setRoles(res.roles);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setEmployees(null);
        setLoadFailed(true);
        showBotError(error, t('bots.employees.loadError'), t);
      });
    return () => controller.abort();
  }, [botId, t, refreshRevision, attempt]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!employees || !needle) return employees ?? [];
    return employees.filter(
      (employee) =>
        employee.user_id.toLowerCase().includes(needle) ||
        employee.user_name.toLowerCase().includes(needle),
    );
  }, [employees, query]);

  if (employees === null) {
    return loadFailed ? (
      <div className="flex flex-col items-center gap-3 py-10 text-sm text-muted-foreground">
        {t('bots.employees.loadError')}
        <Button
          variant="outline"
          size="sm"
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t('common.retry')}
        </Button>
      </div>
    ) : (
      <div className="flex justify-center py-10 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      {!tableOnly && (
        <p className="text-sm text-muted-foreground">
          {t('bots.employees.description')}
        </p>
      )}
      {!tableOnly &&
        employeeAccess !== undefined &&
        employeeAccess !== 'assigned' && (
          <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>{t('bots.employees.openToAll')}</span>
          </div>
        )}
      {!tableOnly && (
        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">
              {t('bots.employees.grantingRoles')}
            </h3>
            {canManageRoles && (
              <Button variant="outline" size="sm" className="ml-auto" asChild>
                <Link to="/home/employees?tab=roles">
                  <ShieldCheck />
                  {t('bots.employees.manageRoles')}
                </Link>
              </Button>
            )}
          </div>
          {roles.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('bots.employees.noRoles')}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {roles.map((role) => (
                <li
                  key={role.id}
                  className="flex items-center gap-3 rounded-md border px-3 py-2 text-sm"
                >
                  <span className="font-medium">{role.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {t('bots.employees.roleMembers', { count: role.members })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <ClearableInput
        className="max-w-sm"
        value={query}
        placeholder={t('bots.employees.search')}
        aria-label={t('bots.employees.search')}
        onChange={(event) => setQuery(event.target.value)}
      />
      {shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {employees.length === 0
            ? (emptyText ?? t('bots.employees.empty'))
            : t('bots.employees.noMatch')}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-10 bg-card">
                {t('bots.employees.name')}
              </TableHead>
              {/* Access comes right after the name so narrow screens show it. */}
              <TableHead>
                {t(
                  employeeAccess
                    ? 'asbot.digitalEmployees.eligibility'
                    : 'bots.employees.viaRoles',
                )}
              </TableHead>
              <TableHead>{t('bots.employees.userId')}</TableHead>
              <TableHead>{t('bots.employees.department')}</TableHead>
              <TableHead>{t('bots.employees.lastSeen')}</TableHead>
              <TableHead>{t('bots.employees.assistant')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((employee) => (
              <TableRow key={employee.user_id}>
                <TableCell
                  className="sticky left-0 z-10 max-w-32 truncate bg-card font-medium"
                  title={employee.user_name || employee.user_id}
                >
                  {employee.user_name || employee.user_id}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {employeeAccess === 'all' ? (
                    <Badge variant="secondary">
                      {t('asbot.digitalEmployees.accessAll')}
                    </Badge>
                  ) : employee.roles.length === 0 ? (
                    <span className="text-muted-foreground">
                      {t(
                        employeeAccess === 'assigned'
                          ? 'asbot.digitalEmployees.noAccess'
                          : 'bots.employees.notGranted',
                      )}
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {employee.roles.map((role) => (
                        <Badge key={role.id} variant="secondary">
                          {role.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {employee.user_id}
                </TableCell>
                <TableCell
                  className={
                    employee.department ? undefined : 'text-muted-foreground'
                  }
                >
                  {employee.department?.name ??
                    t('bots.employees.noDepartment')}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {/* Minutes are enough here; the full time is in the title. */}
                  <span
                    title={formatDateTime(
                      parseUTCTimestamp(employee.last_seen_at),
                    )}
                  >
                    {parseUTCTimestamp(employee.last_seen_at).toLocaleString(
                      i18n.resolvedLanguage,
                      { dateStyle: 'short', timeStyle: 'short' },
                    )}
                  </span>
                </TableCell>
                <TableCell>
                  {employee.assistant ? (
                    <div className="flex flex-col items-start gap-1">
                      <Badge
                        variant={
                          employee.assistant.bot_enabled
                            ? 'default'
                            : 'secondary'
                        }
                      >
                        {t(
                          employee.assistant.bot_enabled
                            ? 'bots.employees.assistantEnabled'
                            : 'bots.employees.assistantDisabled',
                        )}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {t('bots.employees.monthTokens', {
                          tokens:
                            employee.assistant.month_tokens.toLocaleString(),
                        })}
                      </span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">
                      {t('bots.employees.noAssistant')}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
