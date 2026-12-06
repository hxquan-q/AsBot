import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type { TurnView, WorkbenchArtifact } from '../turns';
import { ArtifactList } from './artifact-list';
import { ExecutionRecord } from './execution-record';
import { SidebarShell } from './sidebar-shell';

const PANEL_SIZES = { default: 320, min: 260, max: 520 };

/**
 * The task page's right panel, hidden below 1024px: the "Progress" tab for the
 * newest reply and the "Artifacts" tab for every file the task keeps.
 */
export function SidePanel({
  open,
  view,
  live,
  artifacts,
  downloading,
  onPreview,
  onDownload,
}: {
  open: boolean;
  /** The newest reply of the task. */
  view: TurnView | undefined;
  live: boolean;
  /** The task's files, newest first. */
  artifacts: WorkbenchArtifact[];
  downloading: string | null;
  onPreview: (artifact: WorkbenchArtifact) => void;
  onDownload: (artifact: WorkbenchArtifact) => void;
}) {
  const { t } = useTranslation();
  return (
    <SidebarShell
      side="right"
      open={open}
      storageKey="workbench_panel_width"
      sizes={PANEL_SIZES}
      resizeLabel={t('workbench.panel.resize')}
      className={cn('hidden lg:block', open && 'border-border border-l')}
    >
      <aside
        data-testid="workbench-side-panel"
        aria-label={t('workbench.panel.title')}
        className="bg-background flex h-full min-h-0 flex-col"
      >
        <Tabs defaultValue="progress" className="min-h-0 flex-1 gap-0">
          <div className="border-border flex h-12 shrink-0 items-center border-b px-3">
            <TabsList>
              <TabsTrigger value="progress">
                {t('workbench.panel.progress')}
              </TabsTrigger>
              <TabsTrigger
                value="artifacts"
                data-testid="workbench-panel-artifacts"
              >
                {t('workbench.panel.artifacts')}
                {artifacts.length ? (
                  <span className="text-muted-foreground text-[11px] tabular-nums">
                    {artifacts.length}
                  </span>
                ) : null}
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="progress" className="min-h-0 overflow-y-auto">
            <ExecutionRecord view={view} live={live} />
          </TabsContent>
          <TabsContent value="artifacts" className="min-h-0 overflow-y-auto">
            <ArtifactList
              artifacts={artifacts}
              downloading={downloading}
              onPreview={onPreview}
              onDownload={onDownload}
            />
          </TabsContent>
        </Tabs>
      </aside>
    </SidebarShell>
  );
}
