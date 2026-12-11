import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  returnKey,
  useListDetail,
  usePeopleAccess,
} from '@/app/home/employees/access';
import {
  useWorkbenchDirectory,
  useWorkspaceMembers,
} from '@/app/home/employees/data';
import { errorMessage } from '@/app/home/employees/helpers';
import { httpClient } from '@/app/infra/http/HttpClient';
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { PageHeader } from '@/components/page/page-header';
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
import RoleDetail, { type GrantableBot } from './RoleDetail';
import { RoleNameDialog } from './RoleNameDialog';
import WorkspaceRoleDetail from './WorkspaceRoleDetail';
import { useWorkspaceRoleGrants } from './permissions';

// Employee roles grant digital employees of this adapter only.
const BIZSYSTEM_ADAPTER = 'bizsystem';

// The URL parameters that open an employee role's or a Workspace role's detail.
const DETAIL_PARAMS = ['role', 'workspaceRole'] as const;

/** The business system digital employees a role can grant; null until they load. */
function useGrantableBots(enabled: boolean) {
  const { t } = useTranslation();
  const [bots, setBots] = useState<GrantableBot[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    httpClient
      .getBots()
      .then((response) =>
        setBots(
          response.bots
            .filter((bot) => bot.adapter === BIZSYSTEM_ADAPTER && bot.uuid)
            .map((bot) => ({ uuid: bot.uuid!, name: bot.name })),
        ),
      )
      .catch((error) => {
        setFailed(true);
        toast.error(t('employeesAdmin.roles.botsLoadError'), {
          description: errorMessage(error),
        });
      });
  }, [enabled, t]);
  return { bots, failed };
}

/**
 * Roles and permissions: the employee roles, which decide the digital
 * employees business people may use, and the fixed Workspace roles, which decide
 * what admin members may do. A role opens its detail in the URL.
 */
