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
import {
  getMe,
  getToken,
  listBots,
  listTasks,
  type WorkbenchBot,
  type WorkbenchEmployee,
  type WorkbenchTask,
} from './api';
import { failureText } from './errors';
import { notify } from './notify';
import { getSnapshot, getTaskState, isDraft, subscribe } from './store';

interface WorkbenchData {
  me: WorkbenchEmployee | null;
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

  const showError = useCallback(
    (error: unknown) => {
      // A 401 has already cleared the token and the layout goes to the login page.
      if (getToken()) toast.error(failureText(t, error));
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
    getMe().then(setMe, showError);
    listBots().then(setBots, showError);
    void refreshTasks();
  }, [showError, refreshTasks]);

  // Runs this tab did not start, in another tab or by a schedule, reach the list
  // this way. A hidden tab reloads too, so its title count stays current. A
  // failed reload is left for the next one instead of a toast.
  useEffect(() => {
    const reload = () => {
      listTasks().then(setTasks, () => {});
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
      bots,
      tasks,
      refreshTasks,
      upsertTask,
      patchTask,
      removeTask,
      showError,
    ],
  );
  return (
    <WorkbenchContext.Provider value={value}>
      {children}
    </WorkbenchContext.Provider>
  );
}

export function useWorkbench(): WorkbenchData {
  const data = useContext(WorkbenchContext);
  if (!data) throw new Error('useWorkbench must be used in WorkbenchProvider');
  return data;
}
