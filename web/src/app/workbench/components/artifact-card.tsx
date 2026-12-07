// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/chat/components/HarnessArtifactDownloads.tsx
// and its card classes in frontend-enterprise/src/pages/chat/chatPageStyles.ts
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE);
// and from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ArtifactFileChip.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: one card per file a run kept, under the reply that made
// it, with its type and size and separate preview and download buttons; the
// download fetches the bytes with the workbench token header (never a token in
// a URL) and saves them under the file's name; image thumbnails, the folder
// heading and toast-on-success are dropped; colours come from the theme. A
// file the employee sent with a message gets the same card without buttons,
// since sent files are not kept for download. An admin page passes its own
// fetcher to download an employee's file through the admin route.
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DownloadIcon,
  EyeIcon,
  FileCodeIcon,
  FileIcon,
  FileImageIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  Loader2Icon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getArtifactContent, type ArtifactFetcher } from '../api';
import {
  artifactKind,
  fileTypeLabel,
  formatBytes,
  saveBlob,
  type ArtifactKind,
} from '../artifacts';
import type { WorkbenchArtifact, WorkbenchAttachment } from '../turns';

const KIND_ICON: Record<ArtifactKind, typeof FileIcon> = {
  csv: FileSpreadsheetIcon,
  image: FileImageIcon,
  pdf: FileTextIcon,
  text: FileTextIcon,
  html: FileCodeIcon,
  other: FileIcon,
};

export function artifactIcon(
  artifact: Pick<WorkbenchArtifact, 'name' | 'mime_type'>,
) {
  const kind = artifactKind(artifact);
  if (kind === 'other' && /\.(xlsx?|ods)$/i.test(artifact.name))
    return FileSpreadsheetIcon;
  return KIND_ICON[kind];
}

/** "CSV · 216 B" */
export function artifactMeta(
  artifact: Pick<WorkbenchArtifact, 'name' | 'mime_type' | 'size'>,
) {
  return `${fileTypeLabel(artifact)} · ${formatBytes(artifact.size)}`;
}

/** Save a task's file under its own name, read by `fetchContent` when given. */
export async function downloadArtifact(
  taskUuid: string,
  artifact: WorkbenchArtifact,
  fetchContent?: ArtifactFetcher,
) {
  const blob = fetchContent
    ? await fetchContent(artifact.artifact_id, false)
    : await getArtifactContent(taskUuid, artifact.artifact_id, false);
  saveBlob(blob, artifact.name);
}

/** The download button state of one file: "Downloading…" until the bytes arrive. */
export function useArtifactDownload(
  taskUuid: string,
  onError: (error: unknown) => void,
  fetchContent?: ArtifactFetcher,
) {
  const [downloading, setDownloading] = useState<string | null>(null);
  const download = useCallback(
    (artifact: WorkbenchArtifact) => {
      setDownloading(artifact.artifact_id);
      downloadArtifact(taskUuid, artifact, fetchContent)
        .catch(onError)
        .finally(() => setDownloading(null));
    },
    [taskUuid, onError, fetchContent],
  );
  return { downloading, download };
}

const ICON_BUTTON_CLASS =
  'text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:ring-ring inline-grid size-7 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2 disabled:cursor-wait disabled:opacity-60';

/** One file of a reply: [icon] name, type · size … [preview] [download]. */
export function ArtifactCard({
  artifact,
  downloading,
  onPreview,
  onDownload,
  className,
}: {
  artifact: WorkbenchArtifact;
  downloading: boolean;
  /** Absent for files that are download only. */
  onPreview?: () => void;
  onDownload: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const Icon = artifactIcon(artifact);
  return (
    <div
      data-testid="workbench-artifact-card"
      data-artifact-id={artifact.artifact_id}
      className={cn(
        'border-border bg-muted/40 hover:bg-background grid min-h-[46px] w-full max-w-[320px] grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-[9px] rounded-[10px] border px-2 py-1.5 transition-colors',
        className,
      )}
    >
      <span className="bg-muted text-muted-foreground inline-grid size-8 place-items-center rounded-lg">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="grid min-w-0 gap-px">
        <span
          className="text-foreground truncate text-xs font-medium"
          title={artifact.name}
        >
          {artifact.name}
        </span>
        <span className="text-muted-foreground truncate text-[11px]">
          {artifactMeta(artifact)}
        </span>
      </span>
      <span className="flex items-center gap-0.5">
        {onPreview ? (
          <button
            type="button"
            data-testid="workbench-artifact-preview"
            onClick={onPreview}
            aria-label={t('workbench.artifact.preview', {
              name: artifact.name,
            })}
            title={t('workbench.artifact.preview', { name: artifact.name })}
            className={ICON_BUTTON_CLASS}
          >
            <EyeIcon className="size-4" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          data-testid="workbench-artifact-download"
          onClick={onDownload}
          disabled={downloading}
          aria-label={t('workbench.artifact.download', { name: artifact.name })}
          title={t(
            downloading
              ? 'workbench.artifact.downloading'
              : 'workbench.artifact.download',
            { name: artifact.name },
          )}
          className={ICON_BUTTON_CLASS}
        >
          {downloading ? (
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <DownloadIcon className="size-4" aria-hidden="true" />
          )}
        </button>
      </span>
    </div>
  );
}

/** One file the employee sent with a message: [icon] name, type · size. */
export function AttachmentCard({
  attachment,
}: {
  attachment: WorkbenchAttachment;
}) {
  const Icon = artifactIcon(attachment);
  return (
    <div
      data-testid="workbench-attachment-card"
      className="border-border bg-muted/40 grid min-h-[46px] w-full max-w-[320px] grid-cols-[32px_minmax(0,1fr)] items-center gap-[9px] rounded-[10px] border px-2 py-1.5"
    >
      <span className="bg-muted text-muted-foreground inline-grid size-8 place-items-center rounded-lg">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="grid min-w-0 gap-px">
        <span
          className="text-foreground truncate text-xs font-medium"
          title={attachment.name}
        >
          {attachment.name}
        </span>
        <span className="text-muted-foreground truncate text-[11px]">
          {artifactMeta(attachment)}
        </span>
      </span>
    </div>
  );
}
