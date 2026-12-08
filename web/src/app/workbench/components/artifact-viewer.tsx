// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/FileViewerSheet.tsx, ui/src/components/CsvPreview.tsx,
// ui/src/components/HtmlArtifactPreview.tsx and
// ui/src/components/FilePreviewModeToggle.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: a dialog instead of a side sheet, for one file a task
// kept; the bytes are fetched with the workbench token header and shown
// through object URLs that are revoked when the dialog closes (never a token
// in a URL); CSV shows as a capped table, images and PDF from the inline
// route, plain text as is; HTML is read through the download route and shown
// in a frame with an empty `sandbox` (no scripts, no same origin) under a
// policy that blocks scripts and network; text files over 2 MB only
// download; line numbers, workspace paths,
// markdown, video and syntax highlighting are dropped; texts are translated.
// An admin page passes its own fetcher to read an employee's file through the
// admin route. The task page also shows the same preview in its side panel.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangleIcon,
  Code2Icon,
  DownloadIcon,
  EyeIcon,
  Loader2Icon,
  XIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { getArtifactContent, type ArtifactFetcher } from '../api';
import {
  artifactKind,
  csvTable,
  htmlPreviewDocument,
  previewInline,
  previewTooLarge,
  type ArtifactKind,
  type CsvTable,
} from '../artifacts';
import { failureText } from '../errors';
import type { WorkbenchArtifact } from '../turns';
import { cn } from '@/lib/utils';
import { ArtifactTypeIcon, artifactIcon, artifactMeta } from './artifact-card';

type Content =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; text?: string; url?: string };

