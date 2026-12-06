// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/SidebarRecentTasks.tsx, ui/src/components/ToolbarSearch.tsx
// and ui/src/components/RecentTaskNavItem.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: tasks come from the workbench context and are grouped by
// day, pinned ones first; rows carry the latest run's status and, from
// RecentTaskNavItem, a bold title with a dot for an unread reply; the row menu
// pins, renames and deletes (archive and pause/restart are dropped), delete
// asks first, and react-query mutations are replaced by the workbench fetch
// client. A search field on top, from ToolbarSearch with its clear button,
// filters the tasks by title in the browser; its design-token CSS is replaced
// by theme classes.
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import {
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { deleteTask, pinTask, renameTask, type WorkbenchTask } from '../api';
import { useWorkbench } from '../context';
import { getSnapshot, subscribe } from '../store';
import { groupTasks, taskBadge } from '../task-groups';
import { SidebarNavItem } from './sidebar-nav-item';
import { SidebarSection } from './sidebar-section';

const MENU_ITEM_CLASS = 'gap-2 rounded-lg px-2 py-1.5 text-[13px]';

/** The uuids of the tasks whose run this tab follows, comma-joined to be a stable snapshot. */
export function followedTasks(): string {
  return Object.entries(getSnapshot().tasks)
    .filter(([, task]) => task.streaming)
    .map(([key]) => key)
    .join(',');
}

export function TaskList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { taskUuid } = useParams();
  const { tasks, patchTask, removeTask, refreshTasks, showError } =
    useWorkbench();
  const followed = useSyncExternalStore(subscribe, followedTasks);
  const [renaming, setRenaming] = useState<WorkbenchTask | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<WorkbenchTask | null>(null);
  const [query, setQuery] = useState('');

  const title = (task: WorkbenchTask) =>
    task.title || t('workbench.tasks.untitled');

  function beginRename(task: WorkbenchTask) {
    setRenaming(task);
    setRenameValue(task.title);
  }

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    const value = renameValue.trim();
    if (!renaming || !value) return;
    setSaving(true);
    try {
      patchTask(renaming.uuid, await renameTask(renaming.uuid, value));
      setRenaming(null);
    } catch (error) {
      showError(error);
    } finally {
      setSaving(false);
    }
  }

  function togglePin(task: WorkbenchTask) {
    const pinned = !task.pinned;
    patchTask(task.uuid, { pinned });
    pinTask(task.uuid, pinned).catch((error) => {
      showError(error);
      void refreshTasks();
    });
  }

  function confirmDelete() {
    const task = deleting;
    if (!task) return;
    setDeleting(null);
    removeTask(task.uuid);
    if (task.uuid === taskUuid) navigate('/workbench', { replace: true });
    deleteTask(task.uuid).catch((error) => {
      showError(error);
      void refreshTasks();
    });
  }

  if (tasks === null)
    return (
      <div
        className="flex flex-col gap-2 px-4 py-2"
        aria-label={t('workbench.tasks.loading')}
      >
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-6 rounded-md" />
        ))}
      </div>
    );

  if (!tasks.length)
    return (
      <p className="text-muted-foreground px-5 py-2 text-xs">
        {t('workbench.tasks.empty')}
      </p>
    );

  const following = new Set(followed.split(','));
  const term = query.trim().toLowerCase();
  const shown = term
    ? tasks.filter((task) => title(task).toLowerCase().includes(term))
    : tasks;
  return (
    <>
      <div className="bg-sidebar sticky top-0 z-10 px-2 pb-1">
        <div className="bg-background border-border text-muted-foreground focus-within:border-ring flex h-8 items-center gap-2 rounded-lg border pr-1 pl-2.5 transition-colors">
          <SearchIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <input
            type="search"
            autoComplete="off"
            data-testid="workbench-task-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setQuery('');
            }}
            placeholder={t('workbench.tasks.search')}
            aria-label={t('workbench.tasks.search')}
            className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setQuery('')}
              aria-label={t('workbench.picker.clear')}
              title={t('workbench.picker.clear')}
              className="size-6 shrink-0"
            >
              <XIcon className="size-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>
      {term && !shown.length ? (
        <p className="text-muted-foreground px-5 py-2 text-xs">
          {t('workbench.tasks.noResults')}
        </p>
      ) : null}
      {groupTasks(shown).map((group) => (
        <SidebarSection
          key={group.key}
          label={t(`workbench.tasks.${group.key}`)}
        >
          {group.tasks.map((task) => {
            const badge = taskBadge(task.status, following.has(task.uuid));
            // The open task is being read, so it never shows as unread.
            const unread = task.unread === true && task.uuid !== taskUuid;
            return (
              <div
                key={task.uuid}
                className="group/recent-task relative"
                data-testid="workbench-task-row"
              >
                <SidebarNavItem
                  to={`/workbench/tasks/${task.uuid}`}
                  label={title(task)}
                  className={cn(
                    'group-focus-within/recent-task:pr-8 group-hover/recent-task:pr-8',
                    unread && 'font-semibold',
                  )}
                  trailing={
                    unread ? (
                      <span className="flex shrink-0 items-center">
                        <span
                          className="bg-primary size-1.5 rounded-full"
                          aria-hidden="true"
                        />
                        <span className="sr-only">
                          {t('workbench.tasks.unread')}
                        </span>
                      </span>
                    ) : undefined
                  }
                  liveLabel={
                    badge === 'running'
                      ? t('workbench.tasks.status.running')
                      : undefined
                  }
                  textBadge={
                    badge && badge !== 'running'
                      ? t(`workbench.tasks.status.${badge}`)
                      : undefined
                  }
                  textBadgeTone={badge === 'failed' ? 'danger' : 'default'}
                />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('workbench.tasks.moreOptions', {
                        title: title(task),
                      })}
                      className="text-muted-foreground hover:bg-sidebar-accent pointer-events-none absolute top-1/2 right-3 z-10 size-6 -translate-y-1/2 opacity-0 transition-opacity group-focus-within/recent-task:pointer-events-auto group-focus-within/recent-task:opacity-100 group-hover/recent-task:pointer-events-auto group-hover/recent-task:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 data-[state=open]:pointer-events-auto data-[state=open]:opacity-100"
                    >
                      <MoreHorizontalIcon aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side="right"
                    align="start"
                    className="w-44 rounded-xl p-1.5"
                  >
                    <DropdownMenuItem
                      className={MENU_ITEM_CLASS}
                      onSelect={() => togglePin(task)}
                    >
                      {task.pinned ? (
                        <PinOffIcon aria-hidden="true" />
                      ) : (
                        <PinIcon aria-hidden="true" />
                      )}
                      {t(
                        task.pinned
                          ? 'workbench.tasks.unpin'
                          : 'workbench.tasks.pin',
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className={MENU_ITEM_CLASS}
                      onSelect={() => beginRename(task)}
                    >
                      <PencilIcon aria-hidden="true" />
                      {t('workbench.tasks.rename')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      className={MENU_ITEM_CLASS}
                      onSelect={() => setDeleting(task)}
                    >
                      <Trash2Icon aria-hidden="true" />
                      {t('workbench.tasks.delete')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </SidebarSection>
      ))}

      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setRenaming(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form className="grid gap-4" onSubmit={submitRename}>
            <DialogHeader>
              <DialogTitle>{t('workbench.tasks.renameTitle')}</DialogTitle>
            </DialogHeader>
            <Input
              autoFocus
              aria-label={t('workbench.tasks.renameLabel')}
              value={renameValue}
              maxLength={200}
              disabled={saving}
              onChange={(event) => setRenameValue(event.target.value)}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setRenaming(null)}
              >
                {t('workbench.tasks.cancel')}
              </Button>
              <Button type="submit" disabled={saving || !renameValue.trim()}>
                {t('workbench.tasks.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('workbench.tasks.deleteTitle', {
                title: deleting ? title(deleting) : '',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('workbench.tasks.deleteDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('workbench.tasks.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>
              {t('workbench.tasks.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
