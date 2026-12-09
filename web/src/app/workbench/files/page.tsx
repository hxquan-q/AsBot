// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ArtifactsPanel.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: a page of the files all of the employee's tasks keep,
// newest first, in the shared page frame as the WorkBuddy library page: a
// compact search over names and tasks in the title row, file-type segments
// under it and a thin-line table of name, task, time and size built from the
// shadcn `Table` (MIT), each name on a tile in its type's colour; the row opens
// the task page's preview, the task name opens the task and the button
// downloads through the task's content route; the live pulse and external
// links are dropped; texts are translated.
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  DownloadIcon,
  Loader2Icon,
  PackageIcon,
  SearchIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { TooltipIconButton } from '@/components/assistant-ui/elements/tooltip-icon-button';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PageFilters, ResetListFilters } from '@/components/page/page-controls';
import { listAllArtifacts, type WorkbenchTaskArtifact } from '../api';
import { artifactKind, formatBytes } from '../artifacts';
import {
  ArtifactTypeIcon,
  downloadArtifact,
} from '../components/artifact-card';
import { ArtifactViewer } from '../components/artifact-viewer';
import { EmptyState } from '@/components/page/empty-state';
import { TitleSearch, WorkbenchPage } from '../components/workbench-page';
import { useWorkbench } from '../context';
import { failureText } from '../errors';
import type { WorkbenchArtifact } from '../turns';

type Files =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; artifacts: WorkbenchTaskArtifact[] };

const FILE_TYPES = ['documents', 'sheets', 'web', 'images', 'other'] as const;
type FileType = (typeof FILE_TYPES)[number];
const TYPE_LABEL = {
  documents: 'workbench.files.typeDocuments',
  sheets: 'workbench.files.typeSheets',
  web: 'workbench.files.typeWeb',
  images: 'workbench.files.typeImages',
  other: 'workbench.files.typeOther',
} as const;

