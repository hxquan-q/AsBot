import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import {
  ArrowDownIcon,
  DownloadIcon,
  Loader2Icon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  SquareIcon,
} from 'lucide-react';
import { MarkdownText } from '@/components/assistant-ui/elements/markdown-text';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { markTaskRead, WorkbenchError } from '../api';
import { artifactKind, mergeArtifacts, runArtifacts } from '../artifacts';
import {
  ArtifactCard,
  AttachmentCard,
  useArtifactDownload,
} from '../components/artifact-card';
import { ArtifactViewer } from '../components/artifact-viewer';
import { ChatComposer } from '../components/chat-composer';
import { QueuedMessages } from '../components/queued-messages';
import { ReplyActions } from '../components/reply-actions';
import { SidePanel } from '../components/side-panel';
import { TaskTurn } from '../components/task-turn';
import { useWorkbench } from '../context';
import { exportTask } from '../export';
import { usePageVisible } from '../notify';
import {
  asMessage,
  messageText,
  turnsToMessages,
  type SentMessageData,
  type TurnMessageData,
} from '../runtime';
import {
  EMPTY_TASK,
  getTaskState,
  isDraft,
  loadOlderTurns,
  openTask,
  setFeedback,
  stopRun,
  submitMessage,
  subscribe,
  withdrawQueued,
  type TaskState,
} from '../store';
import type { WorkbenchArtifact } from '../turns';

const PANEL_OPEN_KEY = 'workbench_panel_open';
const NO_ARTIFACTS: WorkbenchArtifact[] = [];

/** The task's files for the replies: the server's list and the file actions. */
interface TaskFiles {
  listed: WorkbenchArtifact[];
  downloading: string | null;
  preview: (artifact: WorkbenchArtifact) => void;
  download: (artifact: WorkbenchArtifact) => void;
}

const TaskFilesContext = createContext<TaskFiles>({
  listed: NO_ARTIFACTS,
  downloading: null,
  preview: () => {},
  download: () => {},
});

/**
 * A task's conversation. Drafts stand for a task being created from the home
 * page and move to the task's own address once it exists.
 */
export default function WorkbenchTaskPage() {
  const { taskUuid = '' } = useParams();
  const task = useSyncExternalStore(subscribe, () => getTaskState(taskUuid));
  if (isDraft(taskUuid)) {
    if (task.movedTo)
      return <Navigate to={`/workbench/tasks/${task.movedTo}`} replace />;
    // A draft from before a reload is gone.
    if (task === EMPTY_TASK) return <Navigate to="/workbench" replace />;
  }
  // A fresh thread per task, so folds, scroll and the composer do not carry over.
  return <TaskThread key={taskUuid} taskUuid={taskUuid} task={task} />;
}

