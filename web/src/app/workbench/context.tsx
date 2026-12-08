import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  getMe,
  getToken,
  hasWorkspace,
  listBots,
  listTasks,
  logout,
  WorkbenchError,
  type WorkbenchBot,
  type WorkbenchEmployee,
  type WorkbenchTask,
} from './api';
import { failureText } from './errors';
import { notify } from './notify';
import { getSnapshot, getTaskState, isDraft, subscribe } from './store';

interface WorkbenchData {
  me: WorkbenchEmployee | null;
  /**
   * Whether the employee is also a member of a Workspace, so the pages offer
   * its administration actions (new digital employee, change avatar); the
   * administration pages check the member's permissions themselves.
   */
  canManage: boolean;
  /** null until the first load finishes. */
  bots: WorkbenchBot[] | null;
  tasks: WorkbenchTask[] | null;
  refreshTasks: () => Promise<void>;
  /** Put a created or renamed task in the list before the next reload. */
  upsertTask: (task: WorkbenchTask) => void;
  /** Change fields of a listed task in place before the next reload. */
  patchTask: (taskUuid: string, fields: Partial<WorkbenchTask>) => void;
  removeTask: (taskUuid: string) => void;
  /** Toast the text for a failed call. */
  showError: (error: unknown) => void;
}

const WorkbenchContext = createContext<WorkbenchData | null>(null);

// How often the workbench reloads the task list.
const LIST_RELOAD_MS = 30_000;

/**
 * The runs this tab follows and whether their reply has started arriving. The
 * server titles a task when its first run starts, moves it up on every run and
 * gives it the run's status when it ends, so the list is reloaded whenever this
 * changes.
 */
function runPhases(): string {
  return Object.entries(getSnapshot().tasks)
    .filter(([key, task]) => !isDraft(key) && task.streaming)
    .map(([key, task]) =>
      task.turns.at(-1)?.frames.length ? `${key}:answering` : `${key}:sending`,
    )
    .sort()
    .join(',');
}

/** The signed-in employee, their bots and their tasks, shared by the workbench pages. */
export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [me, setMe] = useState<WorkbenchEmployee | null>(null);
  const [bots, setBots] = useState<WorkbenchBot[] | null>(null);
  const [tasks, setTasks] = useState<WorkbenchTask[] | null>(null);
  const [noAccess, setNoAccess] = useState(false);
  const [canManage, setCanManage] = useState(false);

  const showError = useCallback(
    (error: unknown) => {
      // A 401 has already cleared the token and the layout goes to the login
      // page; an account that is not an employee is sent on below.
      if (getToken() && !isNotEmployee(error))
        toast.error(failureText(t, error));
    },
    [t],
  );

  const refreshTasks = useCallback(
    () => listTasks().then(setTasks, showError),
    [showError],
  );

  const upsertTask = useCallback((task: WorkbenchTask) => {
    setTasks((current) => [
      task,
      ...(current ?? []).filter((item) => item.uuid !== task.uuid),
    ]);
  }, []);

  const patchTask = useCallback(
    (taskUuid: string, fields: Partial<WorkbenchTask>) => {
      setTasks(
        (current) =>
          current?.map((item) =>
            item.uuid === taskUuid ? { ...item, ...fields } : item,
          ) ?? null,
      );
    },
    [],
  );

  const removeTask = useCallback((taskUuid: string) => {
    setTasks(
      (current) => current?.filter((item) => item.uuid !== taskUuid) ?? null,
    );
  }, []);

  useEffect(() => {
    getMe().then(
      (employee) => {
        setMe(employee);
        // Only shows or hides the administration links.
        hasWorkspace().then(setCanManage, () => {});
      },
      (error) => {
        if (!isNotEmployee(error)) return showError(error);
        // An administrator signed in: the administration pages are its home.
        hasWorkspace().then((member) => {
          if (member) navigate('/home', { replace: true });
          else setNoAccess(true);
        }, showError);
      },
    );
    listBots().then(setBots, showError);
    void refreshTasks();
  }, [showError, refreshTasks, navigate]);

  // Runs this tab did not start, in another tab or by a schedule, reach the list
  // this way, and so do an admin's changes to the digital employees (a new
  // avatar, name or description). A hidden tab reloads too, so its title count
  // stays current. A failed reload is left for the next one instead of a toast.
  useEffect(() => {
    const reload = () => {
      listTasks().then(setTasks, () => {});
      // An unchanged list keeps its objects, so nothing re-renders for it.
      listBots().then(
        (next) =>
          setBots((current) =>
            JSON.stringify(current) === JSON.stringify(next) ? current : next,
          ),
        () => {},
      );
    };
    const reloadWhenShown = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = window.setInterval(reload, LIST_RELOAD_MS);
    document.addEventListener('visibilitychange', reloadWhenShown);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', reloadWhenShown);
    };
  }, []);

  // The tasks with a run this tab followed, until the list shows it ended, each
  // with the task's last run before. A message the server refused starts no
  // run and leaves it unchanged.
  const followed = useRef(new Map<string, string | null>());
  const phases = useSyncExternalStore(subscribe, runPhases);
  const lastPhases = useRef(phases);
  useEffect(() => {
    for (const [key, task] of Object.entries(getSnapshot().tasks))
      if (!isDraft(key) && task.streaming && !followed.current.has(key))
        followed.current.set(
          key,
          tasks?.find((item) => item.uuid === key)?.last_run_at ?? null,
        );
    if (phases !== lastPhases.current) void refreshTasks();
    lastPhases.current = phases;
  }, [phases, refreshTasks, tasks]);

  // A followed run that the list shows completed or failed while the tab is
  // hidden ended in the background.
  useEffect(() => {
    if (!tasks) return;
    for (const task of tasks) {
      if (task.status === 'running' || !followed.current.has(task.uuid))
        continue;
      // A queued message starts the next run at once; only the last end is told.
      if (getTaskState(task.uuid).streaming) continue;
      const before = followed.current.get(task.uuid);
      followed.current.delete(task.uuid);
      if ((task.last_run_at ?? null) === before) continue;
      if (document.visibilityState === 'visible') continue;
      if (task.status !== 'completed' && task.status !== 'failed') continue;
      notify(
        task.title || t('workbench.tasks.untitled'),
        t(`workbench.notify.${task.status}`),
        task.uuid,
        () => navigate(`/workbench/tasks/${task.uuid}`),
      );
    }
  }, [tasks, t, navigate]);

  const value = useMemo(
    () => ({
      me,
      canManage,
      bots,
      tasks,
      refreshTasks,
      upsertTask,
      patchTask,
      removeTask,
      showError,
    }),
    [
      me,
      canManage,
      bots,
      tasks,
      refreshTasks,
      upsertTask,
      patchTask,
      removeTask,
      showError,
    ],
  );
  if (noAccess) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-muted-foreground max-w-sm text-sm">
          {t('workbench.login.noAccess')}
        </p>
        <Button variant="outline" onClick={logout}>
          {t('workbench.account.logout')}
        </Button>
      </div>
    );
  }
  return (
    <WorkbenchContext.Provider value={value}>
      {children}
    </WorkbenchContext.Provider>
  );
}

/** The account has no employee record here, or this deployment has no employees (cloud mode). */
function isNotEmployee(error: unknown) {
  return (
    error instanceof WorkbenchError &&
    (error.code === 'not_employee' || error.code === 'not_supported')
  );
}

export function useWorkbench(): WorkbenchData {
  const data = useContext(WorkbenchContext);
  if (!data) throw new Error('useWorkbench must be used in WorkbenchProvider');
  return data;
}
