import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Copy, Loader2, Trash2, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@/components/ui/item';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type {
  WorkspaceInvitation,
  WorkspaceMembership,
  WorkspaceRole,
} from '@/app/infra/entities/workspace';
import { backendClient, systemInfo } from '@/app/infra/http';
import {
  PanelBody,
  SettingsGroup,
} from '@/app/home/components/settings-dialog/panel-layout';
import { useWorkspaceInfo } from './WorkspaceSettingsPanel';

const ASSIGNABLE_ROLES: Exclude<WorkspaceRole, 'owner'>[] = [
  'admin',
  'developer',
  'operator',
  'viewer',
];

/**
 * Invitations to the Workspace and how many members it has. A member's role
 * changes, and a member leaves, in Members and people.
 */
export default function WorkspaceMembersPanel({
  active,
  onLeave,
}: {
  active: boolean;
  /** Closes the settings dialog when the link to Members and people is followed. */
  onLeave?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const {
    workspaceInfo,
    reload,
    isCloudProjection,
    permissions,
    openPlans,
    plansDialog,
  } = useWorkspaceInfo(active);
  const [members, setMembers] = useState<WorkspaceMembership[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] =
    useState<Exclude<WorkspaceRole, 'owner'>>('viewer');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [oneTimeInviteLink, setOneTimeInviteLink] = useState<string | null>(
    null,
  );

  const canViewMembers = permissions.has('member.view');
  const canInvite = permissions.has('member.invite');
  // Cloud plans cap members; pending invitations reserve seats too, matching
  // the backend check. Self-hosted workspaces report no member limit.
  const maxMembers = isCloudProjection
    ? (workspaceInfo?.limitation?.max_members ?? -1)
    : -1;
  const memberLimitReached =
    canViewMembers &&
    maxMembers >= 0 &&
    members.length + invitations.length >= maxMembers;

  const loadMembers = useCallback(async () => {
    const current = await reload();
    const [memberResponse, invitationResponse] = await Promise.all([
      current.permissions.includes('member.view')
        ? backendClient.getWorkspaceMembers(current.workspace.uuid)
        : Promise.resolve({ members: [] }),
      current.permissions.includes('member.invite')
        ? backendClient.getWorkspaceInvitations(current.workspace.uuid)
        : Promise.resolve({ invitations: [] }),
    ]);
    setMembers(memberResponse.members);
    setInvitations(invitationResponse.invitations);
    setLoaded(true);
  }, [reload]);

  useEffect(() => {
    if (active)
      void loadMembers().catch(() => toast.error(t('workspace.loadFailed')));
  }, [active, loadMembers, t]);

  async function createInvitation() {
    if (!workspaceInfo || !inviteEmail.trim()) return;
    setInviteLoading(true);
    try {
      const response = await backendClient.createWorkspaceInvitation(
        workspaceInfo.workspace.uuid,
        inviteEmail.trim(),
        inviteRole,
      );
      setOneTimeInviteLink(response.link);
      setInviteEmail('');
      await loadMembers();
      toast.success(t(`workspace.delivery.${response.delivery.status}`));
    } catch (error) {
      if ((error as { code?: unknown })?.code === 'member_limit_reached') {
        toast.error(t('workspace.memberLimitReachedToast'));
        await loadMembers();
      } else {
        toast.error(t('workspace.invitationCreateFailed'));
      }
    } finally {
      setInviteLoading(false);
    }
  }

  async function copyInvitationLink() {
    if (!oneTimeInviteLink) return;
    await navigator.clipboard.writeText(oneTimeInviteLink);
    toast.success(t('workspace.invitationCopied'));
  }

  async function revokeInvitation(invitation: WorkspaceInvitation) {
    if (!workspaceInfo) return;
    try {
      await backendClient.revokeWorkspaceInvitation(
        workspaceInfo.workspace.uuid,
        invitation.uuid,
      );
      await loadMembers();
      toast.success(t('workspace.invitationRevoked'));
    } catch {
      toast.error(t('workspace.invitationRevokeFailed'));
    }
  }

  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="size-6 animate-spin" />
      </div>
    );
  }

  return (
    <>
      <PanelBody className="space-y-6">
        {canInvite && (
          <SettingsGroup
            title={t('workspace.inviteMember')}
            description={t('workspace.inviteDescription')}
          >
            <div className="space-y-3 p-4">
              {memberLimitReached && (
                <div
                  role="status"
                  data-testid="workspace-member-limit-cta"
                  className="flex flex-col gap-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 sm:flex-row sm:items-center"
                >
                  <p className="flex-1 text-xs text-muted-foreground">
                    {t('workspace.memberLimitReached', { max: maxMembers })}
                  </p>
                  <Button size="sm" className="shrink-0" onClick={openPlans}>
                    {t('workspace.upgradePlan')}
                    <ArrowRight className="size-3.5" />
                  </Button>
                </div>
              )}
              {systemInfo?.edition === 'cloud' &&
                !isCloudProjection &&
                systemInfo.cloud_service_url && (
                  <div className="flex flex-col gap-2 rounded-md bg-muted/50 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-muted-foreground">
                      {t('workspace.dedicatedSpaceMembersHint')}
                    </p>
                    <Button size="sm" variant="outline" asChild>
                      <a
                        href={`${systemInfo.cloud_service_url.replace(/\/+$/, '')}/cloud`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t('workspace.manageOnSpace')}
                        <ArrowRight className="size-3.5" />
                      </a>
                    </Button>
                  </div>
                )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void createInvitation();
                  }}
                  placeholder={t('workspace.emailPlaceholder')}
                  aria-label={t('workspace.emailPlaceholder')}
                  className="flex-1"
                  disabled={memberLimitReached}
                />
                <Select
                  disabled={memberLimitReached}
                  value={inviteRole}
                  onValueChange={(value) =>
                    setInviteRole(value as Exclude<WorkspaceRole, 'owner'>)
                  }
                >
                  <SelectTrigger
                    className="w-full sm:w-32"
                    aria-label={t('workspace.inviteRole')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ASSIGNABLE_ROLES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {t(`workspace.roles.${role}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  onClick={createInvitation}
                  disabled={
                    memberLimitReached || inviteLoading || !inviteEmail.trim()
                  }
                >
                  {inviteLoading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <UserPlus className="size-4" />
                  )}
                  {t('workspace.createInvitation')}
                </Button>
              </div>
              {oneTimeInviteLink && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                  <p className="mb-2 text-xs text-muted-foreground">
                    {t('workspace.oneTimeLinkWarning')}
                  </p>
                  <div className="flex gap-2">
                    <Input value={oneTimeInviteLink} readOnly />
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={copyInvitationLink}
                      aria-label={t('workspace.copyInvitation')}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </SettingsGroup>
        )}

        {canViewMembers && (
          <SettingsGroup
            title={t('workspace.members')}
            actions={
              <span className="text-xs text-muted-foreground">
                {maxMembers >= 0
                  ? t('workspaceSettings.seats', {
                      used: members.length + invitations.length,
                      max: maxMembers,
                    })
                  : t('workspaceSettings.memberCount', {
                      count: members.length,
                    })}
              </span>
            }
          >
            <Item size="sm" className="rounded-none border-0 px-4">
              <ItemContent className="min-w-0">
                <ItemDescription>
                  {t('peopleAdmin.members.manageHint')}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button size="sm" variant="outline" asChild>
                  <Link
                    to="/home/employees?tab=members"
                    // In the dialog, closing it already pushed an entry; replacing that
                    // one lets back return to the open dialog.
                    replace={Boolean(onLeave)}
                    onClick={(event) => {
                      // A modified click opens a new tab and leaves this page as it is.
                      const newTab =
                        event.ctrlKey ||
                        event.metaKey ||
                        event.shiftKey ||
                        event.altKey;
                      if (!newTab) onLeave?.();
                    }}
                  >
                    {t('peopleAdmin.title')}
                    <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              </ItemActions>
            </Item>
          </SettingsGroup>
        )}

        {canInvite && invitations.length > 0 && (
          <SettingsGroup title={t('workspace.pendingInvitations')}>
            {invitations.map((invitation) => (
              <Item
                key={invitation.uuid}
                size="sm"
                className="rounded-none border-0 px-4"
              >
                <ItemContent className="min-w-0">
                  <ItemTitle className="break-all">
                    {invitation.normalized_email}
                  </ItemTitle>
                  <ItemDescription>
                    {t(`workspace.roles.${invitation.role}`)} ·{' '}
                    {t('workspace.expiresAt', {
                      date: new Date(invitation.expires_at).toLocaleString(
                        i18n.resolvedLanguage,
                      ),
                    })}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground"
                    onClick={() => void revokeInvitation(invitation)}
                    aria-label={t('workspace.revokeInvitation')}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </ItemActions>
              </Item>
            ))}
          </SettingsGroup>
        )}
      </PanelBody>
      {plansDialog}
    </>
  );
}
