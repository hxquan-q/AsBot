// The thread root, viewport, message group, footer, `UserMessage`,
// `AssistantMessage`, `ThreadLoadEarlier`, `ThreadScrollToBottom` and
// `ThreadHistorySkeleton` are the assistant-ui registry `thread.tsx`
// (https://github.com/assistant-ui/assistant-ui, MIT License, see
// ../../../components/assistant-ui/LICENSE).
// Modified for AsBot: the messages come from the workbench task store through
// the external store runtime; the header, message layout and side panel follow
// the approved cobalt task draft (dev-docs/digital-employee/
// frontend-baseline.md, wb4); the reply's parts are the registry thread's
// grouped parts (`components/reply-parts.tsx`); the registry's
// `content-visibility: auto` is dropped; texts are translated.
import {
  createContext,
  type CSSProperties,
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
  ChevronRightIcon,
  DownloadIcon,
  Loader2Icon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  SquareIcon,
  UserRoundIcon,
} from 'lucide-react';
import { TooltipIconButton } from '@/components/assistant-ui/elements/tooltip-icon-button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ShellHeader } from '@/components/shell/shell-header';
import { cn } from '@/lib/utils';
import { markTaskRead, WorkbenchError, type WorkbenchBot } from '../api';
import { artifactKind, mergeArtifacts, runArtifacts } from '../artifacts';
import {
  ArtifactCard,
  AttachmentCard,
  useArtifactDownload,
} from '../components/artifact-card';
import { ArtifactViewer } from '../components/artifact-viewer';
import { ChatComposer, COMPOSER_VARS } from '../components/chat-composer';
import { EmployeeIcon } from '../components/employee-icon';
import { QueuedMessages } from '../components/queued-messages';
import { ReplyActions } from '../components/reply-actions';
import { ReplyParts, ReplyStatus } from '../components/reply-parts';
import { SidePanel, type PanelTab } from '../components/side-panel';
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
// From this width the side panel shows beside the conversation.
const WIDE_QUERY = '(min-width: 1024px)';

/**
 * The registry thread root's variables: the column width, as wide as the
 * WorkBuddy reply column, and the composer's look.
 */
const THREAD_VARS = {
  '--thread-max-width': '48rem',
  ...COMPOSER_VARS,
} as CSSProperties;
const NO_ARTIFACTS: WorkbenchArtifact[] = [];
/** The draft's framed square buttons in the task header. */
const HEADER_BUTTON_CLASS =
  'text-muted-foreground hover:text-foreground size-8 rounded-lg shadow-none';

/** The task's files for the replies: the server's list and the file actions. */
interface TaskFiles {
  listed: WorkbenchArtifact[];
  /** How many files the task keeps in all, for the link to the panel's list. */
  total: number;
  downloading: string | null;
  preview: (artifact: WorkbenchArtifact) => void;
  download: (artifact: WorkbenchArtifact) => void;
  showAll: () => void;
}

/** The digital employee the task is with, for the avatar beside each reply. */
const ReplyBotContext = createContext<WorkbenchBot | undefined>(undefined);

const TaskFilesContext = createContext<TaskFiles>({
  listed: NO_ARTIFACTS,
  total: 0,
  downloading: null,
  preview: () => {},
  download: () => {},
  showAll: () => {},
});

