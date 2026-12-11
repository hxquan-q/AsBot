import { useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { roleError } from '@/app/home/employees/helpers';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { WorkbenchRole } from '@/app/infra/http/BackendClient';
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

// Mirror the server's limit on a role name.
const MAX_NAME_LENGTH = 100;

export function isRoleNotFound(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'role_not_found';
}

/** Creating an employee role, or renaming the given one. */
export type RoleNameAction =
  { kind: 'create' } | { kind: 'rename'; role: WorkbenchRole };

/** Names a new employee role or renames one; reports the role as saved. */
export function RoleNameDialog({
  action,
  onClose,
  onDone,
}: {
  action: RoleNameAction | null;
  onClose: () => void;
  /** The saved role; nothing when the role was deleted meanwhile. */
  onDone: (role?: WorkbenchRole) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  // The dialog starts from the role's name each time it opens.
  const [opened, setOpened] = useState<RoleNameAction | null>(null);
  if (action !== opened) {
    setOpened(action);
    setName(action?.kind === 'rename' ? action.role.name : '');
  }

  const renaming = action?.kind === 'rename';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!action || !trimmed) return;
    setSaving(true);
    try {
      const { role } =
        action.kind === 'rename'
          ? await httpClient.renameWorkbenchRole(action.role.id, trimmed)
          : await httpClient.createWorkbenchRole(trimmed);
      toast.success(
        t(
          renaming
            ? 'employeesAdmin.roles.renamed'
            : 'employeesAdmin.roles.created',
        ),
      );
      onDone(role);
    } catch (error) {
      if (renaming && isRoleNotFound(error)) {
        // Deleted by someone else meanwhile.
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
              onChange={(event) => setName(event.target.value)}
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
