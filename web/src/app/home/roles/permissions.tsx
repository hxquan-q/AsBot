import { useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import { Check, Minus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { WorkspaceRoleGrant } from '@/app/infra/entities/workspace';
import { httpClient, useCurrentWorkspace } from '@/app/infra/http';
import { cn } from '@/lib/utils';

/**
 * The fixed Workspace roles and their permissions, as the server defines
 * them; `failed` when they could not be read. Nothing is fetched while
 * `enabled` is false.
 */
export function useWorkspaceRoleGrants(enabled: boolean) {
  const workspaceUuid = useCurrentWorkspace()?.workspace.uuid;
  const [state, setState] = useState<{
    grants: WorkspaceRoleGrant[] | null;
    failed: boolean;
  }>({ grants: null, failed: false });

  useEffect(() => {
    if (!enabled || !workspaceUuid) return;
    let current = true;
    httpClient
      .getWorkspaceRoles(workspaceUuid)
      .then((response) => {
        if (current) setState({ grants: response.roles, failed: false });
      })
      .catch(() => {
        if (current) setState({ grants: null, failed: true });
      });
    return () => {
      current = false;
    };
  }, [enabled, workspaceUuid]);

  return state;
}

/** The name of one permission, such as `member.view`. */
export function permissionLabel(permission: string, t: TFunction): string {
  return t(`peopleAdmin.permission.${permission}`, {
    defaultValue: permission,
  });
}

/** Permissions grouped by their module, the part before the dot, in the given order. */
export function groupByModule(permissions: string[]): [string, string[]][] {
  const modules = new Map<string, string[]>();
  for (const permission of permissions) {
    const module = permission.split('.')[0];
    modules.set(module, [...(modules.get(module) ?? []), permission]);
  }
  return [...modules];
}

/**
 * Every permission point, module by module, each marked granted or not; the
 * owner holds them all, so its list names every point there is.
 */
export function PermissionModules({
  all,
  granted,
}: {
  all: string[];
  granted: string[];
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {groupByModule(all).map(([module, permissions]) => (
        <section key={module} className="rounded-lg border p-3">
          <h3 className="mb-2 text-sm font-medium">
            {t(`peopleAdmin.module.${module}`, { defaultValue: module })}
          </h3>
          <ul className="space-y-1.5">
            {permissions.map((permission) => {
              const has = granted.includes(permission);
              return (
                <li
                  key={permission}
                  className={cn(
                    'flex items-start gap-2 text-sm',
                    !has && 'text-muted-foreground',
                  )}
                >
                  {has ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                  ) : (
                    <Minus className="mt-0.5 size-4 shrink-0" />
                  )}
                  <span className="min-w-0">
                    {permissionLabel(permission, t)}
                    <span className="sr-only">
                      {' '}
                      (
                      {t(
                        has
                          ? 'peopleAdmin.roles.granted'
                          : 'peopleAdmin.roles.notGranted',
                      )}
                      )
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