function TaskThread({ taskUuid, task }: { taskUuid: string; task: TaskState }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { tasks, bots, patchTask, showError } = useWorkbench();
  const draft = isDraft(taskUuid);
  const messages = useMemo(
    () => turnsToMessages(task.turns, task.streaming),
    [task.turns, task.streaming],
  );

  // Load the first page and follow the run in progress: on opening, after a
  // reload, when coming back to a task whose run went on in the background and
  // when the list shows a run this tab did not start, running or already ended.
  const listedTask = tasks?.find((item) => item.uuid === taskUuid);
  const running = listedTask?.status === 'running';
  const lastRunAt = listedTask?.last_run_at;
  useEffect(() => {
    if (!taskUuid || isDraft(taskUuid)) return;
    openTask(taskUuid, running).catch((error) => {
      showError(error);
      if (error instanceof WorkbenchError && error.code === 'task_not_found')
        navigate('/workbench', { replace: true });
    });
  }, [taskUuid, running, lastRunAt, showError, navigate]);

  // Opening the task in front marks it read, so a task from before read marks
  // starts counting too. A reply that ends while it is open is seen at once if
  // the tab is in front; one that ends in the background stays unread until
  // the employee comes back. The newer run that made it unread is loaded by
  // the effect above, in the same render.
  const inList = listedTask !== undefined;
  const unread = listedTask?.unread === true;
  const visible = usePageVisible();
  const markedOnOpen = useRef(false);
  useEffect(() => {
    if (!inList || !visible || isDraft(taskUuid)) return;
    if (markedOnOpen.current && !unread) return;
    markedOnOpen.current = true;
    if (unread) patchTask(taskUuid, { unread: false });
    markTaskRead(taskUuid).catch(showError);
  }, [taskUuid, inList, unread, visible, patchTask, showError]);

  const [input, setInput] = useState('');
  const [attached, setAttached] = useState<File[]>([]);
  const [panelOpen, setPanelOpen] = useState(
    () => localStorage.getItem(PANEL_OPEN_KEY) !== '0',
  );
  const togglePanel = () => {
    localStorage.setItem(PANEL_OPEN_KEY, panelOpen ? '0' : '1');
    setPanelOpen(!panelOpen);
  };

  const [stopping, setStopping] = useState(false);
  if (stopping && !task.streaming) setStopping(false);
  const stop = () => {
    setStopping(true);
    stopRun(taskUuid).catch((error) => {
      setStopping(false);
      showError(error);
    });
  };

  const loading = !draft && task.nextBefore === undefined;
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: asMessage,
    isRunning: task.streaming,
    isLoading: loading,
    hasEarlier: typeof task.nextBefore === 'string',
    onLoadEarlier: () => loadOlderTurns(taskUuid).catch(showError),
    onNew: async (message) => submitMessage(taskUuid, messageText(message)),
  });

  const title = listedTask?.title || t('workbench.tasks.untitled');
  const newest = messages.at(-1)?.metadata?.custom as
    TurnMessageData | undefined;

  const { downloading, download } = useArtifactDownload(taskUuid, showError);
  const [previewing, setPreviewing] = useState<WorkbenchArtifact | null>(null);
  const listed = task.artifacts ?? NO_ARTIFACTS;
  const artifacts = useMemo(
    () =>
      mergeArtifacts(
        listed,
        task.turns.flatMap((turn) =>
          turn.frames.flatMap((frame) =>
            frame.kind === 'artifact' ? [frame.data] : [],
          ),
        ),
      ),
    [listed, task.turns],
  );
  const files = useMemo<TaskFiles>(
    () => ({ listed, downloading, preview: setPreviewing, download }),
    [listed, downloading, download],
  );

  const [exporting, setExporting] = useState(false);
  const exportMarkdown = () => {
    const time = new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    setExporting(true);
    exportTask(
      taskUuid,
      title,
      {
        me: t('workbench.thread.exportMe'),
        assistant:
          bots?.find((bot) => bot.uuid === listedTask?.bot_uuid)?.name ||
          t('workbench.nav.bots'),
        attachments: t('workbench.thread.exportAttachments'),
        files: t('workbench.thread.exportFiles'),
        stopped: t('workbench.tasks.status.stopped'),
        failed: t('workbench.tasks.status.failed'),
      },
      (date) => time.format(date),
    )
      .catch(showError)
      .finally(() => setExporting(false));
  };

  const send = () => {
    const text = input.trim();
    if (!text && !attached.length) return;
    submitMessage(taskUuid, text, attached);
    setInput('');
    setAttached([]);
  };

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TaskFilesContext.Provider value={files}>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-4">
              <h1
                data-testid="workbench-task-title"
                className="min-w-0 flex-1 truncate text-sm font-medium"
                title={title}
              >
                {title}
              </h1>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={exportMarkdown}
                disabled={draft || loading || exporting}
                aria-label={t('workbench.thread.export')}
                title={t('workbench.thread.export')}
                data-testid="workbench-task-export"
                className="text-muted-foreground size-8"
              >
                {exporting ? (
                  <Loader2Icon className="animate-spin" />
                ) : (
                  <DownloadIcon />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={togglePanel}
                aria-pressed={panelOpen}
                aria-label={t(
                  panelOpen ? 'workbench.panel.hide' : 'workbench.panel.show',
                )}
                title={t(
                  panelOpen ? 'workbench.panel.hide' : 'workbench.panel.show',
                )}
                className="text-muted-foreground hidden size-8 lg:inline-flex"
              >
                {panelOpen ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
              </Button>
            </header>
            <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col">
              <ThreadPrimitive.Viewport
                turnAnchor="top"
                data-testid="workbench-thread"
                className="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
              >
                <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pt-6">
                  {loading ? <ThreadSkeleton /> : null}
                  <LoadEarlier />
                  <div className="mb-10 flex flex-col gap-6 empty:hidden">
                    <ThreadPrimitive.Messages>
                      {() => <TaskMessage />}
                    </ThreadPrimitive.Messages>
                  </div>
                  <ThreadPrimitive.ViewportFooter className="bg-background sticky bottom-0 mt-auto flex flex-col pb-4">
                    <ThreadPrimitive.ScrollToBottom asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={t('workbench.thread.scrollToBottom')}
                        title={t('workbench.thread.scrollToBottom')}
                        className="absolute -top-12 z-10 size-8 self-center rounded-full disabled:invisible"
                      >
                        <ArrowDownIcon />
                      </Button>
                    </ThreadPrimitive.ScrollToBottom>
                    <QueuedMessages
                      queue={task.queue}
                      onWithdraw={(id) => withdrawQueued(taskUuid, id)}
                    />
                    <ChatComposer
                      value={input}
                      onChange={setInput}
                      onSubmit={send}
                      placeholder={t('workbench.thread.placeholder')}
                      inputLabel={t('workbench.thread.inputLabel')}
                      sendLabel={t('workbench.thread.send')}
                      disabled={loading}
                      autoFocus
                      files={attached}
                      onFilesChange={setAttached}
                      trailingTools={
                        task.streaming ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="workbench-stop"
                            onClick={stop}
                            disabled={draft || stopping}
                            className="h-7 rounded-md px-2.5 text-xs"
                          >
                            {stopping ? (
                              <Loader2Icon className="size-3 animate-spin" />
                            ) : (
                              <SquareIcon className="size-3 fill-current" />
                            )}
                            {t('workbench.thread.stop')}
                          </Button>
                        ) : null
                      }
                    />
                  </ThreadPrimitive.ViewportFooter>
                </div>
              </ThreadPrimitive.Viewport>
            </ThreadPrimitive.Root>
          </div>
          <SidePanel
            open={panelOpen}
            view={newest?.view}
            live={newest?.live ?? false}
            artifacts={artifacts}
            downloading={downloading}
            onPreview={setPreviewing}
            onDownload={download}
          />
        </div>
        <ArtifactViewer
          taskUuid={taskUuid}
          artifact={previewing}
          onClose={() => setPreviewing(null)}
          downloading={
            downloading !== null && downloading === previewing?.artifact_id
          }
          onDownload={download}
        />
      </TaskFilesContext.Provider>
    </AssistantRuntimeProvider>
  );
}

