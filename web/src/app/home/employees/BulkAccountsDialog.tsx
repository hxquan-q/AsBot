import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker } from 'react-router-dom';
import { Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { httpClient } from '@/app/infra/http/HttpClient';
import { copyToClipboard } from '@/app/utils/clipboard';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { departmentError, errorMessage } from './helpers';

// Accounts are created one request at a time, so a batch is kept small enough to wait for; larger lists go in several batches.
const MAX_ROWS = 200;

interface Row {
  userId: string;
  name: string;
  department: string;
}

interface Outcome extends Row {
  status: 'created' | 'exists' | 'failed';
  password?: string;
  error?: string;
  /** Whether the row named a department the employee could not be put in. */
  departmentFailed?: boolean;
  departmentError?: string;
}

/** A department named in the list: its ID, or the reason it could not be created. */
type DepartmentTarget = number | { error?: string };

/**
 * One employee per line, "ID,name,department" or tab-separated as pasted from a spreadsheet; the name
 * and the department may be left out, further columns are ignored and a repeated ID counts once. A
 * line with a tab splits at tabs only, so a name pasted from a spreadsheet keeps its commas.
 */
function parseRows(text: string): Row[] {
  const rows = new Map<string, Row>();
  for (const line of text.split(/\r?\n/)) {
    const [id, name = '', department = ''] = line.split(
      line.includes('\t') ? '\t' : /[,，]/,
    );
    const userId = id.trim();
    if (userId && !rows.has(userId)) {
      rows.set(userId, {
        userId,
        name: name.trim(),
        department: department.trim(),
      });
    }
  }
  return [...rows.values()];
}

/**
 * Creates workbench accounts for a pasted list of employees through the single-account route, with
 * generated passwords, and puts each employee given a department in it, creating the departments
 * that do not exist yet first; then lists every outcome. The passwords are shown once and dropped on
 * close.
 */
export function BulkAccountsDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);

  const rows = parseRows(text);
  const tooMany = rows.length > MAX_ROWS;
  const running = progress !== null;

  // Leaving the page stops the batch before its next row; the row in flight
  // still completes on the server.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Leaving during a batch or before Done drops the new passwords: reloading
  // or closing the tab asks through the browser, going back or following a
  // link in the app asks below.
  const guarded =
    running || (outcomes?.some((outcome) => outcome.password) ?? false);
  useEffect(() => {
    if (!guarded) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [guarded]);
  const blocker = useBlocker(guarded);

  function close() {
    if (running) return;
    setText('');
    setOutcomes(null);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (rows.length === 0 || tooMany) return;
    setProgress(0);
    // The departments the list names, keyed by name; the missing ones are created first.
    const departments = new Map<string, DepartmentTarget>();
    const named = [
      ...new Set(rows.map((row) => row.department).filter(Boolean)),
    ];
    if (named.length > 0) {
      try {
        const existing = await httpClient.listWorkbenchDepartments();
        for (const department of existing.departments) {
          departments.set(department.name, department.id);
        }
      } catch (error) {
        toast.error(t('employeesAdmin.departments.loadError'), {
          description: errorMessage(error),
        });
        setProgress(null);
        return;
      }
      for (const name of named) {
        if (departments.has(name)) continue;
        if (!mounted.current) return;
        try {
          const created = await httpClient.createWorkbenchDepartment(name);
          departments.set(name, created.id);
        } catch (error) {
          // Created by someone else since the list above: use theirs.
          const found =
            (error as { code?: unknown } | null)?.code === 'department_exists'
              ? await httpClient
                  .listWorkbenchDepartments()
                  .then(
                    (res) =>
                      res.departments.find(
                        (department) => department.name === name,
                      )?.id,
                  )
                  .catch(() => undefined)
              : undefined;
          departments.set(name, found ?? { error: departmentError(error, t) });
        }
      }
    }
    const results: Outcome[] = [];
    for (const row of rows) {
      if (!mounted.current) return;
      let outcome: Outcome;
      try {
        const created = await httpClient.createWorkbenchAccount(row.userId, {
          user_name: row.name || undefined,
        });
        outcome = {
          ...row,
          name: created.user_name,
          status: 'created',
          password: created.password,
        };
      } catch (error) {
        const exists = (error as { code?: unknown })?.code === 'account_exists';
        outcome = {
          ...row,
          status: exists ? 'exists' : 'failed',
          error: exists ? undefined : errorMessage(error),
        };
      }
      const target = departments.get(row.department);
      if (outcome.status !== 'failed' && target !== undefined) {
        if (typeof target === 'number') {
          try {
            await httpClient.setWorkbenchEmployeeDepartment(row.userId, target);
          } catch (error) {
            outcome.departmentFailed = true;
            outcome.departmentError = departmentError(error, t);
          }
        } else {
          outcome.departmentFailed = true;
          outcome.departmentError = target.error;
        }
      }
      results.push(outcome);
      setProgress(results.length);
    }
    setProgress(null);
    setText('');
    setOutcomes(results);
    onDone();
  }

  async function copyPasswords() {
    const lines = (outcomes ?? [])
      .filter((outcome) => outcome.password)
      .map((outcome) =>
        [outcome.userId, outcome.name, outcome.password].join('\t'),
      );
    if (await copyToClipboard(lines.join('\n'))) {
      toast.success(t('common.copySuccess'));
    } else {
      toast.error(t('employeesAdmin.copyFailed'));
    }
  }

  const count = (status: Outcome['status']) =>
    (outcomes ?? []).filter((outcome) => outcome.status === status).length;
  const departmentsFailed = (outcomes ?? []).filter(
    (outcome) => outcome.departmentFailed,
  ).length;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-[640px]"
        onInteractOutside={(event) => event.preventDefault()}
        // The passwords are dropped on close, so only the Done button closes the results.
        onEscapeKeyDown={(event) => outcomes && event.preventDefault()}
        hideCloseButton={outcomes !== null}
      >
        {outcomes === null ? (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t('employeesAdmin.bulk.title')}</DialogTitle>
              <DialogDescription>
                {t('employeesAdmin.bulk.description')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="workbench-bulk-accounts">
                {t('employeesAdmin.bulk.label')}
              </Label>
              <Textarea
                id="workbench-bulk-accounts"
                rows={10}
                value={text}
                disabled={running}
                spellCheck={false}
                placeholder={t('employeesAdmin.bulk.placeholder')}
                aria-invalid={tooMany || undefined}
                className="font-mono text-sm"
                onChange={(event) => setText(event.target.value)}
              />
              {tooMany ? (
                <p className="text-sm text-destructive">
                  {t('employeesAdmin.bulk.tooMany', { max: MAX_ROWS })}
                </p>
              ) : null}
            </div>
            {rows.length && !tooMany ? (
              <div className="flex min-w-0 flex-col gap-2">
                <p className="text-sm text-muted-foreground">
                  {t('employeesAdmin.bulk.previewHint')}
                </p>
                <div className="max-h-48 overflow-y-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('employeesAdmin.userId')}</TableHead>
                        <TableHead>{t('employeesAdmin.name')}</TableHead>
                        <TableHead>{t('employeesAdmin.department')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((row) => (
                        <TableRow key={row.userId}>
                          <TableCell className="font-mono text-xs">
                            {row.userId}
                          </TableCell>
                          <TableCell>{row.name}</TableCell>
                          <TableCell>{row.department}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={running}
                onClick={close}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={running || !rows.length || tooMany}
              >
                {running ? <Loader2 className="animate-spin" /> : null}
                {running
                  ? t('employeesAdmin.bulk.progress', {
                      done: progress,
                      total: rows.length,
                    })
                  : t('employeesAdmin.bulk.submit', { count: rows.length })}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t('employeesAdmin.bulk.title')}</DialogTitle>
              <DialogDescription>
                {t('employeesAdmin.bulk.summary', {
                  created: count('created'),
                  existing: count('exists'),
                  failed: count('failed'),
                })}{' '}
                {departmentsFailed > 0
                  ? `${t('employeesAdmin.bulk.departmentsFailedSummary', {
                      count: departmentsFailed,
                    })} `
                  : null}
                {count('created') > 0
                  ? t('employeesAdmin.bulk.passwordHint')
                  : null}
              </DialogDescription>
            </DialogHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('employeesAdmin.userId')}</TableHead>
                  <TableHead>{t('employeesAdmin.name')}</TableHead>
                  <TableHead>{t('employeesAdmin.department')}</TableHead>
                  <TableHead>{t('employeesAdmin.bulk.result')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {outcomes.map((outcome) => (
                  <TableRow key={outcome.userId}>
                    <TableCell className="font-mono text-xs">
                      {outcome.userId}
                    </TableCell>
                    <TableCell>{outcome.name}</TableCell>
                    <TableCell>{outcome.department}</TableCell>
                    <TableCell className="whitespace-normal">
                      {outcome.status === 'created' ? (
                        outcome.password ? (
                          <code className="font-mono text-sm break-all select-all">
                            {outcome.password}
                          </code>
                        ) : (
                          <Badge>{t('employeesAdmin.bulk.created')}</Badge>
                        )
                      ) : outcome.status === 'exists' ? (
                        <Badge variant="secondary">
                          {t('employeesAdmin.bulk.exists')}
                        </Badge>
                      ) : (
                        <span className="text-sm text-destructive">
                          {t('employeesAdmin.bulk.failed')}
                          {outcome.error ? `: ${outcome.error}` : ''}
                        </span>
                      )}
                      {outcome.departmentFailed ? (
                        <p className="mt-1 text-sm text-destructive">
                          {t('employeesAdmin.bulk.departmentFailed')}
                          {outcome.departmentError
                            ? `: ${outcome.departmentError}`
                            : ''}
                        </p>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <DialogFooter>
              {count('created') > 0 ? (
                <Button type="button" variant="outline" onClick={copyPasswords}>
                  <Copy />
                  {t('employeesAdmin.bulk.copyAll')}
                </Button>
              ) : null}
              <Button type="button" onClick={close}>
                {t('employeesAdmin.done')}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
      <AlertDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(next) => !next && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('employeesAdmin.bulk.leaveTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('employeesAdmin.bulk.leaveDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('employeesAdmin.bulk.stay')}
            </AlertDialogCancel>
            {/* Not an AlertDialogAction: closing would also reset the blocker. */}
            <Button
              type="button"
              variant="destructive"
              onClick={() => blocker.proceed?.()}
            >
              {t('employeesAdmin.bulk.leave')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