/** The file's bytes as text, or as an object URL for images and PDF. */
function useArtifactContent(
  taskUuid: string,
  artifact: WorkbenchArtifact,
  kind: ArtifactKind,
  fetchContent: ArtifactFetcher | undefined,
): Content {
  const [content, setContent] = useState<Content>({ status: 'loading' });
  useEffect(() => {
    let closed = false;
    let url: string | undefined;
    const inline = previewInline(kind);
    (fetchContent
      ? fetchContent(artifact.artifact_id, inline)
      : getArtifactContent(taskUuid, artifact.artifact_id, inline)
    )
      .then(async (blob) => {
        if (closed) return;
        if (kind === 'image' || kind === 'pdf') {
          // Typed from the file's own kind, so the URL never opens as HTML.
          url = URL.createObjectURL(
            new Blob([blob], {
              type: kind === 'pdf' ? 'application/pdf' : artifact.mime_type,
            }),
          );
          setContent({ status: 'ready', url });
          return;
        }
        const text = await blob.text();
        if (!closed) setContent({ status: 'ready', text });
      })
      .catch((error: unknown) => {
        if (!closed) setContent({ status: 'failed', error });
      });
    return () => {
      closed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [taskUuid, artifact.artifact_id, artifact.mime_type, kind, fetchContent]);
  return content;
}

type PreviewMode = 'rendered' | 'raw';

function PreviewModeToggle({
  mode,
  onChange,
}: {
  mode: PreviewMode;
  onChange: (mode: PreviewMode) => void;
}) {
  const { t } = useTranslation();
  const option = (value: PreviewMode, Icon: typeof EyeIcon) => {
    const label = t(`workbench.artifact.${value}`);
    return (
      <Button
        type="button"
        size="icon"
        variant={mode === value ? 'secondary' : 'ghost'}
        aria-label={label}
        title={label}
        aria-pressed={mode === value}
        onClick={() => onChange(value)}
        className="size-7"
      >
        <Icon aria-hidden="true" />
      </Button>
    );
  };
  return (
    <div
      className="flex gap-1"
      role="group"
      aria-label={t('workbench.artifact.mode')}
    >
      {option('rendered', EyeIcon)}
      {option('raw', Code2Icon)}
    </div>
  );
}

function StateView({ text, busy }: { text: string; busy?: boolean }) {
  return (
    <div
      role={busy ? 'status' : 'alert'}
      className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm"
    >
      {busy ? (
        <Loader2Icon
          className="size-5 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
      ) : (
        <AlertTriangleIcon className="text-chart-4 size-5" aria-hidden="true" />
      )}
      {text}
    </div>
  );
}

function CsvPreview({ table, title }: { table: CsvTable; title: string }) {
  const { t } = useTranslation();
  const columns = table.header.map((_, index) => index);
  return (
    <div className="bg-background flex min-h-0 flex-1 flex-col">
      <div
        role="status"
        className="border-border text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-xs"
      >
        <span>{t('workbench.artifact.rows', { count: table.rowCount })}</span>
        <span>
          {t('workbench.artifact.columns', { count: table.columnCount })}
        </span>
        {table.truncated ? (
          <span>
            {t('workbench.artifact.truncated', {
              rows: table.rows.length,
              columns: columns.length,
            })}
          </span>
        ) : null}
      </div>
      <div
        role="region"
        aria-label={title}
        tabIndex={0}
        className="focus-visible:ring-ring min-h-0 flex-1 overflow-auto focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
      >
        <table
          data-testid="workbench-csv-table"
          className="w-full border-collapse text-sm"
        >
          <thead className="bg-muted sticky top-0 z-10">
            <tr>
              <th
                scope="col"
                className="border-border text-muted-foreground w-10 border-b px-3 py-2 text-right font-mono text-xs font-normal"
              >
                #
              </th>
              {columns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="border-border border-b px-4 py-2 text-left font-medium whitespace-nowrap"
                >
                  {table.header[column] ||
                    t('workbench.artifact.column', { index: column + 1 })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className="even:bg-muted/30 hover:bg-accent/50">
                <th
                  scope="row"
                  className="border-border/50 text-muted-foreground border-b px-3 py-1.5 text-right font-mono text-xs font-normal"
                >
                  {index + 1}
                </th>
                {columns.map((column) => (
                  <td
                    key={column}
                    className="border-border/50 border-b px-4 py-1.5 align-top whitespace-pre-wrap"
                  >
                    {row[column]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RawText({ text }: { text: string }) {
  return (
    <pre
      data-testid="workbench-artifact-text"
      className="text-foreground min-h-0 flex-1 overflow-auto p-4 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]"
    >
      {text}
    </pre>
  );
}

function HtmlPreview({ html, title }: { html: string; title: string }) {
  const srcDoc = useMemo(() => htmlPreviewDocument(html), [html]);
  return (
    <iframe
      data-testid="workbench-html-preview"
      title={title}
      srcDoc={srcDoc}
      // Never add allow-scripts or allow-same-origin: the file is untrusted,
      // and the opaque origin keeps it away from the workbench token.
      sandbox=""
      referrerPolicy="no-referrer"
      className="block min-h-0 w-full flex-1 border-0 bg-white"
    />
  );
}

function PreviewBody({
  taskUuid,
  artifact,
  kind,
  mode,
  fetchContent,
}: {
  taskUuid: string;
  artifact: WorkbenchArtifact;
  kind: ArtifactKind;
  mode: PreviewMode;
  fetchContent: ArtifactFetcher | undefined;
}) {
  const { t } = useTranslation();
  const content = useArtifactContent(taskUuid, artifact, kind, fetchContent);
  const table = useMemo(() => {
    if (kind !== 'csv' || content.status !== 'ready') return null;
    try {
      return csvTable(content.text ?? '');
    } catch {
      // `CsvError`: an unclosed quote. The raw text still shows.
      return 'invalid' as const;
    }
  }, [kind, content]);

  if (content.status === 'loading')
    return <StateView busy text={t('workbench.artifact.loading')} />;
  if (content.status === 'failed')
    return (
      <StateView
        text={`${t('workbench.artifact.loadFailed')} ${failureText(t, content.error)}`}
      />
    );
  if (kind === 'image')
    return (
      <div className="bg-muted/40 flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
        <img
          src={content.url}
          alt={artifact.name}
          className="border-border max-h-full max-w-full rounded border object-contain"
        />
      </div>
    );
  if (kind === 'pdf')
    return (
      <iframe
        title={artifact.name}
        src={content.url}
        className="block min-h-0 w-full flex-1 border-0"
      />
    );
  const text = content.text ?? '';
  if (!text) return <StateView text={t('workbench.artifact.empty')} />;
  if (mode === 'raw' || kind === 'text') return <RawText text={text} />;
  if (kind === 'html') return <HtmlPreview html={text} title={artifact.name} />;
  if (table === 'invalid' || table === null)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <p
          role="alert"
          className="border-border text-muted-foreground border-b px-4 py-2 text-xs"
        >
          {t('workbench.artifact.csvInvalid')}
        </p>
        <RawText text={text} />
      </div>
    );
  return <CsvPreview table={table} title={artifact.name} />;
}

/** The preview of one of a task's files; closed while `artifact` is null. */
export function ArtifactViewer({
  taskUuid,
  artifact,
  onClose,
  downloading,
  onDownload,
  fetchContent,
}: {
  taskUuid: string;
  artifact: WorkbenchArtifact | null;
  onClose: () => void;
  downloading: boolean;
  onDownload: (artifact: WorkbenchArtifact) => void;
  /** Reads the bytes; the employee's own content route when absent. Keep it stable. */
  fetchContent?: ArtifactFetcher;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<PreviewMode>('rendered');
  const [shown, setShown] = useState(artifact);
  // Keep the last file while the dialog animates closed; start each one rendered.
  if (artifact && artifact !== shown) {
    setShown(artifact);
    setMode('rendered');
  }
  const kind = shown ? artifactKind(shown) : 'other';
  const tooLarge = shown ? previewTooLarge(shown, kind) : false;
  const Icon = shown ? artifactIcon(shown) : null;

  return (
    <Dialog
      open={artifact !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent
        hideCloseButton
        data-testid="workbench-artifact-viewer"
        className="flex h-[min(80vh,760px)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-4xl"
      >
        {shown && Icon ? (
          <>
            <div className="border-border flex shrink-0 items-center gap-3 border-b px-4 py-3">
              <span className="bg-muted text-muted-foreground inline-grid size-8 shrink-0 place-items-center rounded-lg">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <DialogTitle className="truncate text-sm font-medium">
                  {shown.name}
                </DialogTitle>
                <DialogDescription className="truncate text-xs">
                  {artifactMeta(shown)}
                </DialogDescription>
              </div>
              {(kind === 'csv' || kind === 'html') && !tooLarge ? (
                <PreviewModeToggle mode={mode} onChange={setMode} />
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={downloading}
                onClick={() => onDownload(shown)}
              >
                {downloading ? (
                  <Loader2Icon
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <DownloadIcon aria-hidden="true" />
                )}
                {t(
                  downloading
                    ? 'workbench.artifact.downloadingShort'
                    : 'workbench.artifact.downloadShort',
                )}
              </Button>
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('workbench.artifact.close')}
                  title={t('workbench.artifact.close')}
                  className="text-muted-foreground size-8"
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </DialogClose>
            </div>
            <div className="flex min-h-0 flex-1 flex-col">
              {kind === 'other' ? (
                <StateView text={t('workbench.artifact.previewUnavailable')} />
              ) : tooLarge ? (
                <StateView text={t('workbench.artifact.previewTooLarge')} />
              ) : (
                <PreviewBody
                  key={shown.artifact_id}
                  taskUuid={taskUuid}
                  artifact={shown}
                  kind={kind}
                  mode={mode}
                  fetchContent={fetchContent}
                />
              )}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * One of a task's files previewed inside the task page's side panel, after
 * the approved cobalt task draft (dev-docs/digital-employee/
 * frontend-baseline.md, wb4): a segmented "preview / source" switch, the
 * download button and a close button over the same preview as the dialog.
 */
export function ArtifactPane({
  taskUuid,
  artifact,
  onClose,
  downloading,
  onDownload,
}: {
  taskUuid: string;
  artifact: WorkbenchArtifact;
  onClose: () => void;
  downloading: boolean;
  onDownload: (artifact: WorkbenchArtifact) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<PreviewMode>('rendered');
  const kind = artifactKind(artifact);
  const tooLarge = previewTooLarge(artifact, kind);
  const switchable = (kind === 'csv' || kind === 'html') && !tooLarge;

  return (
    <section
      data-testid="workbench-artifact-pane"
      aria-label={artifact.name}
      className="flex min-h-0 flex-1 flex-col"
    >
      {/* As tall as the task header beside it. */}
      <div className="border-border flex h-16 shrink-0 items-center gap-2 border-b px-3">
        {switchable ? (
          <div
            role="tablist"
            aria-label={t('workbench.artifact.mode')}
            className="bg-muted flex shrink-0 rounded-xl p-1"
          >
            {(['rendered', 'raw'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  'focus-visible:ring-ring/50 h-7 rounded-lg px-3 text-note transition-[background-color,color,box-shadow] outline-none focus-visible:ring-2',
                  mode === value
                    ? 'bg-background text-primary font-medium shadow-card'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(
                  value === 'rendered'
                    ? 'workbench.artifact.viewPreview'
                    : 'workbench.artifact.viewSource',
                )}
              </button>
            ))}
          </div>
        ) : null}
        <span className="min-w-0 flex-1" />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={downloading}
          onClick={() => onDownload(artifact)}
          className="border-primary/30 text-primary hover:bg-accent hover:text-accent-foreground rounded-lg"
        >
          {downloading ? (
            <Loader2Icon
              className="animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : (
            <DownloadIcon aria-hidden="true" />
          )}
          {t(
            downloading
              ? 'workbench.artifact.downloadingShort'
              : 'workbench.artifact.downloadShort',
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          data-testid="workbench-artifact-pane-close"
          aria-label={t('workbench.artifact.close')}
          title={t('workbench.artifact.close')}
          className="text-muted-foreground size-8"
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <div className="flex shrink-0 items-center gap-3 px-4 py-3">
        <ArtifactTypeIcon artifact={artifact} className="size-10 rounded-xl" />
        <div className="grid min-w-0 gap-0.5">
          <h2
            className="truncate text-lead font-semibold"
            title={artifact.name}
          >
            {artifact.name}
          </h2>
          <p className="text-muted-foreground truncate text-xs">
            {artifactMeta(artifact)}
          </p>
        </div>
      </div>
      <div className="border-border mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
        {kind === 'other' ? (
          <StateView text={t('workbench.artifact.previewUnavailable')} />
        ) : tooLarge ? (
          <StateView text={t('workbench.artifact.previewTooLarge')} />
        ) : (
          <PreviewBody
            key={artifact.artifact_id}
            taskUuid={taskUuid}
            artifact={artifact}
            kind={kind}
            mode={mode}
            fetchContent={undefined}
          />
        )}
      </div>
    </section>
  );
}
