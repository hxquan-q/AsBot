import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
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

interface WorkbenchData {
  me: WorkbenchEmployee | null;
  /** null until the first load finishes. */
  bots: WorkbenchBot[] | null;
  tasks: WorkbenchTask[] | null;
  refreshTasks: () => Promise<void>;
  /** Toast the text for a failed call. */
  showError: (error: unknown) => void;
}

const WorkbenchContext = createContext<WorkbenchData | null>(null);

/** The signed-in employee, their bots and their tasks, shared by the workbench pages. */
export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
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

  useEffect(() => {
    getMe().then(setMe, showError);
    listBots().then(setBots, showError);
    void refreshTasks();
  }, [showError, refreshTasks]);

  const value = useMemo(
    () => ({ me, bots, tasks, refreshTasks, showError }),
    [me, bots, tasks, refreshTasks, showError],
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
