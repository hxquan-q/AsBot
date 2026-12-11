import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronRight, Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { settingsSectionRoute } from '@/app/home/components/settings-dialog/SettingsDialog';
import {
  permissionLabel,
  PermissionModules,
} from '@/app/home/roles/permissions';
import type {
  WorkspaceMembership,
  WorkspaceRole,
  WorkspaceRoleGrant,
} from '@/app/infra/entities/workspace';
import { httpClient, useCurrentWorkspace } from '@/app/infra/http';
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { PageSearch } from '@/components/page/page-controls';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { returnKey, usePeopleAccess } from './access';
import {
  DetailHeader,
  DetailMissing,
  DetailSection,
  SaveActions,
  UnsavedGuard,
} from './detail';
import { errorMessage, formatTime } from './helpers';

function memberName(member: WorkspaceMembership): string {
  return member.display_name || member.email;
}

/** The admin members of the Workspace; a row opens the member's detail. */
export function MembersView({
  members,
  failed,
  query,
  onQueryChange,
  onRetry,
  onOpen,
}: {
  members: WorkspaceMembership[] | null;
  failed: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  onRetry: () => void;
  onOpen: (accountUuid: string) => void;
}) {
  const { t } = useTranslation();
  const access = usePeopleAccess();
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (members ?? []).filter(
      (member) =>
        !needle ||
        member.display_name.toLowerCase().includes(needle) ||
        member.email.toLowerCase().includes(needle),
    );
  }, [members, query]);

  return (
    <div className="flex min-w-0 flex-col gap-3 pb-4">
      <p className="text-sm text-muted-foreground">
        {t('peopleAdmin.members.intro')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <PageSearch
          className="basis-full sm:max-w-sm sm:basis-0"
          value={query}
          onChange={onQueryChange}
          label={t('workspace.emailPlaceholder')}
        />
        {access.inviteMembers && (
          <Button size="sm" className="ml-auto rounded-lg" asChild>
            <Link to={settingsSectionRoute('members')}>
              <UserPlus />
              {t('peopleAdmin.members.invite')}
            </Link>
          </Button>
        )}
      </div>
      {members === null && failed ? (
        <EmptyState
          compact
          failed
          description={t('peopleAdmin.members.loadError')}
          action={
            <Button variant="outline" size="sm" onClick={onRetry}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : members === null ? (
        <EntityLoadState />
      ) : shown.length === 0 ? (
        <EmptyState
          compact
          description={t(
            members.length === 0
              ? 'peopleAdmin.members.empty'
              : 'employeesAdmin.noMatch',
          )}
        />
      ) : (
        <Table containerClassName="rounded-xl border">
          <TableHeader>
            <TableRow>
              <TableHead>{t('peopleAdmin.members.name')}</TableHead>
              <TableHead>{t('peopleAdmin.members.role')}</TableHead>
              <TableHead className="max-sm:hidden">
                {t('peopleAdmin.members.joined')}
              </TableHead>
              <TableHead className="w-8">
                <span className="sr-only">{t('employeesAdmin.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((member) => (
              <TableRow
                key={member.uuid}
                className="cursor-pointer"
                onClick={() => onOpen(member.account_uuid)}
              >
                <TableCell className="max-w-72">
                  <button
                    type="button"
                    data-return-key={returnKey('member', member.account_uuid)}
                    aria-label={t('peopleAdmin.list.open', {
                      name: memberName(member),
                    })}
                    className="block max-w-full truncate rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(member.account_uuid);
                    }}
                  >
                    {memberName(member)}
                  </button>
                  {member.email !== memberName(member) && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {member.email}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">
                    {t(`workspace.roles.${member.role}`)}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground max-sm:hidden">
                  {formatTime(member.joined_at ?? member.created_at)}
                </TableCell>
                <TableCell className="w-8 text-muted-foreground">
                  <ChevronRight className="size-4" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/**
 * One admin member: the one Workspace role, which alone decides what the
 * member may do in the administration, and the permissions it carries.
 */
export function MemberDetail({
  member,
  loaded,
  grants,
  grantsFailed,
  backLabel,
  onBack,
  onSaved,
  onRemoved,
}: {
  member: WorkspaceMembership | undefined;
  loaded: boolean;
  grants: WorkspaceRoleGrant[] | null;
  grantsFailed: boolean;
  /** Where the way back leads, as the back button names it. */
  backLabel: string;
  onBack: () => void;
  onSaved: () => void;
  onRemoved: () => void;
}) {
  const { t } = useTranslation();
  if (!loaded) return <EntityLoadState />;
  if (!member)
    return (
      <DetailMissing
        backLabel={backLabel}
        onBack={onBack}
        message={t('peopleAdmin.members.notFound')}
      />
    );
  return (
    <MemberDetailContent
      key={`${member.account_uuid}/${member.role}`}
      member={member}
      grants={grants}
      grantsFailed={grantsFailed}
      backLabel={backLabel}
      onBack={onBack}
      onSaved={onSaved}
      onRemoved={onRemoved}
    />
  );
}

function MemberDetailContent({
  member,
  grants,
  grantsFailed,
  backLabel,
  onBack,
  onSaved,
  onRemoved,
}: {
  member: WorkspaceMembership;
  grants: WorkspaceRoleGrant[] | null;
  grantsFailed: boolean;
  backLabel: string;
  onBack: () => void;
  onSaved: () => void;
  onRemoved: () => void;
}) {
  const { t } = useTranslation();
  const access = usePeopleAccess();
  const workspace = useCurrentWorkspace();
  const [role, setRole] = useState<WorkspaceRole>(member.role);
  // The role as last saved here, until the reload brings the member anew.
  const [savedRole, setSavedRole] = useState<WorkspaceRole>(member.role);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = memberName(member);
  const isSelf = member.account_uuid === workspace?.membership.account_uuid;
  const isOwner = member.role === 'owner';
  const editable = access.updateMemberRoles && !isOwner;
  const dirty = role !== savedRole;

  const permissionsOf = (value: WorkspaceRole) =>
    grants?.find((grant) => grant.role === value)?.permissions ?? [];
  const all = permissionsOf('owner');
  const saved = permissionsOf(savedRole);
  const draft = permissionsOf(role);
  const gains = draft.filter((permission) => !saved.includes(permission));
  const losses = saved.filter((permission) => !draft.includes(permission));
  const choices = (grants ?? []).filter(
    (grant) => grant.assignable || grant.role === member.role,
  );

  async function save() {
    if (!workspace) return;
    setSaving(true);
    try {
      await httpClient.updateWorkspaceMemberRole(
        workspace.workspace.uuid,
        member.account_uuid,
        role,
      );
      setSavedRole(role);
      toast.success(t('workspace.memberUpdated'));
      onSaved();
    } catch (error) {
      toast.error(t('workspace.memberUpdateFailed'), {
        description: errorMessage(error),
      });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!workspace) return;
    setBusy(true);
    try {
      await httpClient.removeWorkspaceMember(
        workspace.workspace.uuid,
        member.account_uuid,
      );
      toast.success(t('workspace.memberRemoved'));
      // Drop the draft first, so leaving is not taken for discarding it.
      flushSync(() => {
        setRemoving(false);
        setRole(savedRole);
      });
      onRemoved();
    } catch (error) {
      toast.error(t('workspace.memberRemoveFailed'), {
        description: errorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-6">
      <DetailHeader
        backLabel={backLabel}
        onBack={onBack}
        title={name}
        badges={
          <>
            <Badge variant="secondary">
              {t(`workspace.roles.${member.role}`)}
            </Badge>
            {isSelf && <Badge variant="outline">{t('workspace.you')}</Badge>}
          </>
        }
        subtitle={member.email !== name ? member.email : undefined}
        actions={
          access.removeMembers &&
          !isSelf &&
          !isOwner && (
            <Button
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setRemoving(true)}
            >
              <Trash2 />
              {t('workspace.removeMember')}
            </Button>
          )
        }
      />

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <DetailSection
          title={t('peopleAdmin.members.role')}
          description={t('peopleAdmin.members.roleHint')}
          actions={
            editable && (
              <SaveActions
                dirty={dirty}
                saving={saving}
                onSave={() => void save()}
                onCancel={() => setRole(savedRole)}
              />
            )
          }
        >
          {!editable && (
            <p className="text-sm text-muted-foreground">
              {t(
                isOwner
                  ? 'peopleAdmin.members.ownerLocked'
                  : 'peopleAdmin.members.noUpdatePermission',
              )}
            </p>
          )}
          {grants === null ? (
            grantsFailed ? (
              <p className="text-sm text-muted-foreground">
                {t('peopleAdmin.roles.matrixUnavailable')}
              </p>
            ) : (
              <EntityLoadState />
            )
          ) : (
            <RadioGroup
              value={role}
              onValueChange={(value) => setRole(value as WorkspaceRole)}
              disabled={!editable || saving}
              aria-label={t('workspace.memberRole', { name })}
              className="gap-2"
            >
              {choices.map((grant) => (
                <label
                  key={grant.role}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary/40 has-[[data-state=checked]]:bg-primary/5 has-[:disabled]:cursor-default"
                >
                  <RadioGroupItem value={grant.role} />
                  <span className="min-w-0 flex-1 text-sm font-medium">
                    {t(`workspace.roles.${grant.role}`)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t('peopleAdmin.roles.permissionCount', {
                      n: grant.permissions.length,
                    })}
                  </span>
                </label>
              ))}
            </RadioGroup>
          )}
          {dirty && (gains.length > 0 || losses.length > 0) && (
            <div
              role="status"
              className="space-y-1 rounded-lg bg-muted/50 px-3 py-2 text-xs"
            >
              {gains.length > 0 && (
                <p>
                  {t('peopleAdmin.members.gains', {
                    permissions: gains
                      .map((permission) => permissionLabel(permission, t))
                      .join(', '),
                  })}
                </p>
              )}
              {losses.length > 0 && (
                <p>
                  {t('peopleAdmin.members.losses', {
                    permissions: losses
                      .map((permission) => permissionLabel(permission, t))
                      .join(', '),
                  })}
                </p>
              )}
            </div>
          )}
        </DetailSection>

        <DetailSection
          title={t('peopleAdmin.person.effectiveTitle')}
          description={t('peopleAdmin.members.permissionsHint')}
        >
          {grants === null ? (
            grantsFailed ? (
              <p className="text-sm text-muted-foreground">
                {t('peopleAdmin.roles.matrixUnavailable')}
              </p>
            ) : (
              <EntityLoadState />
            )
          ) : (
            <PermissionModules all={all} granted={saved} />
          )}
        </DetailSection>
      </div>

      <UnsavedGuard dirty={dirty} />
      <AlertDialog
        open={removing}
        onOpenChange={(open) => !open && !busy && setRemoving(false)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('peopleAdmin.members.removeTitle', { name })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('peopleAdmin.members.removeDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className={buttonVariants({ variant: 'destructive' })}
              onClick={(event) => {
                event.preventDefault();
                void remove();
              }}
            >
              {t('workspace.removeMember')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