/** The segment a file is listed under. */
function fileType(artifact: WorkbenchTaskArtifact): FileType {
  const kind = artifactKind(artifact);
  if (kind === 'html') return 'web';
  if (kind === 'image') return 'images';
  if (kind === 'csv' || /\.(xlsx?|ods)$/i.test(artifact.name)) return 'sheets';
  if (
    kind === 'text' ||
    kind === 'pdf' ||
    /\.(docx?|odt|pptx?|rtf)$/i.test(artifact.name)
  )
    return 'documents';
  return 'other';
}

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
  const [search, setSearch] = useState('');
  const [type, setType] = useState<FileType | 'all'>('all');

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

  const term = search.trim().toLowerCase();
  const all = files.status === 'ready' ? files.artifacts : [];
  const present = FILE_TYPES.filter((value) =>
    all.some((artifact) => fileType(artifact) === value),
  );
  const shown = all.filter(
    (artifact) =>
      (type === 'all' || fileType(artifact) === type) &&
      (!term ||
        `${artifact.name} ${artifact.task_title ?? ''}`
          .toLowerCase()
          .includes(term)),
  );
  const open = (artifact: WorkbenchTaskArtifact) => {
    setOpened(artifact);
    setViewing(true);
  };

  return (
    <WorkbenchPage
      title={t('workbench.files.title')}
      testId="workbench-files"
      busy={files.status === 'loading'}
      actions={
        all.length ? (
          <TitleSearch
            value={search}
            onChange={setSearch}
            label={t('workbench.files.search')}
          />
        ) : null
      }
    >
      {present.length > 1 ? (
        <PageFilters
          label={t('workbench.files.types')}
          value={type}
          onChange={setType}
          options={[
            { value: 'all', label: t('workbench.files.typeAll') },
            ...present.map((value) => ({
              value,
              label: t(TYPE_LABEL[value]),
            })),
          ]}
        />
      ) : null}
      {files.status === 'loading' ? (
        <div
          role="status"
          aria-label={t('workbench.files.loading')}
          className="flex flex-col gap-2"
        >
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex items-center gap-3 px-3 py-2.5">
              <Skeleton className="size-8 rounded-lg" />
              <Skeleton className="h-4 flex-1 rounded-md" />
              <Skeleton className="hidden h-4 w-24 rounded-md sm:block" />
              <Skeleton className="h-4 w-12 rounded-md" />
            </div>
          ))}
        </div>
      ) : files.status === 'failed' ? (
        <EmptyState
          failed
          icon={TriangleAlertIcon}
          title={failureText(t, files.error)}
          action={
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              onClick={() => {
                setFiles({ status: 'loading' });
                setAttempt((value) => value + 1);
              }}
            >
              {t('workbench.files.retry')}
            </Button>
          }
        />
      ) : !shown.length ? (
        <EmptyState
          action={
            all.length ? (
              <ResetListFilters
                onReset={() => {
                  setSearch('');
                  setType('all');
                }}
              />
            ) : undefined
          }
          testId="workbench-files-empty"
          icon={all.length ? SearchIcon : PackageIcon}
          title={
            all.length
              ? t('workbench.files.noMatch')
              : t('workbench.files.empty')
          }
          description={
            all.length
              ? t('workbench.empty.noMatchHint')
              : t('workbench.empty.filesHint')
          }
        />
      ) : (
        <div className="border-border/70 border-t">
          <Table>
            <TableHeader>
              <TableRow className="text-muted-foreground hover:bg-transparent [&>th]:h-9 [&>th]:text-xs [&>th]:font-normal [&>th]:text-muted-foreground">
                <TableHead className="ps-3">
                  {t('workbench.files.name')}
                </TableHead>
                <TableHead className="hidden md:table-cell">
                  {t('workbench.files.task')}
                </TableHead>
                <TableHead className="hidden sm:table-cell">
                  {t('workbench.files.time')}
                </TableHead>
                <TableHead className="text-right">
                  {t('workbench.files.size')}
                </TableHead>
                <TableHead className="w-12 pe-2">
                  <span className="sr-only">
                    {t('workbench.artifact.downloadShort')}
                  </span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((artifact) => {
                const created = Date.parse(artifact.created_at);
                const busy = downloading === artifact.artifact_id;
                const taskTitle =
                  artifact.task_title || t('workbench.tasks.untitled');
                return (
                  <TableRow
                    key={`${artifact.task_uuid}/${artifact.artifact_id}`}
                    data-testid="workbench-file-row"
                    data-artifact-id={artifact.artifact_id}
                    className="border-border/60 cursor-pointer"
                    onClick={(event) => {
                      // The row opens the preview; its links and buttons keep
                      // their own action, and clicks in portalled tooltips,
                      // which bubble here through React, are not the row's.
                      const target = event.target as Element;
                      if (
                        event.currentTarget.contains(target) &&
                        !target.closest('a,button')
                      )
                        open(artifact);
                    }}
                  >
                    <TableCell className="max-w-0 min-w-48 py-2.5 ps-3">
                      <button
                        type="button"
                        onClick={() => open(artifact)}
                        aria-label={t('workbench.artifact.preview', {
                          name: artifact.name,
                        })}
                        className="focus-visible:ring-ring/50 flex w-full min-w-0 items-center gap-3 rounded-md text-left font-medium outline-none focus-visible:ring-2"
                      >
                        <ArtifactTypeIcon artifact={artifact} />
                        <span className="truncate" title={artifact.name}>
                          {artifact.name}
                        </span>
                      </button>
                    </TableCell>
                    <TableCell className="hidden max-w-0 min-w-32 md:table-cell">
                      <Link
                        to={`/workbench/tasks/${artifact.task_uuid}`}
                        data-testid="workbench-file-task"
                        title={taskTitle}
                        className="text-muted-foreground hover:text-foreground block truncate hover:underline"
                      >
                        {taskTitle}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden tabular-nums sm:table-cell">
                      {Number.isNaN(created) ? '—' : time.format(created)}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-right tabular-nums">
                      {formatBytes(artifact.size)}
                    </TableCell>
                    <TableCell className="w-12 pe-2 text-right">
                      <TooltipIconButton
                        tooltip={t(
                          busy
                            ? 'workbench.artifact.downloading'
                            : 'workbench.artifact.download',
                          { name: artifact.name },
                        )}
                        disabled={busy}
                        onClick={() => download(artifact.task_uuid, artifact)}
                        className="text-muted-foreground hover:text-foreground hover:bg-background size-8 rounded-lg"
                      >
                        {busy ? (
                          <Loader2Icon className="animate-spin motion-reduce:animate-none" />
                        ) : (
                          <DownloadIcon />
                        )}
                      </TooltipIconButton>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <ArtifactViewer
        taskUuid={opened?.task_uuid ?? ''}
        artifact={viewing ? opened : null}
        onClose={() => setViewing(false)}
        downloading={downloading === opened?.artifact_id}
        onDownload={(artifact) => download(opened?.task_uuid ?? '', artifact)}
      />
    </WorkbenchPage>
  );
}
