import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  ChevronRight,
  Loader2,
  Paperclip,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import { httpClient } from '@/app/infra/http/HttpClient';
import {
  WorkbenchError,
  type ArtifactFetcher,
  type WorkbenchTask,
} from '@/app/workbench/api';
import { artifactKind, runArtifacts } from '@/app/workbench/artifacts';
import {
  ArtifactCard,
  useArtifactDownload,
} from '@/app/workbench/components/artifact-card';
import { ArtifactViewer } from '@/app/workbench/components/artifact-viewer';
import { TaskTurn } from '@/app/workbench/components/task-turn';
import { failureText } from '@/app/workbench/errors';
import {
  mergeTurn,
  turnEnded,
  type WorkbenchArtifact,
  type WorkbenchFeedback,
  type WorkbenchTurn,
} from '@/app/workbench/turns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import '@/styles/github-markdown.css';
import { errorMessage, formatTime } from './helpers';

/** The employee whose tasks the sheet shows. */
export interface EmployeeRef {
  user_id: string;
  user_name: string;
  /** The task whose conversation the sheet opens on, if any. */
  task_uuid?: string;
}

// The codes the admin task routes answer with when the employee or the task is gone.
const KNOWN_ERRORS: Record<string, string> = {
  employee_not_found: 'employeesAdmin.tasks.employeeNotFound',
  task_not_found: 'employeesAdmin.tasks.taskNotFound',
};

/** The text key of a failed load: the known error code's, else `fallback`. */
function failureKey(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  return (typeof code === 'string' && KNOWN_ERRORS[code]) || fallback;
}

/**
 * A failed file read as the workbench viewer reads it: the server's code when
 * it sent one (a blob body leaves only the HTTP status), else not found or a
 * lost connection.
 */
function artifactFailure(error: unknown): WorkbenchError {
  const { code, msg } = (error ?? {}) as { code?: unknown; msg?: unknown };
  const status = typeof code === 'number' ? code : 0;
  const text = typeof msg === 'string' ? msg : '';
  if (typeof code === 'string') return new WorkbenchError(status, code, text);
  if (status === 404)
    return new WorkbenchError(status, 'artifact_not_found', text);
  if (status <= 0) return new WorkbenchError(status, 'network', text);
  return new WorkbenchError(status, 'unknown', text);
}

