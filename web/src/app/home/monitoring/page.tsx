import React, {
  Suspense,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@/components/ui/select';
import LoadErrorState from '@/components/LoadErrorState';
import { PageFilters } from '@/components/page/page-controls';
import { PageHeader } from '@/components/page/page-header';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  ChevronRight,
  ChevronDown,
  ExternalLink,
  RefreshCw,
  Sparkles,
  CheckCircle2,
  Activity,
} from 'lucide-react';
import { TabState } from './components/TabState';
import SystemStatusCard from './components/overview-cards/SystemStatusCards';
import TrafficChart from './components/overview-cards/TrafficChart';
import UpgradeChecksBanner from '@/app/home/components/upgrade-checks/UpgradeChecks';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { MonitoringRecordHeader } from './components/MonitoringRecordHeader';
import RecentFailures from './components/RecentFailures';
import DashboardActions from './components/DashboardActions';
import MonitoringFilters from './components/filters/MonitoringFilters';
import TokenMonitoring from './components/TokenMonitoring';
import { ExportDropdown } from './components/ExportDropdown';
import { useMonitoringFilters } from './hooks/useMonitoringFilters';
import { useMonitoringData } from './hooks/useMonitoringData';
import { useFeedbackData } from './hooks/useFeedbackData';
import { FeedbackStatsCards } from './components/FeedbackCard';
import { FeedbackList } from './components/FeedbackList';
import ExecutionOverviewCards from './components/overview-cards/ExecutionOverviewCards';
import ExecutionTable from './components/executions/ExecutionTable';
import ExecutionDetailSheet, {
  type ExecutionSelection,
} from './components/executions/ExecutionDetailSheet';
import { useExecutions } from './hooks/useExecutions';
import { cn } from '@/lib/utils';
import { resolveMonitoringWindow } from './utils/dateUtils';
import { LoadingPage } from '@/components/ui/loading-spinner';
import { useCurrentWorkspace } from '@/app/infra/http';

