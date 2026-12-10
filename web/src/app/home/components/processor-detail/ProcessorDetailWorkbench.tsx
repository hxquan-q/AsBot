import { useUnsavedChanges } from '@/app/home/components/assistant/unsaved-changes';
import { ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PageHeaderContext } from '@/components/shell/shell-bar';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Bug, Info, Settings } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardHeader, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { MonitoringVisibleContext } from './monitoring-visibility';

interface ProcessorMonitoringView {
  label: string;
  workbenchLabel: string;
  content: ReactNode;
  /** Keep the logs, with their selection and filters, while the workbench is shown. */
  keepMounted?: boolean;
}

export interface ProcessorDetailStatus {
  label: string;
  description?: string;
  tone: 'neutral' | 'success' | 'warning' | 'error';
}

interface ProcessorDetailWorkbenchProps {
  title: string;
  /** Shown before the title, such as an avatar. */
  titleIcon?: ReactNode;
  titleBadge?: ReactNode;
  titleAction?: ReactNode;
  titleControls?: ReactNode;
  headerActions?: ReactNode;
  /** Hint badges shown right after the workbench/monitoring tabs. */
  hints?: ReactNode;
  /** Full-width notice between the header and the content. */
  banner?: ReactNode;
  status?: ProcessorDetailStatus | null;
  saveLabel: string;
  saveFormId: string;
  canSave: boolean;
  isDirty: boolean;
  isSaving: boolean;
  configTitle: string;
  configIcon?: ReactNode;
  configContent?: ReactNode;
  /** The config is a canvas: it fills the page and the controls go to the top bar. */
  canvas?: boolean;
  /** Somebody else is changing it: its controls cannot be used. */
  locked?: boolean;
  /** Controls shown at the right end of the config card header. */
  configActions?: ReactNode;
  configFirst?: boolean;
  hideDebug?: boolean;
  localView?: boolean;
  configTabs?: {
    value: string;
    onValueChange: (value: string) => void;
    items: {
      value: string;
      label: string;
      icon?: ReactNode;
      content: ReactNode;
    }[];
  };
  debugTitle?: string;
  debugDescription?: string;
  debugContent?: ReactNode;
  debugConnected?: boolean;
  debugConnectedLabel?: string;
  debugDisconnectedLabel?: string;
  unsavedLabel?: string;
  monitoring?: ProcessorMonitoringView;
  view?: 'workbench' | 'monitoring';
  onViewChange?: (view: 'workbench' | 'monitoring') => void;
}