/**
 * A task's conversation, laid out as the approved cobalt task draft
 * (dev-docs/digital-employee/frontend-baseline.md, wb4): the employee's
 * portrait, the task title and the employee's name in the header; the
 * employee's bubbles on the light cobalt fill with their avatar, the replies
 * beside the digital employee's portrait with their reasoning, tool calls and
 * text in run order, the text on a light card, and the file cards; the
 * one-row composer; the side panel
 * closed until a file card or the header button opens it. The thread, its
 * messages and controls are the assistant-ui registry thread
 * (https://github.com/assistant-ui/assistant-ui, MIT License, see
 * ../../../components/assistant-ui/LICENSE). Drafts stand for a task being
 * created from the home page and move to the task's own address once it
 * exists.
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
    void markTaskRead(taskUuid).then(() => {
      if (unread) patchTask(taskUuid, { unread: false });
    }, showError);
  }, [taskUuid, inList, unread, visible, patchTask, showError]);

  const [input, setInput] = useState('');
  const [attached, setAttached] = useState<File[]>([]);
  // Closed until the employee opens it, as the reference task page.
  const [panelOpen, setPanelOpen] = useState(
    () => localStorage.getItem(PANEL_OPEN_KEY) === '1',
  );
  const [panelTab, setPanelTab] = useState<PanelTab>('progress');
  // The file the side panel shows instead of its tabs.
  const [inPane, setInPane] = useState<WorkbenchArtifact | null>(null);
  const showPanel = (open: boolean) => {
    localStorage.setItem(PANEL_OPEN_KEY, open ? '1' : '0');
    setPanelOpen(open);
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
  const bot = bots?.find((item) => item.uuid === listedTask?.bot_uuid);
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
    () => ({
      listed,
      total: artifacts.length,
      downloading,
      // Beside the conversation where the side panel shows, else in a dialog.
      preview: (artifact) => {
        if (window.matchMedia(WIDE_QUERY).matches) {
          setInPane(artifact);
          setPanelOpen(true);
        } else setPreviewing(artifact);
      },
      download,
      showAll: () => {
        setInPane(null);
        setPanelTab('artifacts');
        localStorage.setItem(PANEL_OPEN_KEY, '1');
        setPanelOpen(true);
      },
    }),
    [listed, artifacts.length, downloading, download],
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
        assistant: bot?.name || t('workbench.nav.bots'),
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
      <ReplyBotContext.Provider value={bot}>
        <TaskFilesContext.Provider value={files}>
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <ShellHeader
                className="h-16 gap-3 sm:px-6"
                actions={
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={exportMarkdown}
                      disabled={draft || loading || exporting}
                      aria-label={t('workbench.thread.export')}
                      title={t('workbench.thread.export')}
                      data-testid="workbench-task-export"
                      className={HEADER_BUTTON_CLASS}
                    >
                      {exporting ? (
                        <Loader2Icon className="animate-spin motion-reduce:animate-none" />
                      ) : (
                        <DownloadIcon />
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => showPanel(!panelOpen)}
                      aria-pressed={panelOpen}
                      aria-label={t(
                        panelOpen
                          ? 'workbench.panel.hide'
                          : 'workbench.panel.show',
                      )}
                      title={t(
                        panelOpen
                          ? 'workbench.panel.hide'
                          : 'workbench.panel.show',
                      )}
                      className={cn(
                        HEADER_BUTTON_CLASS,
                        'hidden lg:inline-flex',
                      )}
                    >
                      {panelOpen ? (
                        <PanelRightCloseIcon />
                      ) : (
                        <PanelRightOpenIcon />
                      )}
                    </Button>
                  </>
                }
              >
                <EmployeeIcon bot={bot} size="lg" className="size-10" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <h1
                    data-testid="workbench-task-title"
                    className="truncate text-base leading-snug font-semibold"
                    title={title}
                  >
                    {title}
                  </h1>
                  {bot ? (
                    <p className="text-muted-foreground truncate text-xs">
                      {bot.name}
                    </p>
                  ) : null}
                </div>
              </ShellHeader>
              <ThreadPrimitive.Root
                className="aui-root aui-thread-root bg-background @container flex min-h-0 flex-1 flex-col"
                style={THREAD_VARS}
              >
                <ThreadPrimitive.Viewport
                  turnAnchor="top"
                  data-testid="workbench-thread"
                  data-slot="aui_thread-viewport"
                  className="relative flex min-h-0 flex-1 flex-col overflow-x-auto overflow-y-scroll scroll-smooth"
                >
                  <div className="mx-auto flex w-full max-w-(--thread-max-width) flex-1 flex-col px-4 pt-4">
                    {loading ? <ThreadHistorySkeleton /> : null}
                    <ThreadLoadEarlier />
                    <div
                      data-slot="aui_message-group"
                      className="mb-14 flex flex-col gap-y-6 empty:hidden"
                    >
                      <ThreadPrimitive.Messages>
                        {() => <TaskMessage />}
                      </ThreadPrimitive.Messages>
                    </div>
                    <ThreadPrimitive.ViewportFooter className="aui-thread-viewport-footer bg-background sticky bottom-0 mt-auto flex flex-col gap-4 overflow-visible rounded-t-(--composer-radius) pb-3 md:pb-4">
                      <ThreadScrollToBottom />
                      <div className="flex flex-col">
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
                          variant="inline"
                          trailingTools={
                            task.streaming ? (
                              <Button
                                type="button"
                                variant="default"
                                size="icon"
                                data-testid="workbench-stop"
                                onClick={stop}
                                disabled={draft || stopping}
                                aria-label={t('workbench.thread.stop')}
                                title={t('workbench.thread.stop')}
                                className="aui-composer-cancel size-9 rounded-xl"
                              >
                                {stopping ? (
                                  <Loader2Icon className="size-3.5 animate-spin motion-reduce:animate-none" />
                                ) : (
                                  <SquareIcon className="size-3.5 fill-current" />
                                )}
                              </Button>
                            ) : null
                          }
                        />
                        <p
                          data-testid="workbench-disclaimer"
                          className="text-muted-foreground mt-2 text-center text-xs"
                        >
                          {t('workbench.thread.disclaimer')}
                        </p>
                      </div>
                    </ThreadPrimitive.ViewportFooter>
                  </div>
                </ThreadPrimitive.Viewport>
              </ThreadPrimitive.Root>
            </div>
            <SidePanel
              open={panelOpen}
              tab={panelTab}
              onTabChange={setPanelTab}
              taskUuid={taskUuid}
              previewing={inPane}
              onClosePreview={() => setInPane(null)}
              view={newest?.view}
              live={newest?.live ?? false}
              artifacts={artifacts}
              downloading={downloading}
              onPreview={setInPane}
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
      </ReplyBotContext.Provider>
    </AssistantRuntimeProvider>
  );
}

function TaskMessage() {
  const role = useAuiState((s) => s.message.role);
  return role === 'user' ? <UserMessage /> : <ReplyMessage />;
}

/**
 * The registry thread's `UserMessage`: a bubble at the end of the column, on
 * the draft's light cobalt fill with the employee's avatar beside it.
 * Both messages drop the registry's `content-visibility: auto`: with the
 * estimated heights of unpainted messages, opening a task stopped short of
 * the newest reply.
 */
