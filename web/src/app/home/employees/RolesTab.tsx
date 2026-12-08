import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { detailRoute } from '@/app/home/digital-employees/model';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { WorkbenchRole } from '@/app/infra/http/BackendClient';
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
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ChecklistPopover, type ChecklistOption } from './ChecklistPopover';
import { errorMessage, roleError } from './helpers';

// Mirror the server's limit on a role name.
const MAX_NAME_LENGTH = 100;

// Employee roles grant digital employees of this adapter only.
const BIZSYSTEM_ADAPTER = 'bizsystem';

function isNotFound(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'role_not_found';
}

/** Creating a role, or renaming the given one. */
type NameAction = { kind: 'create' } | { kind: 'rename'; role: WorkbenchRole };

function NameDialog({
  action,
  name,
  onNameChange,
  onClose,
  onDone,
}: {
  action: NameAction | null;
  name: string;
  onNameChange: (name: string) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);

  const renaming = action?.kind === 'rename';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!action || !trimmed) return;
    setSaving(true);
    try {
      if (action.kind === 'rename') {
        await httpClient.renameWorkbenchRole(action.role.id, trimmed);
      } else {
        await httpClient.createWorkbenchRole(trimmed);
      }
      toast.success(
        t(
          renaming
            ? 'employeesAdmin.roles.renamed'
            : 'employeesAdmin.roles.created',
        ),
      );
      onDone();
    } catch (error) {
      if (renaming && isNotFound(error)) {
        // Deleted by someone else meanwhile: close and show the list as it is now.
        toast.error(t('employeesAdmin.roles.notFound'));
        onDone();
        return;
      }
      toast.error(
        t(
          renaming
            ? 'employeesAdmin.roles.renameError'
            : 'employeesAdmin.roles.createError',
        ),
        { description: roleError(error, t) },
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={action !== null}
      onOpenChange={(open) => !open && !saving && onClose()}
    >
      <DialogContent className="sm:max-w-[400px]">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              {t(
                renaming
                  ? 'employeesAdmin.roles.renameTitle'
                  : 'employeesAdmin.roles.createTitle',
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="workbench-role-name">
              {t('employeesAdmin.roles.name')}
            </Label>
            <Input
              id="workbench-role-name"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              autoComplete="off"
              placeholder={t('employeesAdmin.roles.namePlaceholder')}
              onChange={(event) => onNameChange(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onClose}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              {t(renaming ? 'common.save' : 'common.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The Workspace's employee roles, the digital employees each grants and how many employees have it. */
export default function RolesTab() {
  const { t } = useTranslation();
  const [roles, setRoles] = useState<WorkbenchRole[] | null>(null);
  // The Workspace's business system digital employees; null until they load.
  const [bots, setBots] = useState<ChecklistOption[] | null>(null);
  const [botsFailed, setBotsFailed] = useState(false);
  const [naming, setNaming] = useState<NameAction | null>(null);
  const [draft, setDraft] = useState('');
  const [deleting, setDeleting] = useState<WorkbenchRole | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<Set<number>>(new Set());
  // Kept apart from an empty list, which would invite creating roles that exist.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    setLoadFailed(false);
    httpClient
      .listWorkbenchRoles()
      .then((res) => setRoles(res.roles))
      .catch((error) => {
        setLoadFailed(true);
        toast.error(t('employeesAdmin.roles.loadError'), {
          description: errorMessage(error),
        });
      });
    setBotsFailed(false);
    httpClient
      .getBots()
      .then((res) =>
        setBots(
          res.bots
            .filter((bot) => bot.adapter === BIZSYSTEM_ADAPTER && bot.uuid)
            .map((bot) => ({ value: bot.uuid!, label: bot.name })),
        ),
      )
      .catch((error) => {
        setBotsFailed(true);
        toast.error(t('employeesAdmin.roles.botsLoadError'), {
          description: errorMessage(error),
        });
      });
  }, [t]);

  useEffect(load, [load]);

  function openNaming(action: NameAction) {
    setDraft(action.kind === 'rename' ? action.role.name : '');
    setNaming(action);
  }

  async function setRoleBots(roleId: number, botUuids: string[]) {
    setSaving((current) => new Set(current).add(roleId));
    try {
      const { role } = await httpClient.setWorkbenchRoleBots(roleId, botUuids);
      setRoles((current) =>
        (current ?? []).map((item) => (item.id === roleId ? role : item)),
      );
    } catch (error) {
      if (isNotFound(error)) {
        toast.error(t('employeesAdmin.roles.notFound'));
        load();
        return;
      }
      toast.error(t('employeesAdmin.roles.botsError'), {
        description: roleError(error, t),
      });
    } finally {
      setSaving((current) => {
        const next = new Set(current);
        next.delete(roleId);
        return next;
      });
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await httpClient.deleteWorkbenchRole(deleting.id);
      toast.success(t('employeesAdmin.roles.deleted'));
      setDeleting(null);
      load();
    } catch (error) {
      if (isNotFound(error)) {
        // Someone else deleted it first: the list only needs to catch up.
        toast.info(t('employeesAdmin.roles.notFound'));
        setDeleting(null);
        load();
        return;
      }
      toast.error(t('employeesAdmin.roles.deleteError'), {
        description: roleError(error, t),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      <div className="flex items-start gap-2">
        <p className="text-sm text-muted-foreground">
          {t('employeesAdmin.roles.intro')}
        </p>
        <Button
          variant="outline"
          className="ml-auto"
          onClick={() => openNaming({ kind: 'create' })}
        >
          <Plus />
          {t('employeesAdmin.roles.create')}
        </Button>
      </div>
      {roles === null && loadFailed ? (
        <div className="flex flex-col items-center gap-3 py-10 text-sm text-muted-foreground">
          {t('employeesAdmin.roles.loadError')}
          <Button variant="outline" size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        </div>
      ) : roles === null ? (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : roles.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t('employeesAdmin.roles.empty')}
        </p>
      ) : (
        <Table containerClassName="rounded-xl border">
          <TableHeader>
            <TableRow>
              <TableHead>{t('employeesAdmin.roles.name')}</TableHead>
              <TableHead>{t('employeesAdmin.roles.bots')}</TableHead>
              <TableHead className="text-right">
                {t('employeesAdmin.roles.members')}
              </TableHead>
              <TableHead className="text-right">
                {t('employeesAdmin.actions')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {roles.map((role) => (
              <TableRow key={role.id}>
                <TableCell className="font-medium">{role.name}</TableCell>
                <TableCell className="max-w-96 whitespace-normal">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {role.bots.length === 0 ? (
                      <span className="text-muted-foreground">
                        {t('employeesAdmin.noBots')}
                      </span>
                    ) : (
                      role.bots.map((bot) => (
                        <Link
                          key={bot.uuid}
                          to={`${detailRoute(bot.uuid)}&section=access`}
                          className="text-primary hover:underline"
                        >
                          {bot.name}
                        </Link>
                      ))
                    )}
                    <ChecklistPopover
                      label={t('employeesAdmin.roles.botsOf', {
                        name: role.name,
                      })}
                      trigger={
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('employeesAdmin.roles.botsOf', {
                            name: role.name,
                          })}
                        >
                          {saving.has(role.id) ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <Pencil />
                          )}
                          {t('employeesAdmin.roles.editBots')}
                        </Button>
                      }
                      options={bots ?? []}
                      selected={role.bots.map((bot) => bot.uuid)}
                      disabled={saving.has(role.id)}
                      empty={t(
                        botsFailed
                          ? 'employeesAdmin.roles.botsLoadError'
                          : bots === null
                            ? 'common.loading'
                            : 'employeesAdmin.roles.noBizBots',
                      )}
                      onChange={(next) => void setRoleBots(role.id, next)}
                    />
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {role.members.toLocaleString()}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openNaming({ kind: 'rename', role })}
                    >
                      <Pencil />
                      {t('employeesAdmin.roles.rename')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleting(role)}
                    >
                      <Trash2 />
                      {t('common.delete')}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <NameDialog
        action={naming}
        name={draft}
        onNameChange={setDraft}
        onClose={() => setNaming(null)}
        onDone={() => {
          setNaming(null);
          load();
        }}
      />
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && !busy && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleting &&
                t('employeesAdmin.roles.deleteTitle', {
                  name: deleting.name,
                })}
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
              className="bg-destructive text-white hover:bg-destructive/90"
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
