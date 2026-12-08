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
// it, with its type and size and separate preview and download buttons, laid
// out as the WorkBuddy artifact card (dev-docs/digital-employee/
// frontend-baseline.md, R4) in the approved cobalt draft's colours (wb4): a
// cobalt-outlined light blue card whose name opens the preview, a solid
// file-type tile in the type's colour; the
// download fetches the bytes with the workbench token header (never a token in
// a URL) and saves them under the file's name; image thumbnails, the folder
// heading and toast-on-success are dropped; colours come from the theme. A
// file the employee sent with a message gets the same card without buttons,
// since sent files are not kept for download. An admin page passes its own
// fetcher to download an employee's file through the admin route.
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronRightIcon,
  DownloadIcon,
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

// File-type colours of the cobalt palette: web pages cobalt, sheets sky,
// images indigo, text and PDF slate, the rest grey (amber is kept for what
// needs attention); tinted tiles in lists, solid ones on the reply's file
// card. The icon and the type label beside the name tell the types apart
// without the colour.
const KIND_TONE: Record<ArtifactKind, string> = {
  html: 'bg-primary/10 text-primary',
  csv: 'bg-chart-2/10 text-chart-2',
  text: 'bg-chart-5/12 text-chart-5',
  pdf: 'bg-chart-5/12 text-chart-5',
  image: 'bg-chart-3/10 text-chart-3',
  other: 'bg-muted-foreground/10 text-muted-foreground',
};
const KIND_SOLID: Record<ArtifactKind, string> = {
  html: 'bg-primary text-primary-foreground',
  csv: 'bg-chart-2 text-white',
  text: 'bg-chart-5 text-white',
  pdf: 'bg-chart-5 text-white',
  image: 'bg-chart-3 text-white',
  other: 'bg-muted-foreground/70 text-white',
};

/** The file's kind, with spreadsheets other than CSV counted as CSV. */
function displayKind(
  artifact: Pick<WorkbenchArtifact, 'name' | 'mime_type'>,
): ArtifactKind {
  const kind = artifactKind(artifact);
  return kind === 'other' && /\.(xlsx?|ods)$/i.test(artifact.name)
    ? 'csv'
    : kind;
}

export function artifactIcon(
  artifact: Pick<WorkbenchArtifact, 'name' | 'mime_type'>,
) {
  return KIND_ICON[displayKind(artifact)];
}

/** The file's type icon on a tile in the type's colour. */
export function ArtifactTypeIcon({
  artifact,
  solid = false,
  className,
}: {
  artifact: Pick<WorkbenchArtifact, 'name' | 'mime_type'>;
  solid?: boolean;
  className?: string;
}) {
  const kind = displayKind(artifact);
  const Icon = KIND_ICON[kind];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-grid size-8 shrink-0 place-items-center rounded-lg [&>svg]:size-4',
        solid ? KIND_SOLID[kind] : KIND_TONE[kind],
        className,
      )}
    >
      <Icon />
    </span>
  );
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
  'text-muted-foreground hover:text-primary hover:bg-background focus-visible:ring-ring relative z-10 inline-grid size-8 place-items-center rounded-lg transition-colors outline-none focus-visible:ring-2 disabled:cursor-wait disabled:opacity-60';

/** One file of a reply: [icon] name · open, type · size … [download] [>]. */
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
  return (
    <div
      data-testid="workbench-artifact-card"
      data-artifact-id={artifact.artifact_id}
      className={cn(
        'border-primary/25 hover:border-primary/45 relative grid min-h-14 w-full max-w-[560px] grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border bg-highlight px-3.5 py-2.5 transition-[border-color,box-shadow] duration-200 ease-standard hover:shadow-raised motion-reduce:transition-none',
        className,
      )}
    >
      <ArtifactTypeIcon
        artifact={artifact}
        solid
        className="size-9 rounded-xl"
      />
      <span className="grid min-w-0 gap-0.5">
        {onPreview ? (
          // The whole card opens the preview; the buttons sit above this layer.
          <button
            type="button"
            data-testid="workbench-artifact-preview"
            onClick={onPreview}
            title={artifact.name}
            aria-label={t('workbench.artifact.preview', {
              name: artifact.name,
            })}
            className="text-foreground focus-visible:ring-ring/50 flex min-w-0 items-baseline gap-1.5 rounded-2xl text-left text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2"
          >
            <span className="truncate">{artifact.name}</span>
            <span
              aria-hidden="true"
              className="text-primary shrink-0 text-note font-normal"
            >
              · {t('workbench.artifact.open')}
            </span>
          </button>
        ) : (
          <span
            className="text-foreground truncate text-sm font-medium"
            title={artifact.name}
          >
            {artifact.name}
          </span>
        )}
        <span className="text-muted-foreground truncate text-xs">
          {artifactMeta(artifact)}
        </span>
      </span>
      <span className="flex items-center gap-0.5">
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
            <Loader2Icon
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : (
            <DownloadIcon className="size-4" aria-hidden="true" />
          )}
        </button>
        {onPreview ? (
          <ChevronRightIcon
            className="text-muted-foreground size-4"
            aria-hidden="true"
          />
        ) : null}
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
  return (
    <div
      data-testid="workbench-attachment-card"
      className="bg-muted/70 grid min-h-[46px] w-full max-w-[320px] grid-cols-[32px_minmax(0,1fr)] items-center gap-[9px] rounded-xl px-2.5 py-1.5"
    >
      <ArtifactTypeIcon artifact={attachment} />
      <span className="grid min-w-0 gap-px">
        <span
          className="text-foreground truncate text-xs font-medium"
          title={attachment.name}
        >
          {attachment.name}
        </span>
        <span className="text-muted-foreground truncate text-caption">
          {artifactMeta(attachment)}
        </span>
      </span>
    </div>
  );
}