function UserMessage() {
  const { me } = useWorkbench();
  const sent = useAuiState((s) => s.message.metadata.custom) as
    SentMessageData | undefined;
  const hasText = useAuiState((s) =>
    s.message.content.some((part) => part.type === 'text' && part.text),
  );
  const initial = Array.from(me?.user_name ?? '')[0]?.toUpperCase();
  return (
    <MessagePrimitive.Root
      data-testid="workbench-user-message"
      data-slot="aui_user-message-root"
      data-role="user"
      className="fade-in slide-in-from-bottom-1 animate-in flex justify-end gap-3 ps-12 duration-150 motion-reduce:animate-none sm:ps-20"
    >
      <div className="flex min-w-0 flex-col items-end gap-2">
        {sent?.attachments.length ? (
          <div
            data-testid="workbench-user-attachments"
            className="aui-user-message-attachments-end flex w-full flex-row flex-wrap justify-end gap-2 empty:hidden"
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
          <div className="aui-user-message-content bg-bubble text-bubble-foreground max-w-full rounded-2xl px-4 py-2.5 whitespace-pre-wrap wrap-break-word empty:hidden">
            <MessagePrimitive.Parts />
          </div>
        ) : null}
      </div>
      <Avatar aria-hidden="true" className="hidden size-8 shrink-0 sm:flex">
        <AvatarFallback className="bg-primary text-primary-foreground text-xs font-medium">
          {initial ?? <UserRoundIcon className="size-4" />}
        </AvatarFallback>
      </Avatar>
    </MessagePrimitive.Root>
  );
}

/**
 * The registry thread's `AssistantMessage`: the reply beside the digital
 * employee's portrait, the action bar under it, the bar's room taken out of
 * the gap to the next message. The run's reasoning, tool calls and text come
 * in the order it produced them (`ReplyParts`), then how a run that did not
 * complete ended and the files the run kept.
 */