function TaskMessage() {
  const role = useAuiState((s) => s.message.role);
  return role === 'user' ? <UserMessage /> : <ReplyMessage />;
}

function UserMessage() {
  const sent = useAuiState((s) => s.message.metadata.custom) as
    SentMessageData | undefined;
  const hasText = useAuiState((s) =>
    s.message.content.some((part) => part.type === 'text' && part.text),
  );
  return (
    <MessagePrimitive.Root
      data-testid="workbench-user-message"
      className="flex flex-col items-end gap-1.5"
    >
      {sent?.attachments.length ? (
        <div
          data-testid="workbench-user-attachments"
          className="flex max-w-[85%] flex-wrap justify-end gap-1.5"
        >
          {sent.attachments.map((attachment, index) => (
            <AttachmentCard
              key={`${index}:${attachment.name}`}
              attachment={attachment}
            />
          ))}
        </div>
      ) : null}
      {hasText ? (
        <div className="bg-muted text-foreground max-w-[85%] rounded-xl px-4 py-2 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
          <MessagePrimitive.Parts />
        </div>
      ) : null}
    </MessagePrimitive.Root>
  );
}

function ReplyMessage() {
  const data = useAuiState((s) => s.message.metadata.custom) as
    TurnMessageData | undefined;
  return (
    <MessagePrimitive.Root
      data-testid="workbench-reply"
      className="flex min-w-0 flex-col gap-2"
    >
      {data?.view ? <TaskTurn view={data.view} live={data.live} /> : null}
      <div className="text-foreground min-w-0 text-sm leading-relaxed empty:hidden">
        <MessagePrimitive.Parts components={{ Text: MarkdownText }} />
      </div>
      {data?.view ? <ReplyArtifacts view={data.view} /> : null}
      {data?.view && data.view.state.status !== 'running' ? (
        <ReplyFooter data={data} />
      ) : null}
    </MessagePrimitive.Root>
  );
}

