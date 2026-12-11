import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  DetailHeader,
  DetailMissing,
  DetailSection,
} from '@/app/home/employees/detail';
import type {
  WorkspaceMembership,
  WorkspaceRoleGrant,
} from '@/app/infra/entities/workspace';
import EntityLoadState from '@/components/EntityLoadState';
import { Badge } from '@/components/ui/badge';
import { PermissionModules } from './permissions';

/**
 * One fixed Workspace role: the permission points it grants, read-only, and
 * the admin members who hold it.
 */
export default function WorkspaceRoleDetail({
  role,
  grants,
  failed,
  members,
  onBack,
}: {
  role: string;
  grants: WorkspaceRoleGrant[] | null;
  failed: boolean;
  members: WorkspaceMembership[] | null;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const back = t('peopleAdmin.roles.back');
  const grant = grants?.find((item) => item.role === role);
  if (grants === null && !failed) return <EntityLoadState />;
  if (grants !== null && !grant)
    return (
      <DetailMissing
        backLabel={back}
        onBack={onBack}
        message={t('peopleAdmin.roles.notFound')}
      />
    );
  const all = grants?.find((item) => item.role === 'owner')?.permissions ?? [];
  const holders = (members ?? []).filter((member) => member.role === role);

  return (
    <div className="flex flex-col gap-4 pb-6">
      <DetailHeader
        backLabel={back}
        onBack={onBack}
        title={t(`workspace.roles.${role}`, { defaultValue: role })}
        badges={
          grant && !grant.assignable ? (
            <Badge variant="outline">
              {t('peopleAdmin.roles.notAssignable')}
            </Badge>
          ) : null
        }
        subtitle={t('peopleAdmin.roles.readOnly')}
      />
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <DetailSection title={t('peopleAdmin.roles.permissionsTitle')}>
          {grant ? (
            <PermissionModules all={all} granted={grant.permissions} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('peopleAdmin.roles.matrixUnavailable')}
            </p>
          )}
        </DetailSection>
        <DetailSection
          title={
            <span className="flex items-center gap-2">
              {t('peopleAdmin.roles.holdersTitle')}
              {members !== null && (
                <Badge variant="secondary">
                  {t('peopleAdmin.roles.holders')} {holders.length}
                </Badge>
              )}
            </span>
          }
          description={t('peopleAdmin.roles.workspaceHoldersHint')}
        >
          {members === null ? (
            <EntityLoadState />
          ) : holders.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('peopleAdmin.roles.holdersEmpty')}
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {holders.map((member) => (
                <li key={member.uuid}>
                  <Link
                    to={`/home/employees?tab=members&member=${encodeURIComponent(member.account_uuid)}`}
                    state={{ fromList: true, backTo: 'roles' }}
                    className="block px-3 py-2.5 text-sm hover:bg-muted/50"
                  >
                    <span className="block truncate font-medium">
                      {member.display_name || member.email}
                    </span>
                    {member.email !== member.display_name && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {member.email}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DetailSection>
      </div>
    </div>
  );
}