export default function RolesPage() {
  const { t } = useTranslation();
  const access = usePeopleAccess();
  const [searchParams] = useSearchParams();
  const roleId = access.manageEmployees ? searchParams.get('role') : null;
  const workspaceRole = access.viewMembers
    ? searchParams.get('workspaceRole')
    : null;
  const directory = useWorkbenchDirectory(access.manageEmployees);
  const grantable = useGrantableBots(access.manageEmployees);
  const members = useWorkspaceMembers(access.viewMembers);
  const grants = useWorkspaceRoleGrants(access.viewMembers);
  const [creating, setCreating] = useState(false);
  const list = useListDetail({
    params: DETAIL_PARAMS,
    detailOpen: roleId !== null || workspaceRole !== null,
    ready: !access.manageEmployees || directory.roles !== null,
  });

  if (!access.manageEmployees && !access.viewMembers) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {t('peopleAdmin.roles.noPermission')}
      </div>
    );
  }

  if (roleId !== null || workspaceRole !== null) {
    return (
      <div className="h-full min-h-0 overflow-y-auto">
        {roleId !== null ? (
          <RoleDetail
            role={directory.roles?.find((role) => String(role.id) === roleId)}
            loaded={directory.roles !== null || directory.rolesFailed}
            bots={grantable.bots}
            botsFailed={grantable.failed}
            employees={directory.employees}
            onBack={list.close}
            onChanged={(saved) => {
              if (saved)
                directory.setRoles(
                  (current) =>
                    current?.map((role) =>
                      role.id === saved.id ? saved : role,
                    ) ?? null,
                );
              directory.reload();
            }}
            onDeleted={() => {
              directory.reload();
              list.close();
            }}
          />
        ) : (
          <WorkspaceRoleDetail
            role={workspaceRole!}
            grants={grants.grants}
            failed={grants.failed}
            members={members.members}
            onBack={list.close}
          />
        )}
      </div>
    );
  }

  const holdersOf = (role: string) =>
    members.members?.filter((member) => member.role === role).length;

  // The header scrolls with the tables, so both keep the same scrollbar gutter.
  return (
    <div
      ref={list.scroller}
      className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto pb-6"
    >
      <PageHeader
        title={t('peopleAdmin.roles.title')}
        description={t('peopleAdmin.roles.description')}
        actions={
          access.manageEmployees && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus />
              {t('employeesAdmin.roles.create')}
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-6">
        {access.manageEmployees && (
          <section className="flex min-w-0 flex-col gap-2">
            <h2 className="text-sm font-semibold">
              {t('peopleAdmin.roles.businessTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('peopleAdmin.roles.businessHint')}
            </p>
            {directory.roles === null ? (
              directory.rolesFailed ? (
                <EmptyState
                  compact
                  failed
                  description={t('employeesAdmin.roles.loadError')}
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={directory.reload}
                    >
                      {t('common.retry')}
                    </Button>
                  }
                />
              ) : (
                <EntityLoadState />
              )
            ) : directory.roles.length === 0 ? (
              <EmptyState
                compact
                description={t('peopleAdmin.roles.businessEmpty')}
              />
            ) : (
              <Table containerClassName="rounded-xl border">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('employeesAdmin.roles.name')}</TableHead>
                    <TableHead className="max-md:hidden">
                      {t('peopleAdmin.roles.grantedBots')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('peopleAdmin.roles.holders')}
                    </TableHead>
                    <TableHead className="w-8">
                      <span className="sr-only">
                        {t('employeesAdmin.actions')}
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {directory.roles.map((role) => (
                    <TableRow
                      key={role.id}
                      className="cursor-pointer"
                      onClick={() => list.open('role', String(role.id))}
                    >
                      <TableCell className="max-w-56">
                        <button
                          type="button"
                          data-return-key={returnKey('role', String(role.id))}
                          aria-label={t('peopleAdmin.roles.open', {
                            name: role.name,
                          })}
                          className="block max-w-full truncate rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={(event) => {
                            event.stopPropagation();
                            list.open('role', String(role.id));
                          }}
                        >
                          {role.name}
                        </button>
                      </TableCell>
                      <TableCell className="max-w-96 truncate text-muted-foreground max-md:hidden">
                        {role.bots.length === 0
                          ? t('employeesAdmin.noBots')
                          : role.bots.map((bot) => bot.name).join(', ')}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {role.members.toLocaleString()}
                      </TableCell>
                      <TableCell className="w-8 text-muted-foreground">
                        <ChevronRight className="size-4" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        )}

        {access.viewMembers && (
          <section className="flex min-w-0 flex-col gap-2">
            <h2 className="text-sm font-semibold">
              {t('peopleAdmin.roles.workspaceTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('peopleAdmin.roles.workspaceHint')}
            </p>
            {grants.grants === null ? (
              grants.failed ? (
                <EmptyState
                  compact
                  failed
                  description={t('peopleAdmin.roles.matrixUnavailable')}
                />
              ) : (
                <EntityLoadState />
              )
            ) : (
              <Table containerClassName="rounded-xl border">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('peopleAdmin.members.role')}</TableHead>
                    <TableHead>
                      {t('peopleAdmin.roles.permissionsTitle')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('peopleAdmin.roles.holders')}
                    </TableHead>
                    <TableHead className="w-8">
                      <span className="sr-only">
                        {t('employeesAdmin.actions')}
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {grants.grants.map((grant) => (
                    <TableRow
                      key={grant.role}
                      className="cursor-pointer"
                      onClick={() => list.open('workspaceRole', grant.role)}
                    >
                      <TableCell>
                        <span className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-return-key={returnKey(
                              'workspaceRole',
                              grant.role,
                            )}
                            aria-label={t('peopleAdmin.roles.open', {
                              name: t(`workspace.roles.${grant.role}`),
                            })}
                            className="rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={(event) => {
                              event.stopPropagation();
                              list.open('workspaceRole', grant.role);
                            }}
                          >
                            {t(`workspace.roles.${grant.role}`)}
                          </button>
                          {!grant.assignable && (
                            <Badge variant="outline">
                              {t('peopleAdmin.roles.notAssignable')}
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {t('peopleAdmin.roles.permissionCount', {
                          n: grant.permissions.length,
                        })}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {holdersOf(grant.role) ?? '—'}
                      </TableCell>
                      <TableCell className="w-8 text-muted-foreground">
                        <ChevronRight className="size-4" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        )}
      </div>

      <RoleNameDialog
        action={creating ? { kind: 'create' } : null}
        onClose={() => setCreating(false)}
        onDone={(role) => {
          setCreating(false);
          if (role)
            directory.setRoles((current) => current && [...current, role]);
          directory.reload();
          // A new role grants nothing yet: choosing its digital employees comes next.
          if (role) list.open('role', String(role.id));
        }}
      />
    </div>
  );
}