/**
 * The actions under an ended reply. Only the newest turn of a task, failed or
 * stopped and sent without files, offers a retry: it sends the same text again.
 */
function ReplyFooter({ data }: { data: TurnMessageData }) {
  const { taskUuid = '' } = useParams();
  const { showError } = useWorkbench();
  const { view, turn } = data;
  const runId = view.runId;
  const retry =
    data.last &&
    !isDraft(taskUuid) &&
    view.state.status === 'error' &&
    !turn.attachments?.length;
  return (
    <ReplyActions
      text={view.reply}
      feedback={turn.feedback ?? null}
      onFeedback={
        runId
          ? (value) => setFeedback(taskUuid, runId, value).catch(showError)
          : undefined
      }
      onRetry={retry ? () => submitMessage(taskUuid, turn.text) : undefined}
    />
  );
}

/** The files the reply's run kept: streamed frames, then the listed ones by `run_id`. */
function ReplyArtifacts({ view }: { view: TurnMessageData['view'] }) {
  const files = useContext(TaskFilesContext);
  const own = runArtifacts(files.listed, view.artifacts, view.runId);
  if (!own.length) return null;
  return (
    <div
      data-testid="workbench-reply-artifacts"
      className="flex max-w-[656px] flex-wrap gap-1.5"
    >
      {own.map((artifact) => (
        <ArtifactCard
          key={artifact.artifact_id}
          artifact={artifact}
          downloading={files.downloading === artifact.artifact_id}
          onPreview={
            artifactKind(artifact) === 'other'
              ? undefined
              : () => files.preview(artifact)
          }
          onDownload={() => files.download(artifact)}
        />
      ))}
    </div>
  );
}

function LoadEarlier() {
  const { t } = useTranslation();
  const hasEarlier = useAuiState((s) => s.thread.hasEarlier);
  const loading = useAuiState((s) => s.thread.isLoadingEarlier);
  if (!hasEarlier && !loading) return null;
  return (
    <ThreadPrimitive.LoadEarlier asChild>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={loading}
        className="text-muted-foreground mb-4 self-center"
      >
        {loading ? <Loader2Icon className="animate-spin" /> : null}
        {t(
          loading
            ? 'workbench.thread.loadingEarlier'
            : 'workbench.thread.loadEarlier',
        )}
      </Button>
    </ThreadPrimitive.LoadEarlier>
  );
}

function ThreadSkeleton() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('workbench.thread.loadingConversation')}
      className="flex flex-col gap-6"
    >
      <Skeleton className="h-9 w-1/2 self-end rounded-xl" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}