function MonitoringPageContent() {
  const { t, i18n } = useTranslation();
  const currentWorkspace = useCurrentWorkspace();
  const canExport =
    currentWorkspace?.permissions.includes('data.export') ?? false;
  const {
    filterState,
    setSelectedBots,
    setSelectedPipelines,
    setTimeRange,
    setCustomDateRange,
    setExecutionMode,
    setExecutionStatus,
    setExecutionHandling,
    resetFilters,
  } = useMonitoringFilters();
  const executionHandling = filterState.handling ?? 'all';
  const executionMode = filterState.mode ?? 'all';
  const executionStatus = filterState.statusGroup ?? 'all';
  const {
    data,
    loading: monitoringRefreshing,
    error,
    refetch,
  } = useMonitoringData({
    ...filterState,
    mode: executionMode,
    statusGroup: executionStatus,
  });
  const [dashboardRefreshKey, setDashboardRefreshKey] = useState(0);

  // Freeze the window between dashboard refreshes so drill-downs use the same bounds.
  const monitoringWindow = useMemo(
    () =>
      resolveMonitoringWindow(
        filterState.timeRange,
        filterState.customDateRange,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterState.timeRange, filterState.customDateRange, dashboardRefreshKey],
  );

  const [executionOffset, setExecutionOffset] = useState(0);
  const [selectedExecution, setSelectedExecution] =
    useState<ExecutionSelection | null>(null);
  const executionOpener = useRef<HTMLElement | null>(null);
  const openExecution = (row: ExecutionSelection, trigger: HTMLElement) => {
    executionOpener.current = trigger;
    setSelectedExecution(row);
  };
  const EXECUTIONS_PAGE_SIZE = 50;

  const {
    result: executionResult,
    loading: executionRefreshing,
    error: executionError,
    refetch: refetchExecutions,
  } = useExecutions(
    {
      selectedBots: filterState.selectedBots,
      selectedPipelines: filterState.selectedPipelines,
      selectedAgents: [],
      source: 'all',
      mode: executionMode,
      handling: executionHandling,
      statusGroup: executionStatus,
      timeRange: filterState.timeRange,
      customDateRange: filterState.customDateRange,
      limit: EXECUTIONS_PAGE_SIZE,
      offset: executionOffset,
    },
    monitoringWindow,
  );

  // Reset paging whenever the execution filters narrow the result set.
  useEffect(() => {
    setExecutionOffset(0);
  }, [
    executionMode,
    executionHandling,
    executionStatus,
    filterState.selectedBots,
    filterState.selectedPipelines,
    filterState.timeRange,
    filterState.customDateRange,
  ]);

  const [feedbackType, setFeedbackType] = useState<'all' | 'like' | 'dislike'>(
    'all',
  );
  const feedbackHeading = useRef<HTMLHeadingElement>(null);
  const {
    stats: feedbackStats,
    list: feedbackList,
    exportQuery: feedbackQuery,
    offset: feedbackOffset,
    pageSize: feedbackPageSize,
    goTo: goToFeedbackPage,
  } = useFeedbackData(
    {
      mode: executionMode,
      statusGroup: executionStatus,
      botIds:
        filterState.selectedBots.length > 0
          ? filterState.selectedBots
          : undefined,
      pipelineIds:
        filterState.selectedPipelines.length > 0
          ? filterState.selectedPipelines
          : undefined,
      startTime: monitoringWindow.startTime,
      endTime: monitoringWindow.endTime,
      feedbackType: feedbackType === 'all' ? undefined : feedbackType,
    },
    JSON.stringify([filterState.timeRange, filterState.customDateRange]),
    dashboardRefreshKey,
  );

  const feedbackPage = feedbackList.data;
  const turnFeedbackPage = (offset: number) => {
    feedbackHeading.current?.focus({ preventScroll: true });
    goToFeedbackPage(offset);
  };
  const loading = monitoringRefreshing && !data;
  const executionLoading = executionRefreshing && !executionResult;
  const refreshing =
    monitoringRefreshing ||
    executionRefreshing ||
    feedbackStats.loading ||
    feedbackList.loading;
  const countdown = useRef(0);
  const intervalRef = useRef(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  // Combined refresh handler for both monitoring and feedback data
  const handleRefresh = useCallback(() => {
    countdown.current = intervalRef.current;
    setRemainingSeconds(countdown.current);
    refetch();
    refetchExecutions();
    setDashboardRefreshKey((k) => k + 1);
  }, [refetch, refetchExecutions]);

  const [refreshInterval, setRefreshInterval] = useState(() => {
    try {
      const saved = Number(
        localStorage.getItem('langbot-dashboard-refresh-interval'),
      );
      return [5, 15, 30, 60, 300].includes(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });
  const refreshState = useRef({ handleRefresh, busy: false });
  useEffect(() => {
    refreshState.current = { handleRefresh, busy: refreshing };
  }, [handleRefresh, refreshing]);
  useEffect(() => {
    intervalRef.current = refreshInterval;
    countdown.current = refreshInterval;
    setRemainingSeconds(refreshInterval);
    if (!refreshInterval || error) return;
    const timer = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !refreshState.current.busy
      ) {
        countdown.current = Math.max(0, countdown.current - 1);
        setRemainingSeconds(countdown.current);
        if (countdown.current === 0) {
          refreshState.current.busy = true;
          refreshState.current.handleRefresh();
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [refreshInterval, error]);

  // State for expanded errors
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null);

  // State for controlled tabs
  const [activeTab, setActiveTab] = useState<string>('executions');

  const pendingHeading = useRef<HTMLHeadingElement>(null);
  const executionTab = useRef<HTMLButtonElement>(null);
  const showFailedExecutions = () => {
    setExecutionStatus('failed');
    setExecutionOffset(0);
    setActiveTab('executions');
    executionTab.current?.focus({ preventScroll: true });
    executionTab.current?.scrollIntoView({
      block: 'center',
      inline: 'nearest',
    });
  };

  // Resolve the owning record server-side, including records outside this page.
  const openMessageExecution = (identifier: string, trigger: HTMLElement) => {
    openExecution({ source: 'auto', id: identifier }, trigger);
  };

  return (
    <div className="@container/monitoring h-full w-full overflow-x-hidden overflow-y-auto">
      <PageHeader
        className="pb-4"
        title={t('monitoring.title')}
        description={t('monitoring.description')}
      />
      <DashboardActions />
      {currentWorkspace?.permissions.includes('resource.view') && (
        <div className="mb-5 grid gap-3 @3xl/monitoring:grid-cols-2">
          <RecentFailures
            filters={filterState}
            refreshKey={dashboardRefreshKey}
            onSelect={openExecution}
            timeWindow={monitoringWindow}
            onShowMore={showFailedExecutions}
          />
          <section
            aria-labelledby="dashboard-pending"
            className="min-w-0 rounded-lg border p-3"
          >
            <h2
              ref={pendingHeading}
              tabIndex={-1}
              id="dashboard-pending"
              className="mb-2 w-fit rounded text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('adminNav.dashboard.pending')}
            </h2>
            <UpgradeChecksBanner
              dashboardHeading={pendingHeading}
              refreshKey={dashboardRefreshKey}
            />
          </section>
        </div>
      )}
      {/* One row: what is shown comes first, how to narrow it down stays small. */}
      <div className="sticky top-0 z-10 flex flex-wrap items-start gap-2 bg-background pb-3">
        <MonitoringFilters
          selectedBots={filterState.selectedBots}
          selectedPipelines={filterState.selectedPipelines}
          timeRange={filterState.timeRange}
          onBotsChange={setSelectedBots}
          onPipelinesChange={setSelectedPipelines}
          onTimeRangeChange={setTimeRange}
          customDateRange={filterState.customDateRange}
          onCustomDateRangeChange={setCustomDateRange}
          mode={executionMode}
          onModeChange={setExecutionMode}
          statusGroup={executionStatus}
          onStatusGroupChange={setExecutionStatus}
          handling={executionHandling}
          onHandlingChange={setExecutionHandling}
          onReset={resetFilters}
        />
        <div className="ml-auto flex shrink-0 items-center gap-2 [&_button]:h-9">
          {canExport && (
            <ExportDropdown
              filterState={filterState}
              feedbackQuery={feedbackQuery}
            />
          )}
          <div className="relative flex items-center overflow-hidden rounded-lg border bg-background shadow-xs">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing}
              aria-label={t('monitoring.refreshData')}
              className="gap-2 rounded-none px-3"
            >
              <RefreshCw
                className={cn('size-3.5', refreshing && 'animate-spin')}
              />
              <span className="@max-3xl/monitoring:hidden">
                {t('monitoring.refreshData')}
              </span>
              {refreshInterval > 0 && (
                <span className="min-w-8 text-right text-xs tabular-nums text-muted-foreground">
                  {remainingSeconds}s
                </span>
              )}
            </Button>
            <Select
              value={String(refreshInterval)}
              onValueChange={(value) => {
                setRefreshInterval(Number(value));
                try {
                  localStorage.setItem(
                    'langbot-dashboard-refresh-interval',
                    value,
                  );
                } catch {
                  /* Storage may be unavailable. */
                }
              }}
            >
              <SelectTrigger
                className="w-11 justify-center rounded-l-none border-0 border-l px-2 shadow-none [&>svg:last-child]:hidden"
                aria-label={t('monitoring.autoRefreshLabel')}
                title={
                  refreshInterval
                    ? t('monitoring.autoRefreshEvery', {
                        seconds: refreshInterval,
                      })
                    : t('monitoring.autoRefreshOff')
                }
              >
                <span aria-hidden="true">
                  <ChevronDown className="size-3.5" />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">
                  {t('monitoring.autoRefreshOff')}
                </SelectItem>
                {[5, 15, 30, 60, 300].map((seconds) => (
                  <SelectItem key={seconds} value={String(seconds)}>
                    {t('monitoring.autoRefreshEvery', { seconds })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {refreshInterval > 0 && (
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-primary/10"
                aria-hidden="true"
              >
                <div
                  className="h-full origin-left bg-primary/70 transition-transform duration-700 ease-linear motion-reduce:transition-none"
                  style={{
                    transform: `scaleX(${remainingSeconds / refreshInterval})`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="relative z-0 flex flex-col gap-6 pb-4">
        {/* Overview Section: the execution metrics and the runtime status share
              one grid, so a card always lands in the same row regardless of how
              many metrics reported. */}
        <div className="grid grid-cols-1 gap-4 @md/monitoring:grid-cols-2 @4xl/monitoring:grid-cols-4">
          <ExecutionOverviewCards
            summary={executionResult?.summary ?? null}
            loading={executionLoading}
            activeSessions={data?.overview?.activeSessions ?? null}
          />
          <SystemStatusCard refreshKey={dashboardRefreshKey} />
        </div>

        {/* Traffic Chart */}
        {error ? (
          <LoadErrorState
            title={t('monitoring.loadError')}
            onRetry={refetch}
            busy={monitoringRefreshing}
            compact
          />
        ) : (
          <TrafficChart traffic={data?.traffic} loading={loading} />
        )}

        {/* Tabs Section */}
        {!error && !loading && data && (
          <div
            className="text-sm text-muted-foreground space-y-1"
            role="status"
          >
            {data.totalCount.llmCalls + data.totalCount.embeddingCalls >
              data.modelCalls.length && (
              <p>
                {t('monitoring.partialModelCalls', {
                  shown: data.modelCalls.length,
                  total:
                    data.totalCount.llmCalls + data.totalCount.embeddingCalls,
                })}
              </p>
            )}
            {(data.totalCount.toolCalls ?? 0) > data.toolCalls.length && (
              <p>
                {t('monitoring.partialToolCalls', {
                  shown: data.toolCalls.length,
                  total: data.totalCount.toolCalls,
                })}
              </p>
            )}
            {data.totalCount.errors > data.errors.length && (
              <p>
                {t('monitoring.partialErrors', {
                  shown: data.errors.length,
                  total: data.totalCount.errors,
                })}
              </p>
            )}
          </div>
        )}
        {/* Detail records region: one fixed-height surface for every tab. Tab
              switches and expanded records scroll inside it, so the page never
              resizes and nothing below the fold is pushed out of view. */}
        <div className="bg-card flex h-[min(72vh,48rem)] min-h-[24rem] flex-col overflow-hidden rounded-xl border">
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="flex h-full min-h-0 w-full flex-col gap-0"
          >
            <div className="border-b px-3 pt-4 pb-3 sm:px-6">
              <TabsList className="h-12 w-full justify-start gap-1 overflow-x-auto p-1 sm:w-auto">
                <TabsTrigger
                  ref={executionTab}
                  value="executions"
                  className="px-3 py-2 sm:px-6"
                >
                  {t('monitoring.execution.tabs.executions')}
                </TabsTrigger>

                <TabsTrigger value="modelCalls" className="px-3 py-2 sm:px-6">
                  {t('monitoring.tabs.modelCalls')}
                </TabsTrigger>
                <TabsTrigger value="tokens" className="px-3 py-2 sm:px-6">
                  {t('monitoring.tabs.tokens')}
                </TabsTrigger>
                <TabsTrigger value="feedback" className="px-3 py-2 sm:px-6">
                  {t('monitoring.tabs.feedback')}
                </TabsTrigger>
                <TabsTrigger value="errors" className="px-3 py-2 sm:px-6">
                  {t('monitoring.tabs.errors')}
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent
              value="executions"
              className="m-0 flex min-h-0 flex-1 flex-col"
            >
              <p className="px-3 pt-4 text-sm text-muted-foreground sm:px-6">
                {t('monitoring.execution.subtitle')}
              </p>

              {executionError ? (
                <div className="px-3 pt-4 sm:px-6">
                  <LoadErrorState
                    title={t('monitoring.execution.detail.loadError')}
                    onRetry={handleRefresh}
                    busy={refreshing}
                  />
                </div>
              ) : (
                <>
                  <div className="min-h-0 flex-1 overflow-hidden px-3 pt-4 pb-4 sm:px-6">
                    {executionLoading ? (
                      <TabState loading rows={6} />
                    ) : (executionResult?.items.length ?? 0) === 0 ? (
                      <TabState
                        icon={<Activity className="h-12 w-12" />}
                        title={t('monitoring.execution.empty')}
                      />
                    ) : (
                      <ExecutionTable
                        rows={executionResult?.items ?? []}
                        selectedId={selectedExecution?.id}
                        onSelect={openExecution}
                      />
                    )}
                  </div>
                  {executionResult &&
                    executionResult.total > EXECUTIONS_PAGE_SIZE && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-3 sm:px-6">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={executionOffset === 0}
                          onClick={() =>
                            setExecutionOffset(
                              Math.max(
                                0,
                                executionOffset - EXECUTIONS_PAGE_SIZE,
                              ),
                            )
                          }
                        >
                          {t('operationTrace.previousPage')}
                        </Button>
                        <span className="text-xs text-muted-foreground">
                          {executionOffset + 1}–
                          {Math.min(
                            executionOffset + EXECUTIONS_PAGE_SIZE,
                            executionResult.total,
                          )}{' '}
                          / {executionResult.total}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!executionResult.has_more}
                          onClick={() =>
                            setExecutionOffset(
                              executionOffset + EXECUTIONS_PAGE_SIZE,
                            )
                          }
                        >
                          {t('operationTrace.nextPage')}
                        </Button>
                      </div>
                    )}
                </>
              )}
            </TabsContent>

            <TabsContent
              value="modelCalls"
              className="m-0 min-h-0 flex-1 overflow-y-auto p-3 sm:p-6"
            >
              {error ? (
                <TabState title={t('monitoring.loadError')} />
              ) : (
                <div>
                  {loading && <TabState loading rows={6} />}

                  {!loading &&
                    data &&
                    data.modelCalls &&
                    data.modelCalls.length > 0 && (
                      <div className="space-y-4">
                        {data.modelCalls.map((call) => {
                          // A recorded call names the record it belongs to, so
                          // the whole card opens it; without a match the card
                          // stays static instead of pretending to be a link.
                          const target = call.messageId;
                          const openTarget = (
                            event: React.SyntheticEvent<HTMLDivElement>,
                          ) => {
                            if (target)
                              openMessageExecution(target, event.currentTarget);
                          };
                          return (
                            <Card
                              key={call.id}
                              role={target ? 'button' : undefined}
                              tabIndex={target ? 0 : undefined}
                              aria-label={
                                target
                                  ? t('monitoring.execution.detail.openObject')
                                  : undefined
                              }
                              onClick={target ? openTarget : undefined}
                              onKeyDown={
                                target
                                  ? (
                                      event: React.KeyboardEvent<HTMLDivElement>,
                                    ) => {
                                      if (
                                        event.target === event.currentTarget &&
                                        (event.key === 'Enter' ||
                                          event.key === ' ')
                                      ) {
                                        event.preventDefault();
                                        openTarget(event);
                                      }
                                    }
                                  : undefined
                              }
                              className={cn(
                                'gap-0 px-4 py-4 transition-all duration-200 sm:px-5 sm:py-5',
                                target &&
                                  'cursor-pointer hover:bg-muted/40 focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
                              )}
                            >
                              <div className="flex justify-between items-start mb-3">
                                <div className="flex-1">
                                  {/* The stored id is the owning record: a
                                      Pipeline's message, or an Agent run's id
                                      that the card itself opens. */}
                                  {call.messageId && (
                                    <div className="flex items-center gap-2 mb-1">
                                      <span className="text-xs text-muted-foreground font-mono">
                                        Query ID: {call.messageId}
                                      </span>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-5 px-1.5 text-xs"
                                        onClick={(event) => {
                                          // The card itself opens the call's
                                          // record; this button is the more
                                          // specific message target.
                                          event.stopPropagation();
                                          openMessageExecution(
                                            call.messageId!,
                                            event.currentTarget,
                                          );
                                        }}
                                      >
                                        <ExternalLink className="w-3 h-3 mr-1" />
                                        {t(
                                          'monitoring.messageList.viewConversation',
                                        )}
                                      </Button>
                                    </div>
                                  )}
                                  <div className="flex items-center gap-2 mb-2">
                                    {/* Model Type Badge */}
                                    <Badge
                                      variant="outline"
                                      className={
                                        call.modelType === 'llm'
                                          ? 'bg-accent text-accent-foreground'
                                          : 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200'
                                      }
                                    >
                                      {call.modelType === 'llm'
                                        ? t('monitoring.modelCalls.llmModel')
                                        : t(
                                            'monitoring.modelCalls.embeddingModel',
                                          )}
                                    </Badge>
                                    {/* Call Type Badge for Embedding */}
                                    {call.modelType === 'embedding' &&
                                      call.callType && (
                                        <Badge
                                          variant="outline"
                                          className={
                                            call.callType === 'retrieve'
                                              ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900 dark:text-cyan-200'
                                              : 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
                                          }
                                        >
                                          {call.callType === 'retrieve'
                                            ? t(
                                                'monitoring.modelCalls.retrieveCall',
                                              )
                                            : t(
                                                'monitoring.modelCalls.embeddingCall',
                                              )}
                                        </Badge>
                                      )}
                                    {/* Status Badge */}
                                    <Badge
                                      variant="outline"
                                      className={
                                        call.status === 'success'
                                          ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                                          : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                                      }
                                    >
                                      {call.status}
                                    </Badge>
                                  </div>
                                  {/* Model Name */}
                                  <div className="font-medium text-sm text-foreground mb-2">
                                    {call.modelName}
                                  </div>
                                  {/* Context Info - only for LLM calls */}
                                  {call.modelType === 'llm' &&
                                    call.botName &&
                                    call.pipelineName && (
                                      <div className="text-xs text-muted-foreground mb-1">
                                        {call.botName} → {call.pipelineName}
                                      </div>
                                    )}
                                  {/* Token Info */}
                                  <div className="text-xs text-muted-foreground space-y-1">
                                    <div className="flex flex-wrap gap-4">
                                      {call.modelType === 'llm' &&
                                        call.tokens && (
                                          <>
                                            <span>
                                              {t(
                                                'monitoring.llmCalls.inputTokens',
                                              )}
                                              : {call.tokens.input}
                                            </span>
                                            <span>
                                              {t(
                                                'monitoring.llmCalls.outputTokens',
                                              )}
                                              : {call.tokens.output}
                                            </span>
                                            <span>
                                              {t(
                                                'monitoring.llmCalls.totalTokens',
                                              )}
                                              : {call.tokens.total}
                                            </span>
                                          </>
                                        )}
                                      {call.modelType === 'embedding' && (
                                        <>
                                          <span>
                                            {t(
                                              'monitoring.embeddingCalls.promptTokens',
                                            )}
                                            : {call.promptTokens}
                                          </span>
                                          <span>
                                            {t(
                                              'monitoring.embeddingCalls.totalTokens',
                                            )}
                                            : {call.totalTokens}
                                          </span>
                                          <span>
                                            {t(
                                              'monitoring.embeddingCalls.inputCount',
                                            )}
                                            : {call.inputCount}
                                          </span>
                                        </>
                                      )}
                                      <span>
                                        {t('monitoring.llmCalls.duration')}:{' '}
                                        {call.duration}ms
                                      </span>
                                      {call.cost && (
                                        <span>
                                          {t('monitoring.llmCalls.cost')}: $
                                          {call.cost.toFixed(4)}
                                        </span>
                                      )}
                                    </div>
                                    {/* Knowledge Base Info for Embedding */}
                                    {call.modelType === 'embedding' &&
                                      call.knowledgeBaseId && (
                                        <div>
                                          {t(
                                            'monitoring.embeddingCalls.knowledgeBase',
                                          )}
                                          : {call.knowledgeBaseId}
                                        </div>
                                      )}
                                    {/* Query Text for Embedding Retrieve */}
                                    {call.modelType === 'embedding' &&
                                      call.queryText && (
                                        <div className="mt-2 p-2 bg-muted rounded text-sm">
                                          <span className="text-muted-foreground">
                                            {t(
                                              'monitoring.embeddingCalls.queryText',
                                            )}
                                            :{' '}
                                          </span>
                                          <span className="text-foreground">
                                            {call.queryText.length > 100
                                              ? call.queryText.substring(
                                                  0,
                                                  100,
                                                ) + '...'
                                              : call.queryText}
                                          </span>
                                        </div>
                                      )}
                                  </div>
                                  {call.errorMessage && (
                                    <div className="mt-2 text-xs text-red-600 dark:text-red-400">
                                      Error: {call.errorMessage}
                                    </div>
                                  )}
                                </div>
                                <span className="ml-4 flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
                                  {call.timestamp.toLocaleString(
                                    i18n.resolvedLanguage,
                                  )}
                                  {target && (
                                    <ChevronRight className="h-4 w-4" />
                                  )}
                                </span>
                              </div>
                            </Card>
                          );
                        })}
                      </div>
                    )}

                  {!loading &&
                    (!data ||
                      !data.modelCalls ||
                      data.modelCalls.length === 0) && (
                      <TabState
                        icon={<Sparkles className="h-12 w-12" />}
                        title={t('monitoring.modelCalls.noData')}
                      />
                    )}
                </div>
              )}
            </TabsContent>

            <TabsContent
              value="tokens"
              className="m-0 min-h-0 flex-1 overflow-y-auto p-3 sm:p-6"
            >
              <TokenMonitoring
                mode={executionMode}
                statusGroup={executionStatus}
                botIds={
                  filterState.selectedBots.length > 0
                    ? filterState.selectedBots
                    : undefined
                }
                pipelineIds={
                  filterState.selectedPipelines.length > 0
                    ? filterState.selectedPipelines
                    : undefined
                }
                startTime={monitoringWindow.startTime}
                endTime={monitoringWindow.endTime}
                refreshKey={dashboardRefreshKey}
              />
            </TabsContent>

            <TabsContent
              value="feedback"
              className="m-0 min-h-0 flex-1 overflow-y-auto p-3 sm:p-6"
            >
              {/* Feedback Stats Cards */}
              <div className="mb-6">
                {feedbackStats.failed ? (
                  <LoadErrorState
                    compact
                    title={t('monitoring.feedback.statsFailed')}
                    busy={feedbackStats.loading}
                    onRetry={feedbackStats.retry}
                  />
                ) : (
                  <FeedbackStatsCards
                    stats={feedbackStats.data}
                    loading={feedbackStats.loading && !feedbackStats.data}
                  />
                )}
              </div>

              {/* Feedback List */}
              <h3
                ref={feedbackHeading}
                tabIndex={-1}
                className="mb-2 w-fit rounded text-lg font-semibold focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('monitoring.feedback.feedbackList')}
              </h3>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <PageFilters
                  label={t('monitoring.feedback.feedbackList')}
                  value={feedbackType}
                  onChange={setFeedbackType}
                  options={[
                    { value: 'all', label: t('adminNav.list.all') },
                    {
                      value: 'like',
                      label: t('monitoring.feedback.like'),
                    },
                    {
                      value: 'dislike',
                      label: t('monitoring.feedback.dislike'),
                    },
                  ]}
                />
                {(feedbackOffset > 0 ||
                  (feedbackPage?.total ?? 0) > feedbackPageSize) && (
                  <nav
                    aria-label={t('monitoring.feedback.feedbackList')}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={feedbackOffset === 0}
                      onClick={() =>
                        turnFeedbackPage(
                          Math.floor((feedbackOffset - 1) / feedbackPageSize) *
                            feedbackPageSize,
                        )
                      }
                    >
                      {t('operationTrace.previousPage')}
                    </Button>
                    {feedbackPage && (
                      <span role="status" className="text-sm tabular-nums">
                        {feedbackOffset + 1}–
                        {feedbackOffset + feedbackPage.records.length} /{' '}
                        {feedbackPage.total}
                      </span>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        feedbackList.loading ||
                        !feedbackPage ||
                        feedbackPage.next == null
                      }
                      onClick={() =>
                        feedbackPage?.next != null &&
                        turnFeedbackPage(feedbackPage.next)
                      }
                    >
                      {t('operationTrace.nextPage')}
                    </Button>
                  </nav>
                )}
              </div>
              {feedbackPage &&
                feedbackPage.next === null &&
                feedbackOffset + feedbackPage.records.length <
                  feedbackPage.total && (
                  <p className="mb-3 text-sm text-muted-foreground">
                    {t('monitoring.feedback.pageLimit')}
                  </p>
                )}
              {feedbackList.failed ? (
                <LoadErrorState
                  compact
                  title={t('monitoring.feedback.listFailed')}
                  busy={feedbackList.loading}
                  onRetry={feedbackList.retry}
                />
              ) : (
                <FeedbackList
                  feedback={feedbackPage?.records ?? []}
                  filtered={
                    feedbackType !== 'all' ||
                    executionMode !== 'all' ||
                    executionStatus !== 'all' ||
                    filterState.selectedBots.length > 0 ||
                    filterState.selectedPipelines.length > 0 ||
                    filterState.timeRange !== 'last24Hours'
                  }
                  loading={feedbackList.loading && !feedbackList.data}
                  onViewMessage={openMessageExecution}
                />
              )}
            </TabsContent>

            <TabsContent
              value="errors"
              className="m-0 min-h-0 flex-1 overflow-y-auto p-3 sm:p-6"
            >
              {error ? (
                <TabState title={t('monitoring.loadError')} />
              ) : (
                <div>
                  {loading && <TabState loading rows={6} />}

                  {!loading &&
                    data &&
                    data.errors &&
                    data.errors.length > 0 && (
                      <div className="space-y-4">
                        {data.errors.map((error) => (
                          <Collapsible
                            key={error.id}
                            open={expandedErrorId === error.id}
                            onOpenChange={(open) =>
                              setExpandedErrorId(open ? error.id : null)
                            }
                            asChild
                          >
                            <Card className="gap-0 overflow-hidden border-red-200 py-0 dark:border-red-900">
                              <MonitoringRecordHeader
                                title={
                                  <>
                                    <span className="text-red-700 dark:text-red-300">
                                      {error.errorType}
                                    </span>
                                    <span className="text-muted-foreground">
                                      {[error.botName, error.pipelineName]
                                        .filter(Boolean)
                                        .join(' → ')}
                                    </span>
                                  </>
                                }
                                timestamp={error.timestamp}
                                onViewMessage={
                                  error.messageId
                                    ? (trigger) =>
                                        openMessageExecution(
                                          error.messageId!,
                                          trigger,
                                        )
                                    : undefined
                                }
                              >
                                <span className="line-clamp-2 text-sm [overflow-wrap:anywhere]">
                                  {error.errorMessage}
                                </span>
                                {error.messageId && (
                                  <span className="truncate font-mono text-xs text-muted-foreground group-data-[state=open]:whitespace-normal group-data-[state=open]:[overflow-wrap:anywhere]">
                                    Query ID: {error.messageId}
                                  </span>
                                )}
                              </MonitoringRecordHeader>
                              <CollapsibleContent className="border-t p-3 sm:p-5">
                                <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
                                  {/* Error Details */}
                                  <div className="bg-red-50 dark:bg-red-900/20 rounded-lg p-3">
                                    <h4 className="text-sm font-semibold text-red-700 dark:text-red-400 mb-3">
                                      {t('monitoring.errors.errorMessage')}
                                    </h4>
                                    <div className="text-sm text-red-600 dark:text-red-400 whitespace-pre-wrap break-words">
                                      {error.errorMessage}
                                    </div>
                                  </div>

                                  {/* Context Info */}
                                  <div className="bg-muted rounded-lg p-3">
                                    <h4 className="text-sm font-semibold text-foreground mb-3">
                                      {t('monitoring.messageList.viewDetails')}
                                    </h4>
                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                                      <div className="bg-background rounded p-2">
                                        <div className="text-muted-foreground">
                                          {t('monitoring.messageList.bot')}
                                        </div>
                                        <div className="font-medium text-foreground">
                                          {error.botName}
                                        </div>
                                      </div>
                                      <div className="bg-background rounded p-2">
                                        <div className="text-muted-foreground">
                                          {t('monitoring.messageList.pipeline')}
                                        </div>
                                        <div className="font-medium text-foreground">
                                          {error.pipelineName}
                                        </div>
                                      </div>
                                      {error.sessionId && (
                                        <div className="bg-background rounded p-2">
                                          <div className="text-muted-foreground">
                                            {t('monitoring.sessions.sessionId')}
                                          </div>
                                          <div className="font-medium text-foreground">
                                            {error.sessionId}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  {/* Stack Trace */}
                                  {error.stackTrace && (
                                    <div className="bg-muted rounded-lg p-3">
                                      <h4 className="text-sm font-semibold text-foreground mb-3">
                                        {t('monitoring.errors.stackTrace')}
                                      </h4>
                                      <pre className="text-xs text-muted-foreground overflow-auto max-h-60 bg-background p-3 rounded whitespace-pre-wrap break-words">
                                        {error.stackTrace}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              </CollapsibleContent>
                            </Card>
                          </Collapsible>
                        ))}
                      </div>
                    )}

                  {!loading &&
                    (!data || !data.errors || data.errors.length === 0) && (
                      <TabState
                        icon={
                          <CheckCircle2 className="h-12 w-12 text-green-500 dark:text-green-600" />
                        }
                        title={t('monitoring.errors.noErrors')}
                      />
                    )}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Execution trace drawer */}
      <ExecutionDetailSheet
        row={selectedExecution}
        returnFocusRef={executionOpener}
        fallbackFocusRef={
          activeTab === 'feedback' ? feedbackHeading : undefined
        }
        onSelect={setSelectedExecution}
        onClose={() => setSelectedExecution(null)}
      />
    </div>
  );
}

export default function MonitoringPage() {
  const workspace = useCurrentWorkspace()?.workspace.uuid;
  return (
    <Suspense fallback={<LoadingPage />}>
      <MonitoringPageContent key={workspace ?? 'pending'} />
    </Suspense>
  );
}
