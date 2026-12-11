import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  DetailHeader,
  DetailMissing,
  DetailSection,
  SaveActions,
  UnsavedGuard,
} from '@/app/home/employees/detail';
import { errorMessage, roleError } from '@/app/home/employees/helpers';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  WorkbenchAdminEmployee,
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
import { isRoleNotFound, RoleNameDialog } from './RoleNameDialog';

/** A business system digital employee a role can grant. */
export interface GrantableBot {
  uuid: string;
  name: string;
}

function sameUuids(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((uuid) => b.includes(uuid));
}

/**
 * One employee role: the digital employees it grants, its only permission
 * module, and the people who hold it.
 */
export default function RoleDetail({
  role,
  loaded,
  bots,
  botsFailed,
  employees,
  onBack,
  onChanged,
  onDeleted,
}: {
  role: WorkbenchRole | undefined;
  loaded: boolean;
  /** The business system digital employees; null until they load. */
  bots: GrantableBot[] | null;
  botsFailed: boolean;
  employees: WorkbenchAdminEmployee[] | null;
  onBack: () => void;
  /** The role was saved or is gone; `role` is the role as saved, when known. */
  onChanged: (role?: WorkbenchRole) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  if (!loaded) return <EntityLoadState />;
  if (!role)
    return (
      <DetailMissing
        backLabel={t('peopleAdmin.roles.back')}
        onBack={onBack}
        message={t('peopleAdmin.roles.notFound')}
      />
    );
  return (
    <RoleDetailContent
      key={role.id}
      role={role}
      bots={bots}
      botsFailed={botsFailed}
      employees={employees}
      onBack={onBack}
      onChanged={onChanged}
      onDeleted={onDeleted}
    />
  );
}

function RoleDetailContent({
  role,
  bots,
  botsFailed,
  employees,
  onBack,
  onChanged,
  onDeleted,
}: {
  role: WorkbenchRole;
  bots: GrantableBot[] | null;
  botsFailed: boolean;
  employees: WorkbenchAdminEmployee[] | null;
  onBack: () => void;
  onChanged: (role?: WorkbenchRole) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const savedUuids = role.bots.map((bot) => bot.uuid);
  const [draft, setDraft] = useState(savedUuids);
  const [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirty = !sameUuids(draft, savedUuids);
  const holders = (employees ?? []).filter((employee) =>
    employee.roles.some((item) => item.id === role.id),
  );

  async function save() {
    setSaving(true);
    try {
      const saved = await httpClient.setWorkbenchRoleBots(role.id, draft);
      toast.success(t('peopleAdmin.roles.botsSaved'));
      onChanged(saved.role);
    } catch (error) {
      if (isRoleNotFound(error)) {
        toast.error(t('employeesAdmin.roles.notFound'));
        onChanged();
        return;
      }
      toast.error(t('employeesAdmin.roles.botsError'), {
        description: roleError(error, t),
      });
    } finally {
      setSaving(false);
    }
  }

  function leave() {
    // Drop the draft first, so leaving is not taken for discarding it.
    flushSync(() => {
      setDeleting(false);
      setDraft(savedUuids);
    });
    onDeleted();
  }
  async function remove() {
    setBusy(true);
    try {
      await httpClient.deleteWorkbenchRole(role.id);
      toast.success(t('employeesAdmin.roles.deleted'));
      leave();
    } catch (error) {
      if (isRoleNotFound(error)) {
        toast.info(t('employeesAdmin.roles.notFound'));
        leave();
        return;
      }
      toast.error(t('employeesAdmin.roles.deleteError'), {
        description: roleError(error, t) ?? errorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  }

  // Granted digital employees that are not business system ones any more stay listed.
  const options: GrantableBot[] = [
    ...(bots ?? []),
    ...role.bots.filter(
      (bot) => !(bots ?? []).some((item) => item.uuid === bot.uuid),
    ),
  ];

  return (
    <div className="flex flex-col gap-4 pb-6">
      <DetailHeader
        backLabel={t('peopleAdmin.roles.back')}
        onBack={onBack}
        title={role.name}
        subtitle={t('peopleAdmin.roles.businessHint')}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRenaming(true)}
            >
              <Pencil />
              {t('employeesAdmin.roles.rename')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
              {t('common.delete')}
            </Button>
          </>
        }
      />

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <DetailSection
          title={t('peopleAdmin.roles.permissionsTitle')}
          actions={
            <SaveActions
              dirty={dirty}
              saving={saving}
              onSave={() => void save()}
              onCancel={() => setDraft(savedUuids)}
            />
          }
        >
          <section className="rounded-lg border p-3">
            <h3 className="text-sm font-medium">
              {t('peopleAdmin.roles.botModule')}
            </h3>
            <p className="mb-3 text-xs text-muted-foreground">
              {t('peopleAdmin.roles.botModuleHint')}
            </p>
            {bots === null && !botsFailed ? (
              <EntityLoadState />
            ) : options.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t(
                  botsFailed
                    ? 'employeesAdmin.roles.botsLoadError'
                    : 'employeesAdmin.roles.noBizBots',
                )}
              </p>
            ) : (
              <div
                role="group"
                aria-label={t('employeesAdmin.roles.botsOf', {
                  name: role.name,
                })}
                className="grid gap-2 sm:grid-cols-2"
              >
                {options.map((bot) => (
                  <label
                    key={bot.uuid}
                    className="flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm has-[[data-state=checked]]:border-primary/40 has-[[data-state=checked]]:bg-primary/5"
                  >
                    <Checkbox
                      checked={draft.includes(bot.uuid)}
                      disabled={saving}
                      onCheckedChange={(checked) =>
                        setDraft((current) =>
                          checked === true
                            ? [...current, bot.uuid]
                            : current.filter((uuid) => uuid !== bot.uuid),
                        )
                      }
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {bot.name}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </section>
          {dirty && (
            <p
              role="status"
              className="rounded-lg bg-muted/50 px-3 py-2 text-xs"
            >
              {t('peopleAdmin.roles.affects', { n: role.members })}
            </p>
          )}
        </DetailSection>

        <DetailSection
          title={
            <span className="flex items-center gap-2">
              {t('peopleAdmin.roles.holdersTitle')}
              <Badge variant="secondary">
                {t('peopleAdmin.roles.holders')} {role.members}
              </Badge>
            </span>
          }
          description={t('peopleAdmin.roles.holdersHint')}
        >
          {employees === null ? (
            <EntityLoadState />
          ) : holders.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('peopleAdmin.roles.holdersEmpty')}
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {holders.map((employee) => (
                <li key={employee.user_id}>
                  <Link
                    to={`/home/employees?tab=people&person=${encodeURIComponent(employee.user_id)}`}
                    state={{ fromList: true, backTo: 'roles' }}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-muted/50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {employee.user_name || employee.user_id}
                      </span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {employee.user_id}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {employee.department?.name ??
                        t('peopleAdmin.departments.unassigned')}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DetailSection>
      </div>

      <UnsavedGuard dirty={dirty} />
      <RoleNameDialog
        action={renaming ? { kind: 'rename', role } : null}
        onClose={() => setRenaming(false)}
        onDone={(saved) => {
          setRenaming(false);
          onChanged(saved);
        }}
      />
      <AlertDialog
        open={deleting}
        onOpenChange={(open) => !open && !busy && setDeleting(false)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('employeesAdmin.roles.deleteTitle', { name: role.name })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('employeesAdmin.roles.deleteDescription')}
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
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
