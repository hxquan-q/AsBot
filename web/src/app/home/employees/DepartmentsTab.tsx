import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { WorkbenchDepartment } from '@/app/infra/http/BackendClient';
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
import { departmentError, errorMessage } from './helpers';

// Mirror the server's limit on a department name.
const MAX_NAME_LENGTH = 100;

/** Creating a department, or renaming the given one. */
type NameAction =
  { kind: 'create' } | { kind: 'rename'; department: WorkbenchDepartment };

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
        await httpClient.renameWorkbenchDepartment(
          action.department.id,
          trimmed,
        );
      } else {
        await httpClient.createWorkbenchDepartment(trimmed);
      }
      toast.success(
        t(
          renaming
            ? 'employeesAdmin.departments.renamed'
            : 'employeesAdmin.departments.created',
        ),
      );
      onDone();
    } catch (error) {
      if (
        renaming &&
        (error as { code?: unknown } | null)?.code === 'department_not_found'
      ) {
        // Deleted by someone else meanwhile: close and show the list as it is now.
        toast.error(t('employeesAdmin.departments.notFound'));
        onDone();
        return;
      }
      toast.error(
        t(
          renaming
            ? 'employeesAdmin.departments.renameError'
            : 'employeesAdmin.departments.createError',
        ),
        { description: departmentError(error, t) },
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
                  ? 'employeesAdmin.departments.renameTitle'
                  : 'employeesAdmin.departments.createTitle',
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="workbench-department-name">
              {t('employeesAdmin.departments.name')}
            </Label>
            <Input
              id="workbench-department-name"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              autoComplete="off"
              placeholder={t('employeesAdmin.departments.namePlaceholder')}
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

/** The Workspace's departments, the employees in each and the digital employees assigned to it. */
export default function DepartmentsTab() {
  const { t } = useTranslation();
  const [departments, setDepartments] = useState<WorkbenchDepartment[] | null>(
    null,
  );
  const [naming, setNaming] = useState<NameAction | null>(null);
  const [draft, setDraft] = useState('');
  const [deleting, setDeleting] = useState<WorkbenchDepartment | null>(null);
  const [busy, setBusy] = useState(false);
  // Kept apart from an empty list, which would invite creating departments that exist.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    setLoadFailed(false);
    httpClient
      .listWorkbenchDepartments()
      .then((res) => setDepartments(res.departments))
      .catch((error) => {
        setLoadFailed(true);
        toast.error(t('employeesAdmin.departments.loadError'), {
          description: errorMessage(error),
        });
      });
  }, [t]);

  useEffect(load, [load]);

  function openNaming(action: NameAction) {
    setDraft(action.kind === 'rename' ? action.department.name : '');
    setNaming(action);
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await httpClient.deleteWorkbenchDepartment(deleting.id);
      toast.success(t('employeesAdmin.departments.deleted'));
      setDeleting(null);
      load();
    } catch (error) {
      if (
        (error as { code?: unknown } | null)?.code === 'department_not_found'
      ) {
        // Someone else deleted it first: the list only needs to catch up.
        toast.info(t('employeesAdmin.departments.notFound'));
        setDeleting(null);
        load();
        return;
      }
      toast.error(t('employeesAdmin.departments.deleteError'), {
        description: departmentError(error, t),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      <div className="flex items-start gap-2">
        <p className="text-sm text-muted-foreground">
          {t('employeesAdmin.departments.intro')}
        </p>
        <Button
          variant="outline"
          className="ml-auto"
          onClick={() => openNaming({ kind: 'create' })}
        >
          <Plus />
          {t('employeesAdmin.departments.create')}
        </Button>
      </div>
      {departments === null && loadFailed ? (
        <div className="flex flex-col items-center gap-3 py-10 text-sm text-muted-foreground">
          {t('employeesAdmin.departments.loadError')}
          <Button variant="outline" size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        </div>
      ) : departments === null ? (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : departments.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t('employeesAdmin.departments.empty')}
        </p>
      ) : (
        <Table containerClassName="rounded-xl border">
          <TableHeader>
            <TableRow>
              <TableHead>{t('employeesAdmin.departments.name')}</TableHead>
              <TableHead className="text-right">
                {t('employeesAdmin.departments.employees')}
              </TableHead>
              <TableHead>{t('employeesAdmin.bots')}</TableHead>
              <TableHead className="text-right">
                {t('employeesAdmin.actions')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {departments.map((department) => (
              <TableRow key={department.id}>
                <TableCell className="font-medium">{department.name}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {department.employee_count.toLocaleString()}
                </TableCell>
                <TableCell className="max-w-72 whitespace-normal">
                  {department.bots.length === 0 ? (
                    <span className="text-muted-foreground">
                      {t('employeesAdmin.noBots')}
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {department.bots.map((bot) => (
                        <Link
                          key={bot.uuid}
                          to={`/home/bots?id=${encodeURIComponent(bot.uuid)}&tab=employees`}
                          className="text-primary hover:underline"
                        >
                          {bot.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openNaming({ kind: 'rename', department })}
                    >
                      <Pencil />
                      {t('employeesAdmin.departments.rename')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleting(department)}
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
                t('employeesAdmin.departments.deleteTitle', {
                  name: deleting.name,
                })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('employeesAdmin.departments.deleteDescription')}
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