export default function ProcessorDetailWorkbench({
  title,
  titleIcon,
  titleBadge,
  titleAction,
  titleControls,
  headerActions,
  hints,
  banner,
  status,
  saveLabel,
  saveFormId,
  canSave,
  isDirty,
  isSaving,
  configTitle,
  configIcon,
  configContent,
  canvas = false,
  locked = false,
  configActions,
  configFirst = false,
  hideDebug = false,
  localView = false,
  configTabs,
  debugTitle,
  debugDescription,
  debugContent,
  debugConnected,
  debugConnectedLabel,
  debugDisconnectedLabel,
  unsavedLabel,
  monitoring,
  view,
  onViewChange,
}: ProcessorDetailWorkbenchProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = useRef<string | null>(null);
  useEffect(() => {
    requestedTab.current = null;
  }, [searchParams]);
  const [nestedView, setNestedView] = useState<'workbench' | 'monitoring'>(
    'workbench',
  );
  const activeView =
    searchParams.get('tab') === 'logs' ? 'monitoring' : 'workbench';
  useUnsavedChanges(isDirty);
  const hasDebug = Boolean(debugTitle && debugContent);

  const header = useContext(PageHeaderContext);
  const group = cn(
    'flex items-center gap-1.5 transition-opacity empty:hidden @max-3xl/header:gap-1',
    locked && 'opacity-40',
  );
  const views = monitoring && (
    <TabsList
      aria-label={`${monitoring.workbenchLabel} / ${monitoring.label}`}
      className={cn('ml-1', canvas && 'ml-0 h-8 shrink-0')}
    >
      <TabsTrigger
        value="workbench"
        className={cn('gap-1.5 px-3', canvas && 'px-2.5')}
      >
        <Settings className="size-4" />
        <span className={cn(canvas && '@max-4xl/header:sr-only')}>
          {monitoring.workbenchLabel}
        </span>
        {isDirty && (
          <span className="size-1.5 rounded-full bg-amber-500">
            <span className="sr-only">{unsavedLabel}</span>
          </span>
        )}
      </TabsTrigger>
      <TabsTrigger
        value="monitoring"
        className={cn('gap-1.5 px-3', canvas && 'px-2.5')}
        data-guide={`${saveFormId}-monitoring`}
      >
        <BarChart3 className="size-4" />
        <span className={cn(canvas && '@max-4xl/header:sr-only')}>
          {monitoring.label}
        </span>
      </TabsTrigger>
    </TabsList>
  );
  const statusBadge = status && (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant="outline"
          role="status"
          aria-label={status.label}
          tabIndex={0}
          className={cn(
            'rounded-full',
            status.tone === 'success' &&
              'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
            status.tone === 'warning' &&
              'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
            status.tone === 'error' &&
              'border-destructive/30 bg-destructive/10 text-destructive',
            status.tone === 'neutral' &&
              'border-border bg-muted/50 text-muted-foreground',
          )}
        >
          <span
            className={cn(
              'size-1.5 rounded-full',
              status.tone === 'success' && 'bg-emerald-500',
              status.tone === 'warning' && 'bg-amber-500',
              status.tone === 'error' && 'bg-destructive',
              status.tone === 'neutral' && 'animate-pulse bg-muted-foreground',
            )}
          />
          <span className={cn(canvas && '@max-3xl/header:sr-only')}>
            {status.label}
          </span>
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-72">
        <p className="font-medium">{status.label}</p>
        {status.description && (
          <p className="mt-1 font-normal opacity-80">{status.description}</p>
        )}
      </TooltipContent>
    </Tooltip>
  );
  const visibleView = view ?? (localView ? nestedView : activeView);
  const showDebug = hasDebug && !hideDebug && visibleView === 'workbench';
  const [debugVisited, setDebugVisited] = useState(false);
  useEffect(() => {
    if (showDebug) setDebugVisited(true);
  }, [showDebug]);
  const showMonitoring = visibleView === 'monitoring';
  const [monitoringVisited, setMonitoringVisited] = useState(false);
  useEffect(() => {
    if (showMonitoring) setMonitoringVisited(true);
  }, [showMonitoring]);
  const saveButton = canSave && visibleView === 'workbench' && (
    <Button
      type="submit"
      size={canvas ? 'sm' : 'default'}
      form={saveFormId}
      data-guide={`${saveFormId}-save`}
      disabled={!isDirty || isSaving || locked}
      aria-busy={isSaving}
    >
      {saveLabel}
    </Button>
  );

  const configPanel = canvas ? (
    <div
      role="region"
      aria-label={configTitle}
      data-guide={`${saveFormId}-config`}
      className="h-full min-h-0 min-w-0"
    >
      {configContent}
    </div>
  ) : (
    <Card
      role="region"
      aria-label={configTitle}
      data-guide={`${saveFormId}-config`}
      className="@container/config h-full min-h-[36rem] min-w-0 gap-0 overflow-hidden py-0 lg:min-h-0"
    >
      <CardHeader
        className={cn(
          'flex min-h-12 shrink-0 flex-row flex-wrap items-center gap-2 border-b px-4 py-1.5 font-medium [.border-b]:pb-1.5',
          configTabs && '@max-lg/config:px-2',
        )}
      >
        {configTabs ? (
          // Keep every section visible when the configuration pane is narrow;
          // there the icons are dropped and the tabs tighten so the labels
          // fit on one row of a phone in Chinese.
          <TabsList
            aria-label={configTitle}
            className="h-auto max-w-full min-w-0 flex-wrap justify-start gap-1 @max-lg/config:gap-0.5"
          >
            {configTabs.items.map((tab) => (
              <TabsTrigger
                key={tab.value}
                className="h-auto flex-none whitespace-normal text-start @max-lg/config:px-1.5 @max-lg/config:text-[13px] @max-lg/config:[&>svg]:hidden"
                value={tab.value}
                data-guide={`${saveFormId}-tab-${tab.value}`}
                onFocus={(event) =>
                  event.currentTarget.scrollIntoView({
                    block: 'nearest',
                    inline: 'nearest',
                  })
                }
              >
                {tab.icon}
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        ) : (
          <>
            {configIcon ?? <Settings className="size-4" />}
            <span className="truncate">{configTitle}</span>
          </>
        )}
        {isDirty && (
          <span className="ml-auto flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
            <span className="size-1.5 rounded-full bg-amber-500" />
            {unsavedLabel}
          </span>
        )}
        {configActions && (
          <div
            className={cn(
              'flex shrink-0 items-center gap-2',
              !isDirty && 'ml-auto',
            )}
          >
            {configActions}
          </div>
        )}
      </CardHeader>
      <CardContent className="min-h-0 min-w-0 flex-1 overflow-hidden p-4">
        {configTabs
          ? configTabs.items.map((tab) => (
              <TabsContent
                key={tab.value}
                value={tab.value}
                forceMount
                className="m-0 h-full min-h-0 data-[state=inactive]:hidden"
              >
                {tab.content}
              </TabsContent>
            ))
          : configContent}
      </CardContent>
    </Card>
  );

  const debugPanel = hasDebug && (showDebug || debugVisited) && (
    <Card
      role="region"
      aria-label={debugTitle}
      data-guide={`${saveFormId}-debug`}
      className={cn(
        'min-h-[32rem] min-w-0 gap-0 overflow-hidden py-0 lg:min-h-0',
        hideDebug && 'hidden',
      )}
    >
      <CardHeader className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-4 [.border-b]:pb-0">
        <div className="flex min-w-0 items-center gap-2 font-medium">
          <Bug className="size-4 shrink-0" />
          <span className="truncate">{debugTitle}</span>
          {debugDescription && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={debugDescription}
                  className="size-6 shrink-0 text-muted-foreground"
                >
                  <Info className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs whitespace-normal leading-relaxed">
                {debugDescription}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        {debugConnected !== undefined && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span
              className={cn(
                'size-2 rounded-full',
                debugConnected ? 'bg-emerald-500' : 'bg-destructive',
              )}
            />
            {debugConnected ? debugConnectedLabel : debugDisconnectedLabel}
          </span>
        )}
      </CardHeader>
      <CardContent className="min-h-0 min-w-0 flex-1 overflow-hidden px-0">
        {debugContent}
      </CardContent>
    </Card>
  );

  return (
    <Tabs
      value={visibleView}
      onValueChange={(value) => {
        const view = value as 'workbench' | 'monitoring';
        if (localView) {
          setNestedView(view);
        } else {
          // Radix may activate the same tab on both pointer-down and focus
          // before the router commits its controlled value.
          if (requestedTab.current === view) return;
          requestedTab.current = view;
          setSearchParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.set('tab', view === 'monitoring' ? 'logs' : 'config');
              return next;
            },
            { preventScrollReset: true },
          );
        }
        onViewChange?.(view);
      }}
      className="flex h-full min-h-0 min-w-0 flex-col gap-0"
    >
      {canvas ? (
        header &&
        createPortal(
          <>
            <h1 className="sr-only">{title}</h1>
            <div
              inert={locked}
              className={cn('contents', locked && '[&>*]:opacity-40')}
            >
              {titleAction}
            </div>
            {views}
            {hints}
            {statusBadge}
            <div className="ml-auto flex shrink-0 items-center gap-1.5 @max-3xl/header:gap-1">
              <div inert={locked} className={group}>
                {visibleView === 'workbench' && configActions}
              </div>
              {saveButton}
              <div inert={locked} className={group}>
                {visibleView === 'workbench' && headerActions}
              </div>
            </div>
          </>,
          header,
        )
      ) : (
        // Title, view switch and actions share one wrapping row; when it is
        // full the actions move to the next line and stay on the right.
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-3 pb-4">
          <div className="contents">
            {titleIcon}
            <h1 className="truncate text-xl font-semibold">{title}</h1>
            {titleBadge}
            {titleAction}
            {titleControls}
            {views}
            {hints}
            {statusBadge}
          </div>
          <div className="ml-auto flex items-center gap-2 empty:hidden">
            {saveButton}
            {visibleView === 'workbench' && headerActions}
          </div>
        </div>
      )}
      {banner && (
        <div className="shrink-0 empty:hidden [&:has(>*)]:pb-3">{banner}</div>
      )}

      {monitoring && (
        <TabsContent
          value="monitoring"
          forceMount={
            (monitoring.keepMounted && monitoringVisited) || undefined
          }
          className={cn(
            // Phones scroll the whole log page; wide screens scroll inside it.
            'mt-0 min-h-0 flex-1 overflow-y-auto lg:overflow-hidden data-[state=inactive]:hidden',
            canvas && 'p-4',
          )}
        >
          <Card
            role="region"
            aria-label={monitoring.label}
            className="min-h-full gap-0 p-4 lg:h-full lg:min-h-0 lg:overflow-y-auto"
          >
            <MonitoringVisibleContext.Provider value={showMonitoring}>
              {monitoring.content}
            </MonitoringVisibleContext.Provider>
          </Card>
        </TabsContent>
      )}

      <TabsContent
        value="workbench"
        forceMount
        className={cn(
          'mt-0 min-h-0 flex-1 overflow-y-auto lg:overflow-hidden data-[state=inactive]:hidden',
          // A lone canvas fills the width; nothing scrolls here on desktop.
          canvas && '[scrollbar-gutter:auto]!',
        )}
      >
        <div
          className={cn(
            'grid min-h-0 lg:h-full',
            canvas ? 'h-full' : 'gap-3',
            hasDebug && !hideDebug
              ? configFirst
                ? 'lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]'
                : 'lg:grid-cols-[minmax(20rem,0.72fr)_minmax(0,1.28fr)]'
              : 'grid-cols-1',
          )}
        >
          {!configFirst && debugPanel}
          {configTabs ? (
            <Tabs
              value={configTabs.value}
              onValueChange={configTabs.onValueChange}
              className="min-h-0 min-w-0"
            >
              {configPanel}
            </Tabs>
          ) : (
            configPanel
          )}
          {configFirst && debugPanel}
        </div>
      </TabsContent>
    </Tabs>
  );
}