function Failure({ error, fallback }: { error: unknown; fallback: string }) {
  const { t } = useTranslation();
  const key = failureKey(error, fallback);
  return (
    <div className="flex flex-col items-center gap-1 px-5 py-10 text-center text-sm text-muted-foreground">
      <span>{t(key)}</span>
      {key === fallback && errorMessage(error) && (
        <span className="text-xs">{errorMessage(error)}</span>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-10 text-muted-foreground">
      <Loader2 className="size-5 animate-spin" />
    </div>
  );
}

function TaskStatus({ status }: { status: WorkbenchTask['status'] }) {
  const { t } = useTranslation();
  if (!status) return null;
  return (
    <Badge status={status}>{t(`employeesAdmin.tasks.status.${status}`)}</Badge>
  );
}

/** An employee's workbench tasks and, for the one picked, its conversation; read-only. */
export default function EmployeeTasksSheet({
  employee,
  onClose,
}: {
  employee: EmployeeRef | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Keep the last employee on screen while the sheet slides out.
  const [shown, setShown] = useState(employee);
  if (employee && employee !== shown) setShown(employee);

  return (
    <Sheet open={employee !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl"
      >
        <SheetHeader className="border-b p-5">
          <SheetTitle>
            {t('employeesAdmin.tasks.title', {
              name: shown ? shown.user_name || shown.user_id : '',
            })}
          </SheetTitle>
          <SheetDescription>
            {t('employeesAdmin.tasks.description')}
          </SheetDescription>
        </SheetHeader>
        {shown && (
          <EmployeeTasks
            key={`${shown.user_id}/${shown.task_uuid ?? ''}`}
            userId={shown.user_id}
            taskUuid={shown.task_uuid}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function EmployeeTasks({
  userId,
  taskUuid,
}: {
  userId: string;
  taskUuid?: string;
}) {
  const { t } = useTranslation();
  const { bots } = useSidebarData();
  const [tasks, setTasks] = useState<WorkbenchTask[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<WorkbenchTask | null>(null);

  useEffect(() => {
    httpClient
      .getWorkbenchEmployeeTasks(userId)
      .then((res) => {
        setTasks(res.tasks);
        // Opened on a task: show its conversation; back leads to the list.
        if (taskUuid) {
          setSelected(res.tasks.find((task) => task.uuid === taskUuid) ?? null);
        }
      })
      .catch(setError);
  }, [userId, taskUuid]);

  const botName = (uuid: string) =>
    bots.find((bot) => bot.id === uuid)?.name ?? '—';
  const title = (task: WorkbenchTask) =>
    task.title || t('workbench.tasks.untitled');

  if (selected) {
    return (
      <TaskConversation
        userId={userId}
        task={selected}
        title={title(selected)}
        botName={botName(selected.bot_uuid)}
        onBack={() => setSelected(null)}
      />
    );
  }
  if (error)
    return <Failure error={error} fallback="employeesAdmin.tasks.loadError" />;
  if (tasks === null) return <Loading />;
  if (tasks.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-sm text-muted-foreground">
        {t('employeesAdmin.tasks.empty')}
      </p>
    );
  }
  // The server lists them newest first.
  return (
    <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
      {tasks.map((task) => (
        <li key={task.uuid}>
          <button
            type="button"
            className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/50"
            onClick={() => setSelected(task)}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate text-sm font-medium">
                {title(task)}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {botName(task.bot_uuid)} ·{' '}
                {t('employeesAdmin.tasks.updated', {
                  time: formatTime(task.updated_at),
                })}
              </span>
            </span>
            <TaskStatus status={task.status} />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function TaskConversation({
  userId,
  task,
  title,
  botName,
  onBack,
}: {
  userId: string;
  task: WorkbenchTask;
  title: string;
  botName: string;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [turns, setTurns] = useState<WorkbenchTurn[] | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [files, setFiles] = useState<WorkbenchArtifact[]>([]);
  const [previewing, setPreviewing] = useState<WorkbenchArtifact | null>(null);

  useEffect(() => {
    httpClient
      .getWorkbenchEmployeeTaskHistory(userId, task.uuid)
      .then((page) => {
        setTurns(page.turns);
        setNextBefore(page.next_before);
      })
      .catch(setError);
  }, [userId, task.uuid]);

  useEffect(() => {
    httpClient
      .getWorkbenchEmployeeTaskArtifacts(userId, task.uuid)
      .then((res) => setFiles(res.artifacts))
      // The conversation still reads without its files.
      .catch(() => toast.error(t('employeesAdmin.tasks.filesLoadError')));
  }, [userId, task.uuid, t]);

  const fetchContent = useCallback<ArtifactFetcher>(
    (artifactId, inline) =>
      httpClient
        .getWorkbenchEmployeeTaskArtifactContent(
          userId,
          task.uuid,
          artifactId,
          inline,
        )
        .catch((failure: unknown) => Promise.reject(artifactFailure(failure))),
    [userId, task.uuid],
  );
  const showDownloadError = useCallback(
    (failure: unknown) => toast.error(failureText(t, failure)),
    [t],
  );
  const { downloading, download } = useArtifactDownload(
    task.uuid,
    showDownloadError,
    fetchContent,
  );

  function loadEarlier() {
    if (!nextBefore) return;
    setLoadingEarlier(true);
    httpClient
      .getWorkbenchEmployeeTaskHistory(userId, task.uuid, nextBefore)
      .then((page) => {
        // Pages go from newest to oldest; each page is oldest first.
        setTurns((current) => [...page.turns, ...(current ?? [])]);
        setNextBefore(page.next_before);
      })
      .catch((failure) => {
        const key = failureKey(failure, 'employeesAdmin.tasks.historyError');
        toast.error(t(key), {
          description:
            key === 'employeesAdmin.tasks.historyError'
              ? errorMessage(failure)
              : undefined,
        });
      })
      .finally(() => setLoadingEarlier(false));
  }

  const last = turns ? turns.length - 1 : -1;

  return (
    <>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft />
          {t('employeesAdmin.tasks.back')}
        </Button>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {botName}
          </span>
        </span>
        <TaskStatus status={task.status} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {error ? (
          <Failure error={error} fallback="employeesAdmin.tasks.historyError" />
        ) : turns === null ? (
          <Loading />
        ) : turns.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {t('employeesAdmin.tasks.noTurns')}
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            {nextBefore && (
              <Button
                variant="ghost"
                size="sm"
                className="self-center"
                disabled={loadingEarlier}
                onClick={loadEarlier}
              >
                {loadingEarlier && <Loader2 className="animate-spin" />}
                {t('employeesAdmin.tasks.loadEarlier')}
              </Button>
            )}
            {turns.map((turn, index) => (
              <ReadOnlyTurn
                key={turn.event_id ?? index}
                turn={turn}
                // The run the task list reports as running is the newest turn,
                // which has no terminal frame yet; any other unended turn was cut off.
                live={
                  index === last &&
                  task.status === 'running' &&
                  !turnEnded(turn)
                }
                files={files}
                downloading={downloading}
                onPreview={setPreviewing}
                onDownload={download}
              />
            ))}
          </div>
        )}
      </div>
      <ArtifactViewer
        taskUuid={task.uuid}
        artifact={previewing}
        onClose={() => setPreviewing(null)}
        downloading={downloading === previewing?.artifact_id}
        onDownload={download}
        fetchContent={fetchContent}
      />
    </>
  );
}

function ReadOnlyTurn({
  turn,
  live,
  files,
  downloading,
  onPreview,
  onDownload,
}: {
  turn: WorkbenchTurn;
  live: boolean;
  /** The task's kept files; each turn shows those its run made. */
  files: WorkbenchArtifact[];
  downloading: string | null;
  onPreview: (artifact: WorkbenchArtifact) => void;
  onDownload: (artifact: WorkbenchArtifact) => void;
}) {
  const view = useMemo(() => mergeTurn(turn), [turn]);
  const attachments = turn.attachments ?? [];
  const own = runArtifacts(files, view.artifacts, view.runId);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col items-end gap-1.5">
        {turn.created_at && (
          <span className="text-xs text-muted-foreground">
            {formatTime(turn.created_at)}
          </span>
        )}
        {attachments.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            {attachments.map((file, index) => (
              <span
                key={`${index}:${file.name}`}
                title={file.name}
                className="flex max-w-60 items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
              >
                <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{file.name}</span>
              </span>
            ))}
          </div>
        )}
        {turn.text && (
          <div className="max-w-[85%] rounded-xl bg-muted px-4 py-2 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
            {turn.text}
          </div>
        )}
      </div>
      <TaskTurn view={view} live={live} />
      {view.reply && <ReplyMarkdown text={view.reply} />}
      {own.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {own.map((artifact) => (
            <ArtifactCard
              key={artifact.artifact_id}
              artifact={artifact}
              downloading={downloading === artifact.artifact_id}
              onPreview={
                artifactKind(artifact) === 'other'
                  ? undefined
                  : () => onPreview(artifact)
              }
              onDownload={() => onDownload(artifact)}
            />
          ))}
        </div>
      )}
      {turn.feedback && <Rating feedback={turn.feedback} />}
    </div>
  );
}

function ReplyMarkdown({ text }: { text: string }) {
  return (
    <div className="markdown-body min-w-0 text-sm!">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          ul: ({ children }) => <ul className="list-disc">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal">{children}</ol>,
          // A reply is written by a model that read business data. An image
          // address it was tricked into writing would send that data out as
          // soon as the reply is shown.
          img: () => null,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function Rating({ feedback }: { feedback: WorkbenchFeedback }) {
  const { t } = useTranslation();
  const Icon = feedback === 'like' ? ThumbsUp : ThumbsDown;
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Icon className="size-3.5" />
      {t(
        feedback === 'like'
          ? 'employeesAdmin.tasks.liked'
          : 'employeesAdmin.tasks.disliked',
      )}
    </span>
  );
}
