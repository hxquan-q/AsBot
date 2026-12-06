// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ArtifactsPanel.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: a page of the files all of the employee's tasks keep,
// newest first, in a table of name, task, time and size laid out like the
// workbench's schedule run table; the name opens the task page's preview, the
// task name opens the task and the button downloads through the task's content
// route; the work-product filters, live pulse and external links are dropped;
// texts are translated.
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DownloadIcon, Loader2Icon, PackageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { listAllArtifacts, type WorkbenchTaskArtifact } from '../api';
import { formatBytes } from '../artifacts';
import { artifactIcon, downloadArtifact } from '../components/artifact-card';
import { ArtifactViewer } from '../components/artifact-viewer';
import { useWorkbench } from '../context';
import { failureText } from '../errors';
import type { WorkbenchArtifact } from '../turns';

type Files =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; artifacts: WorkbenchTaskArtifact[] };

const CELL_CLASS = 'border-border border-b px-3 py-2 align-middle';
const HEAD_CLASS =
  'border-border text-muted-foreground border-b px-3 py-2 text-left text-xs font-medium whitespace-nowrap';
const ICON_BUTTON_CLASS =
  'text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:ring-ring inline-grid size-7 shrink-0 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2 disabled:cursor-wait disabled:opacity-60';

/** Every file the employee's tasks keep, across tasks. */
export default function WorkbenchFilesPage() {
  const { t, i18n } = useTranslation();
  const { showError } = useWorkbench();
  const [files, setFiles] = useState<Files>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // The viewer keeps the last file while it animates closed.
  const [opened, setOpened] = useState<WorkbenchTaskArtifact | null>(null);
  const [viewing, setViewing] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    listAllArtifacts().then(
      (artifacts) => current && setFiles({ status: 'ready', artifacts }),
      (error: unknown) => current && setFiles({ status: 'failed', error }),
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  const download = useCallback(
    (taskUuid: string, artifact: WorkbenchArtifact) => {
      setDownloading(artifact.artifact_id);
      downloadArtifact(taskUuid, artifact)
        .catch(showError)
        .finally(() => setDownloading(null));
    },
    [showError],
  );

  const time = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div
        data-testid="workbench-files"
        className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 pt-8 pb-10"
        aria-busy={files.status === 'loading'}
      >
        <div>
          <h1 className="text-xl font-semibold">
            {t('workbench.files.title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('workbench.files.description')}
          </p>
        </div>
        {files.status === 'loading' ? (
          <p
            role="status"
            className="text-muted-foreground flex items-center justify-center gap-2 py-10 text-sm"
          >
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            {t('workbench.files.loading')}
          </p>
        ) : files.status === 'failed' ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 py-10 text-sm"
          >
            <p className="text-destructive">{failureText(t, files.error)}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setFiles({ status: 'loading' });
                setAttempt((value) => value + 1);
              }}
            >
              {t('workbench.files.retry')}
            </Button>
          </div>
        ) : !files.artifacts.length ? (
          <div
            data-testid="workbench-files-empty"
            className="border-border rounded-xl border border-dashed px-6 py-10 text-center"
          >
            <PackageIcon
              className="text-muted-foreground/40 mx-auto mb-3 size-8"
              aria-hidden="true"
            />
            <p className="text-muted-foreground text-sm">
              {t('workbench.files.empty')}
            </p>
          </div>
        ) : (
          <div className="border-border relative overflow-x-auto rounded-xl border">
            <table className="w-full border-collapse text-sm">
              <thead className="bg-muted/60">
                <tr>
                  <th scope="col" className={HEAD_CLASS}>
                    {t('workbench.files.name')}
                  </th>
                  <th scope="col" className={HEAD_CLASS}>
                    {t('workbench.files.task')}
                  </th>
                  <th scope="col" className={HEAD_CLASS}>
                    {t('workbench.files.time')}
                  </th>
                  <th scope="col" className={`${HEAD_CLASS} text-right`}>
                    {t('workbench.files.size')}
                  </th>
                  <th scope="col" className={HEAD_CLASS}>
                    <span className="sr-only">
                      {t('workbench.artifact.downloadShort')}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {files.artifacts.map((artifact) => {
                  const Icon = artifactIcon(artifact);
                  const created = Date.parse(artifact.created_at);
                  const busy = downloading === artifact.artifact_id;
                  const taskTitle =
                    artifact.task_title || t('workbench.tasks.untitled');
                  return (
                    <tr
                      key={`${artifact.task_uuid}/${artifact.artifact_id}`}
                      data-testid="workbench-file-row"
                      data-artifact-id={artifact.artifact_id}
                      className="even:bg-muted/30 [&:last-child>td]:border-b-0"
                    >
                      <td className={`${CELL_CLASS} max-w-0 min-w-48`}>
                        <button
                          type="button"
                          onClick={() => {
                            setOpened(artifact);
                            setViewing(true);
                          }}
                          aria-label={t('workbench.artifact.preview', {
                            name: artifact.name,
                          })}
                          className="hover:text-primary flex w-full min-w-0 items-center gap-2 text-left font-medium"
                        >
                          <Icon
                            className="text-muted-foreground size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate" title={artifact.name}>
                            {artifact.name}
                          </span>
                        </button>
                      </td>
                      <td className={`${CELL_CLASS} max-w-0 min-w-32`}>
                        <Link
                          to={`/workbench/tasks/${artifact.task_uuid}`}
                          data-testid="workbench-file-task"
                          title={taskTitle}
                          className="text-muted-foreground hover:text-foreground block truncate text-xs hover:underline"
                        >
                          {taskTitle}
                        </Link>
                      </td>
                      <td
                        className={`${CELL_CLASS} text-muted-foreground text-xs whitespace-nowrap tabular-nums`}
                      >
                        {Number.isNaN(created) ? '—' : time.format(created)}
                      </td>
                      <td
                        className={`${CELL_CLASS} text-muted-foreground text-right text-xs whitespace-nowrap tabular-nums`}
                      >
                        {formatBytes(artifact.size)}
                      </td>
                      <td className={`${CELL_CLASS} w-10 text-right`}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => download(artifact.task_uuid, artifact)}
                          aria-label={t(
                            busy
                              ? 'workbench.artifact.downloading'
                              : 'workbench.artifact.download',
                            { name: artifact.name },
                          )}
                          title={t(
                            busy
                              ? 'workbench.artifact.downloading'
                              : 'workbench.artifact.download',
                            { name: artifact.name },
                          )}
                          className={ICON_BUTTON_CLASS}
                        >
                          {busy ? (
                            <Loader2Icon
                              className="size-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <DownloadIcon
                              className="size-4"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ArtifactViewer
        taskUuid={opened?.task_uuid ?? ''}
        artifact={viewing ? opened : null}
        onClose={() => setViewing(false)}
        downloading={downloading === opened?.artifact_id}
        onDownload={(artifact) => download(opened?.task_uuid ?? '', artifact)}
      />
    </div>
  );
}
