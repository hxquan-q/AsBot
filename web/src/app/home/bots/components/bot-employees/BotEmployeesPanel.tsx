import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Info, Loader2 } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  BizSystemDepartment,
  BizSystemEmployee,
} from '@/app/infra/entities/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ClearableInput } from '@/components/ui/clearable-input';
import { Switch } from '@/components/ui/switch';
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
  canManage: boolean;
  /** The bot's ``employee_access`` setting; undefined when the config is not visible. */
  employeeAccess?: string;
}

/**
 * Business system users registered through any bot, and whether this bot is assigned to them
 * individually or through their department.
 */
export default function BotEmployeesPanel({
  botId,
  canManage,
  employeeAccess,
}: BotEmployeesPanelProps) {
  const { t } = useTranslation();
  const [employees, setEmployees] = useState<BizSystemEmployee[] | null>(null);
  const [departments, setDepartments] = useState<BizSystemDepartment[] | null>(
    null,
  );
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [pendingDepartments, setPendingDepartments] = useState<Set<number>>(
    new Set(),
  );

  // Kept apart from an empty list, which would read as "no departments yet".
  const [departmentsFailed, setDepartmentsFailed] = useState(false);

  const loadDepartments = useCallback(() => {
    setDepartmentsFailed(false);
    httpClient
      .getBotDepartments(botId)
      .then((res) => setDepartments(res.departments))
      .catch((error) => {
        setDepartmentsFailed(true);
        showBotError(error, t('bots.employees.departmentsLoadError'), t);
      });
  }, [botId, t]);

  const load = useCallback(() => {
    httpClient
      .getBotEmployees(botId)
      .then((res) => setEmployees(res.employees))
      .catch((error) => {
        setEmployees([]);
        showBotError(error, t('bots.employees.loadError'), t);
      });
    loadDepartments();
  }, [botId, t, loadDepartments]);

  useEffect(load, [load]);

  // The departments this bot is assigned to; their employees may use it.
  const assignedDepartments = useMemo(
    () =>
      new Set(
        (departments ?? [])
          .filter((department) => department.assigned)
          .map((department) => department.id),
      ),
    [departments],
  );

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!employees || !needle) return employees ?? [];
    return employees.filter(
      (employee) =>
        employee.user_id.toLowerCase().includes(needle) ||
        employee.user_name.toLowerCase().includes(needle),
    );
  }, [employees, query]);

  async function setAssigned(userId: string, assigned: boolean) {
    setPending((current) => new Set(current).add(userId));
    try {
      if (assigned) await httpClient.assignBotEmployee(botId, userId);
      else await httpClient.unassignBotEmployee(botId, userId);
      setEmployees((current) =>
        (current ?? []).map((employee) =>
          employee.user_id === userId ? { ...employee, assigned } : employee,
        ),
      );
    } catch (error) {
      showBotError(error, t('bots.employees.assignError'), t);
    } finally {
      setPending((current) => {
        const next = new Set(current);
        next.delete(userId);
        return next;
      });
    }
  }

  async function setDepartmentAssigned(id: number, assigned: boolean) {
    setPendingDepartments((current) => new Set(current).add(id));
    try {
      if (assigned) await httpClient.assignBotDepartment(botId, id);
      else await httpClient.unassignBotDepartment(botId, id);
      setDepartments((current) =>
        (current ?? []).map((department) =>
          department.id === id ? { ...department, assigned } : department,
        ),
      );
    } catch (error) {
      showBotError(error, t('bots.employees.assignError'), t);
    } finally {
      setPendingDepartments((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      <p className="text-sm text-muted-foreground">
        {t('bots.employees.description')}
      </p>
      {employeeAccess !== undefined && employeeAccess !== 'assigned' && (
        <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>{t('bots.employees.openToAll')}</span>
        </div>
      )}
      {(departments !== null || departmentsFailed) && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">
            {t('bots.employees.byDepartment')}
          </h3>
          {departments === null ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              {t('bots.employees.departmentsLoadError')}
              <Button variant="outline" size="sm" onClick={loadDepartments}>
                {t('common.retry')}
              </Button>
            </div>
          ) : departments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('bots.employees.noDepartments')}
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {t('bots.employees.byDepartmentHint')}
              </p>
              <div className="flex flex-wrap gap-2">
                {departments.map((department) => (
                  <label
                    key={department.id}
                    className="flex items-center gap-3 rounded-md border px-3 py-2 text-sm"
                  >
                    <span className="font-medium">{department.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {t('bots.employees.departmentMembers', {
                        count: department.employee_count,
                      })}
                    </span>
                    <Switch
                      checked={department.assigned}
                      disabled={
                        !canManage || pendingDepartments.has(department.id)
                      }
                      aria-label={t('bots.employees.assignTo', {
                        name: department.name,
                      })}
                      onCheckedChange={(checked) =>
                        setDepartmentAssigned(department.id, checked)
                      }
                    />
                  </label>
                ))}
              </div>
            </>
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
      {employees === null ? (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t(
            employees.length === 0
              ? 'bots.employees.empty'
              : 'bots.employees.noMatch',
          )}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('bots.employees.name')}</TableHead>
              <TableHead>{t('bots.employees.userId')}</TableHead>
              <TableHead>{t('bots.employees.department')}</TableHead>
              <TableHead>{t('bots.employees.lastSeen')}</TableHead>
              <TableHead>{t('bots.employees.assistant')}</TableHead>
              <TableHead className="text-right">
                {t('bots.employees.assigned')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((employee) => (
              <TableRow key={employee.user_id}>
                <TableCell className="font-medium">
                  {employee.user_name || employee.user_id}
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
                  {formatDateTime(parseUTCTimestamp(employee.last_seen_at))}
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
                <TableCell>
                  <div className="flex items-center justify-end gap-2">
                    {employee.department &&
                      assignedDepartments.has(employee.department.id) && (
                        <Badge variant="secondary">
                          {t('bots.employees.viaDepartment')}
                        </Badge>
                      )}
                    <Switch
                      checked={employee.assigned}
                      disabled={!canManage || pending.has(employee.user_id)}
                      aria-label={t('bots.employees.assignTo', {
                        name: employee.user_name || employee.user_id,
                      })}
                      onCheckedChange={(checked) =>
                        setAssigned(employee.user_id, checked)
                      }
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
