import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import { Thread } from '@/components/assistant-ui/elements/thread.aui';
import { ThreadListSidebar } from '@/components/assistant-ui/elements/threadlist-sidebar.aui';
import { WorkbenchError, cancelTask, deleteTask, renameTask } from '../api';
import { useWorkbench } from '../context';
import { asMessage, messageText, turnsToMessages } from '../runtime';
import { getTaskState, loadOlderTurns, sendMessage, subscribe } from '../store';

/** Task list on the left, the selected task's conversation beside it. */
export default function WorkbenchTasksPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { taskUuid = '' } = useParams();
  const { tasks, refreshTasks, showError } = useWorkbench();
  const task = useSyncExternalStore(subscribe, () => getTaskState(taskUuid));
  const messages = useMemo(
    () => turnsToMessages(task.turns, task.streaming, t),
    [task.turns, task.streaming, t],
  );

  // The first page of history loads when a task is opened in this tab.
  useEffect(() => {
    if (!taskUuid || getTaskState(taskUuid).nextBefore !== undefined) return;
    loadOlderTurns(taskUuid).catch((error) => {
      showError(error);
      if (error instanceof WorkbenchError && error.code === 'task_not_found')
        navigate('/workbench/tasks', { replace: true });
    });
  }, [taskUuid, showError, navigate]);

  // The server titles a new task when its first run starts and moves a task up
  // on every run: reload the list when a reply starts arriving and when it ends.
  const phase = !task.streaming
    ? 'idle'
    : task.turns.at(-1)?.frames.length
      ? 'answering'
      : 'sending';
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (phase !== lastPhase.current && phase !== 'sending') void refreshTasks();
    lastPhase.current = phase;
  }, [phase, refreshTasks]);

  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: asMessage,
    isRunning: task.streaming,
    isLoading: !!taskUuid && task.nextBefore === undefined,
    isSendDisabled: task.nextBefore === undefined,
    hasEarlier: typeof task.nextBefore === 'string',
    onLoadEarlier: () => loadOlderTurns(taskUuid).catch(showError),
    onNew: async (message) => {
      sendMessage(taskUuid, messageText(message)).catch(showError);
    },
    onCancel: async () => {
      await cancelTask(taskUuid).catch(showError);
    },
    adapters: {
      threadList: {
        threadId: taskUuid || undefined,
        isLoading: tasks === null,
        threads: (tasks ?? []).map((item) => ({
          status: 'regular' as const,
          id: item.uuid,
          title: item.title || undefined,
        })),
        onSwitchToThread: (id) => navigate(`/workbench/tasks/${id}`),
        onSwitchToNewThread: () => navigate('/workbench'),
        onRename: (id, title) =>
          renameTask(id, title).then(refreshTasks, showError),
        onDelete: (id) =>
          deleteTask(id).then(() => {
            if (id === taskUuid)
              navigate('/workbench/tasks', { replace: true });
            return refreshTasks();
          }, showError),
      },
    },
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="flex min-h-0 flex-1 border-t">
        <ThreadListSidebar collapsible="none" className="w-64 border-r" />
        <div className="flex min-w-0 flex-1 flex-col">
          {taskUuid ? (
            <Thread />
          ) : (
            <p className="text-muted-foreground m-auto px-6 text-center text-sm">
              {t('workbench.tasks.select')}
            </p>
          )}
        </div>
      </div>
    </AssistantRuntimeProvider>
  );
}