function ReplyMessage() {
  const bot = useContext(ReplyBotContext);
  const data = useAuiState((s) => s.message.metadata.custom) as
    TurnMessageData | undefined;
  return (
    <MessagePrimitive.Root
      data-testid="workbench-reply"
      data-slot="aui_assistant-message-root"
      data-role="assistant"
      className="fade-in slide-in-from-bottom-1 animate-in relative -mb-7.5 grid grid-cols-[minmax(0,1fr)] gap-x-3 pb-7.5 duration-150 motion-reduce:animate-none sm:grid-cols-[32px_minmax(0,1fr)]"
    >
      <EmployeeIcon
        bot={bot}
        size="md"
        className="row-span-2 hidden sm:block"
      />
      <div
        data-slot="aui_assistant-message-content"
        className="text-foreground flex min-w-0 flex-col items-start gap-3 leading-relaxed wrap-break-word"
      >
        {data ? (
          <>
            <ReplyParts data={data} />
            <ReplyStatus view={data.view} live={data.live} />
            <ReplyArtifacts view={data.view} />
          </>
        ) : null}
      </div>
      <div
        data-slot="aui_assistant-message-footer"
        className="flex min-h-7.5 items-center pt-1.5 sm:col-start-2"
      >
        {data?.view && data.view.state.status !== 'running' ? (
          <ReplyFooter data={data} />
        ) : null}
      </div>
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

/**
 * The files the reply's run kept (streamed frames, then the listed ones by
 * `run_id`), each a card, and the reference's link to all of the task's files
 * in the side panel.
 */
function ReplyArtifacts({ view }: { view: TurnMessageData['view'] }) {
  const { t } = useTranslation();
  const files = useContext(TaskFilesContext);
  const own = runArtifacts(files.listed, view.artifacts, view.runId);
  if (!own.length) return null;
  return (
    <div
      data-testid="workbench-reply-artifacts"
      className="flex w-full flex-col items-start gap-2"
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
      {/* The side panel shows from 1024px. */}
      <button
        type="button"
        data-testid="workbench-show-artifacts"
        onClick={files.showAll}
        className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring/50 -ms-2 mt-0.5 hidden items-center gap-0.5 rounded-lg px-2 py-1 text-sm transition-colors outline-none focus-visible:ring-2 lg:inline-flex"
      >
        {t('workbench.panel.allArtifacts', { count: files.total })}
        <ChevronRightIcon className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** The registry thread's `ThreadLoadEarlier`. */
function ThreadLoadEarlier() {
  const { t } = useTranslation();
  const visible = useAuiState(
    (s) => s.thread.hasEarlier || s.thread.isLoadingEarlier,
  );
  const loading = useAuiState((s) => s.thread.isLoadingEarlier);
  return (
    <>
      <span role="status" className="sr-only">
        {loading ? t('workbench.thread.loadingEarlier') : ''}
      </span>
      {visible ? (
        <ThreadPrimitive.LoadEarlier asChild>
          <Button
            variant="ghost"
            size="sm"
            data-slot="aui_thread-load-earlier"
            className="aui-thread-load-earlier text-muted-foreground mb-6 self-center rounded-full"
          >
            <span
              className={cn(loading && 'shimmer motion-reduce:animate-none')}
            >
              {loading
                ? t('workbench.thread.loadingEarlier')
                : t('workbench.thread.loadEarlier')}
            </span>
          </Button>
        </ThreadPrimitive.LoadEarlier>
      ) : null}
    </>
  );
}

/** The registry thread's `ThreadScrollToBottom`. */
function ThreadScrollToBottom() {
  const { t } = useTranslation();
  return (
    <ThreadPrimitive.ScrollToBottom asChild>
      <TooltipIconButton
        tooltip={t('workbench.thread.scrollToBottom')}
        variant="outline"
        className="aui-thread-scroll-to-bottom dark:border-border dark:bg-background dark:hover:bg-accent absolute -top-12 z-10 self-center rounded-full p-4 disabled:invisible"
      >
        <ArrowDownIcon />
      </TooltipIconButton>
    </ThreadPrimitive.ScrollToBottom>
  );
}

/** The registry thread's `ThreadHistorySkeleton`. */
function ThreadHistorySkeleton() {
  const { t } = useTranslation();
  return (
    <div
      data-slot="aui_thread-history-skeleton"
      role="status"
      aria-label={t('workbench.thread.loadingConversation')}
      className="animate-in fade-in fill-mode-both flex flex-col gap-y-6 [animation-delay:150ms] [animation-duration:200ms] motion-reduce:animate-none"
    >
      <Skeleton className="ml-auto h-9 w-2/5 rounded-xl motion-reduce:animate-none" />
      <div className="flex flex-col gap-y-2">
        <Skeleton className="h-4 w-11/12 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-4/5 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-3/5 motion-reduce:animate-none" />
      </div>
      <Skeleton className="ml-auto h-9 w-1/3 rounded-xl motion-reduce:animate-none" />
      <div className="flex flex-col gap-y-2">
        <Skeleton className="h-4 w-10/12 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-2/3 motion-reduce:animate-none" />
      </div>
    </div>
  );
}
