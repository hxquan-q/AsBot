// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ArtifactsPanel.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: lists the files a task keeps, newest first, each with
// its type, size and time and preview and download buttons; the work-product
// filters, live pulse, external links and the panel heading (the side panel's
// tab names it) are dropped; texts are translated.
import { useTranslation } from 'react-i18next';
import { DownloadIcon, EyeIcon, Loader2Icon, PackageIcon } from 'lucide-react';
import { artifactKind } from '../artifacts';
import type { WorkbenchArtifact } from '../turns';
import { artifactIcon, artifactMeta } from './artifact-card';

const ICON_BUTTON_CLASS =
  'text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:ring-ring inline-grid size-7 shrink-0 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2 disabled:cursor-wait disabled:opacity-60';

export function ArtifactList({
  artifacts,
  downloading,
  onPreview,
  onDownload,
}: {
  /** Newest first. */
  artifacts: WorkbenchArtifact[];
  downloading: string | null;
  onPreview: (artifact: WorkbenchArtifact) => void;
  onDownload: (artifact: WorkbenchArtifact) => void;
}) {
  const { t, i18n } = useTranslation();
  if (!artifacts.length)
    return (
      <div className="px-4 py-8 text-center">
        <PackageIcon
          className="text-muted-foreground/40 mx-auto mb-3 size-8"
          aria-hidden="true"
        />
        <p className="text-muted-foreground text-sm">
          {t('workbench.panel.noArtifacts')}
        </p>
      </div>
    );
  const time = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <ul
      data-testid="workbench-artifact-list"
      className="divide-border divide-y"
    >
      {artifacts.map((artifact) => {
        const Icon = artifactIcon(artifact);
        const busy = downloading === artifact.artifact_id;
        const created = Date.parse(artifact.created_at);
        return (
          <li
            key={artifact.artifact_id}
            data-testid="workbench-artifact-row"
            data-artifact-id={artifact.artifact_id}
            className="flex items-start gap-2.5 px-4 py-3"
          >
            <Icon
              className="text-muted-foreground mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={artifact.name}>
                {artifact.name}
              </p>
              <p className="text-muted-foreground mt-1 truncate text-[11px]">
                {artifactMeta(artifact)}
                {Number.isNaN(created) ? '' : ` · ${time.format(created)}`}
              </p>
            </div>
            {artifactKind(artifact) !== 'other' ? (
              <button
                type="button"
                onClick={() => onPreview(artifact)}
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
              onClick={() => onDownload(artifact)}
              disabled={busy}
              aria-label={t('workbench.artifact.download', {
                name: artifact.name,
              })}
              title={t('workbench.artifact.download', { name: artifact.name })}
              className={ICON_BUTTON_CLASS}
            >
              {busy ? (
                <Loader2Icon
                  className="size-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <DownloadIcon className="size-4" aria-hidden="true" />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
