import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { WorkspaceMembership } from '@/app/infra/entities/workspace';
import type {
  WorkbenchAdminEmployee,
  WorkbenchDepartment,
  WorkbenchRole,
} from '@/app/infra/http/BackendClient';
import { httpClient, useCurrentWorkspace } from '@/app/infra/http';
import { errorMessage } from './helpers';

/**
 * The Workspace's business people with their departments and roles, and the
 * departments and roles to choose from; null until each loads. `reload`
 * reads all three again, as after any change to one of them, and settles once
 * the people are read.
 */
export function useWorkbenchDirectory(enabled: boolean) {
  const { t } = useTranslation();
  const [employees, setEmployees] = useState<WorkbenchAdminEmployee[] | null>(
    null,
  );
  const [departments, setDepartments] = useState<WorkbenchDepartment[] | null>(
    null,
  );
  const [roles, setRoles] = useState<WorkbenchRole[] | null>(null);
  const [rolesFailed, setRolesFailed] = useState(false);
  // Only the latest employee list applies: an older one may predate a change.
  const employeesRequest = useRef(0);

  const reload = useCallback((): Promise<void> => {
    if (!enabled) return Promise.resolve();
    const request = ++employeesRequest.current;
    const employees = httpClient
      .getWorkbenchEmployees()
      .then((response) => {
        if (request === employeesRequest.current)
          setEmployees(response.employees);
      })
      .catch((error) => {
        if (request !== employeesRequest.current) return;
        setEmployees((current) => current ?? []);
        toast.error(t('employeesAdmin.loadError'), {
          description: errorMessage(error),
        });
      });
    httpClient
      .listWorkbenchDepartments()
      .then((response) => setDepartments(response.departments))
      .catch((error) => {
        setDepartments((current) => current ?? []);
        toast.error(t('employeesAdmin.departments.loadError'), {
          description: errorMessage(error),
        });
      });
    setRolesFailed(false);
    httpClient
      .listWorkbenchRoles()
      .then((response) => setRoles(response.roles))
      .catch((error) => {
        setRolesFailed(true);
        toast.error(t('employeesAdmin.roles.loadError'), {
          description: errorMessage(error),
        });
      });
    return employees;
  }, [enabled, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Shows one employee's saved change until the next reload brings the rest. */
  const updateEmployee = useCallback((employee: WorkbenchAdminEmployee) => {
    employeesRequest.current += 1;
    setEmployees(
      (current) =>
        current?.map((item) =>
          item.user_id === employee.user_id ? employee : item,
        ) ?? current,
    );
  }, []);

  return {
    employees,
    departments,
    roles,
    rolesFailed,
    reload,
    updateEmployee,
    setRoles,
  };
}

/** The Workspace's admin members; null until they load. */
export function useWorkspaceMembers(enabled: boolean) {
  const workspaceUuid = useCurrentWorkspace()?.workspace.uuid;
  const [members, setMembers] = useState<WorkspaceMembership[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    if (!enabled || !workspaceUuid) return;
    setFailed(false);
    httpClient
      .getWorkspaceMembers(workspaceUuid)
      .then((response) => setMembers(response.members))
      .catch(() => setFailed(true));
  }, [enabled, workspaceUuid]);

  useEffect(reload, [reload]);

  return { members, failed, reload };
}
