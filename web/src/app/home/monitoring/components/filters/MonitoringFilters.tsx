import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import LoadErrorState from '@/components/LoadErrorState';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ClearableInput } from '@/components/ui/clearable-input';
import { Input } from '@/components/ui/input';
import { ChevronDown, ListFilter, RotateCcw, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DateRange } from '../../types/monitoring';
import { formatMonitoringDateRange } from '../../utils/dateUtils';
import { Label } from '@/components/ui/label';
import { backendClient, useCurrentWorkspace } from '@/app/infra/http';
import { TimeRangeOption } from '../../types/monitoring';
import type {
  ExecutionHandlingFilter,
  ExecutionModeFilter,
} from '@/app/infra/entities/api/monitoring-executions';

interface MonitoringFiltersProps {
  selectedBots: string[];
  selectedPipelines: string[];
  timeRange: TimeRangeOption;
  customDateRange?: DateRange | null;
  onCustomDateRangeChange?: (range: DateRange) => void;
  onBotsChange: (bots: string[]) => void;
  onPipelinesChange: (pipelines: string[]) => void;
  onTimeRangeChange: (timeRange: TimeRangeOption) => void;
  mode?: ExecutionModeFilter;
  onModeChange?: (value: ExecutionModeFilter) => void;
  statusGroup?: string;
  onStatusGroupChange?: (value: string) => void;
  handling?: ExecutionHandlingFilter;
  onHandlingChange?: (value: ExecutionHandlingFilter) => void;
  onReset: () => void;
}

const HANDLING_OPTIONS = ['ai', 'command', 'plugin', 'policy'] as const;

const HANDLING_COLORS: Record<string, string> = {
  ai: 'bg-emerald-500',
  command: 'bg-sky-500',
  plugin: 'bg-violet-500',
  policy: 'bg-amber-500',
};

const STATUS_GROUP_OPTIONS = [
  'completed',
  'failed',
  'running',
  'queued',
  'cancelled',
  'ignored',
];

const STATUS_COLORS: Record<string, string> = {
  completed: 'text-emerald-700 dark:text-emerald-400',
  failed: 'text-red-600 dark:text-red-400',
  running: 'text-info-foreground',
  queued: 'text-amber-700 dark:text-amber-400',
  cancelled: 'text-slate-600 dark:text-slate-400',
  ignored: 'text-muted-foreground',
};

interface Bot {
  uuid: string;
  name: string;
  iconURL: string;
}

const PROCESSOR_SOURCES = ['pipelines', 'workflows'] as const;

const PROCESSOR_GROUPS = [
  ['pipeline', 'monitoring.execution.kind.pipeline'],
  ['agent', 'monitoring.execution.kind.agent'],
  ['workflow', 'monitoring.execution.kind.workflow'],
  ['event_processor', 'agents.eventProcessor.type'],
  ['command_processor', 'agents.commandProcessor.type'],
] as const;

function ActiveFilters({
  items,
  className,
  fallback,
}: {
  items: { key: string; label: string | undefined; clear: () => void }[];
  className: string;
  fallback: React.RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  const group = useRef<HTMLDivElement>(null);
  if (!items.length) return null;
  return (
    <div ref={group} className={className}>
      {items.map((item, index) => (
        <Button
          key={item.key}
          type="button"
          size="sm"
          variant="secondary"
          className="h-7 max-w-40 gap-1 px-2 font-normal pointer-coarse:min-h-9"
          title={item.label}
          aria-label={t('monitoring.filters.remove', { name: item.label })}
          onClick={() => {
            const buttons = group.current?.querySelectorAll('button');
            (
              buttons?.[index + 1] ??
              buttons?.[index - 1] ??
              fallback.current
            )?.focus();
            item.clear();
          }}
        >
          <span className="truncate">{item.label}</span>
          <X className="size-3 shrink-0" aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

export default function MonitoringFilters({
  selectedBots,
  selectedPipelines,
  timeRange,
  customDateRange,
  onCustomDateRangeChange,
  onBotsChange,
  onPipelinesChange,
  onTimeRangeChange,
  mode,
  onModeChange,
  statusGroup,
  onStatusGroupChange,
  handling,
  onHandlingChange,
  onReset,
}: MonitoringFiltersProps) {
  const { t, i18n } = useTranslation();
  const filtersTrigger = useRef<HTMLButtonElement>(null);
  const botTrigger = useRef<HTMLButtonElement>(null);
  const timeTrigger = useRef<HTMLButtonElement>(null);
  const customLabel =
    timeRange === 'custom' && customDateRange
      ? formatMonitoringDateRange(customDateRange, i18n.resolvedLanguage)
      : undefined;
  const workspace = useCurrentWorkspace()?.workspace.uuid;
  const [bots, setBots] = useState<Bot[]>([]);
  const { pipelines, quotaSources, refreshProcessorSource } = useSidebarData();
  const processors = pipelines.filter((item) => item.id);
  // Refresh previously loaded catalogs on entry; an initial load already belongs to the workspace.
  const sourcesOnEntry = useRef(
    PROCESSOR_SOURCES.filter((source) => quotaSources[source] !== 'loading'),
  );
  useEffect(() => {
    const previous = sourcesOnEntry.current;
    sourcesOnEntry.current = [];
    previous.forEach((source) => void refreshProcessorSource(source));
  }, [refreshProcessorSource]);
  const failedSources = PROCESSOR_SOURCES.filter(
    (source) => quotaSources[source] === 'failed',
  );
  const loadingProcessors = PROCESSOR_SOURCES.some(
    (source) => quotaSources[source] === 'loading',
  );
  const [botStatus, setBotStatus] = useState<
    'loading' | 'ready' | 'failed' | 'retrying'
  >('loading');
  const [botAttempt, setBotAttempt] = useState(0);
  const botPicker = useRef<HTMLDivElement>(null);
  const botRetry = useRef<HTMLButtonElement>(null);

  // Fetch bots list
  useEffect(() => {
    let active = true;
    setBots([]);
    const fetchBots = async () => {
      try {
        const response = await backendClient.getBots();
        // Filter out bots without uuid and map to local Bot interface
        const validBots = (response.bots || [])
          .filter((bot): bot is typeof bot & { uuid: string } => !!bot.uuid)
          .map((bot) => ({
            uuid: bot.uuid,
            name: bot.name,
            iconURL: backendClient.getAdapterIconURL(bot.adapter),
          }));
        if (!active) return;
        if (botRetry.current && document.activeElement === botRetry.current) {
          botPicker.current?.querySelector('input')?.focus();
        }
        setBots(validBots);
        setBotStatus('ready');
      } catch {
        if (active) setBotStatus('failed');
      }
    };

    fetchBots();
    return () => {
      active = false;
    };
  }, [workspace, botAttempt]);

  const customPending = useRef(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const localDate = (date: Date) =>
    new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  const openCustom = () => {
    setFromDate(
      localDate(customDateRange?.from ?? new Date(Date.now() - 86400000)),
    );
    setToDate(localDate(customDateRange?.to ?? new Date()));
    setDateOpen(true);
  };
  const from = new Date(fromDate);
  const to = new Date(toDate);
  // Date normalizes a skipped local hour forward during a clock change.
  const skippedFrom =
    Number.isFinite(from.getTime()) &&
    localDate(from) !== fromDate.slice(0, 16);
  const skippedTo =
    Number.isFinite(to.getTime()) && localDate(to) !== toDate.slice(0, 16);
  const validDates =
    !skippedFrom &&
    !skippedTo &&
    Number.isFinite(from.getTime()) &&
    Number.isFinite(to.getTime()) &&
    from < to &&
    to.getTime() - from.getTime() <= 365 * 86400000 &&
    to.getTime() <= Date.now();
  const handleTimeRangeChange = (value: string) => {
    if (value === 'custom') customPending.current = true;
    else onTimeRangeChange(value as TimeRangeOption);
  };
  const toggleProcessors = (ids: string[], checked: boolean) => {
    const next = new Set(selectedPipelines);
    ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
    onPipelinesChange([...next]);
  };
  const [initialProcessorIds, setInitialProcessorIds] = useState<string[]>([]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const missingProcessorIds = [
    ...new Set([...initialProcessorIds, ...selectedPipelines]),
  ].filter(
    (id) => id === focusedId || !processors.some((item) => item.id === id),
  );
  const [processorSearch, setProcessorSearch] = useState('');
  const processorQuery = processorSearch.trim().toLowerCase();
  const matchesProcessor = (id: string, name = '') =>
    id.toLowerCase().includes(processorQuery) ||
    name.toLowerCase().includes(processorQuery);
  const shownProcessors = processors.filter((item) =>
    matchesProcessor(item.id, item.name),
  );
  const shownMissingIds = missingProcessorIds.filter((id) =>
    matchesProcessor(id, processors.find((item) => item.id === id)?.name),
  );
  const [initialBotIds, setInitialBotIds] = useState<string[]>([]);
  const [botSearch, setBotSearch] = useState('');
  const botOptions = [
    ...bots,
    ...[...new Set([...initialBotIds, ...selectedBots])]
      .filter((id) => !bots.some((bot) => bot.uuid === id))
      .map((uuid) => ({ uuid, name: uuid, iconURL: '' })),
  ];
  const query = botSearch.trim().toLowerCase();
  const shownBots = botOptions.filter(
    (bot) =>
      bot.name.toLowerCase().includes(query) ||
      bot.uuid.toLowerCase().includes(query),
  );
  const botLabel =
    selectedBots.length > 1
      ? `${t('monitoring.filters.bot')} · ${selectedBots.length}`
      : botOptions.find((bot) => bot.uuid === selectedBots[0])?.name;
  const executionFilters = [
    ...(onModeChange && mode && mode !== 'all'
      ? [
          {
            key: 'mode',
            label: t(
              `monitoring.execution.filters.${mode === 'real' ? 'modeLive' : 'modeDebug'}`,
            ),
            clear: () => onModeChange('all'),
          },
        ]
      : []),
    ...(onStatusGroupChange && statusGroup && statusGroup !== 'all'
      ? [
          {
            key: 'status',
            label: t(`monitoring.execution.status.${statusGroup}`),
            clear: () => onStatusGroupChange('all'),
          },
        ]
      : []),
    ...(onHandlingChange && handling && handling !== 'all'
      ? [
          {
            key: 'handling',
            label: t(`monitoring.execution.handling.${handling}`),
            clear: () => onHandlingChange('all'),
          },
        ]
      : []),
  ];
  const active = [
    ...(selectedBots.length
      ? [
          {
            key: 'bot',
            label: botLabel,
            clear: () => onBotsChange([]),
          },
        ]
      : []),
    ...(selectedPipelines.length
      ? [
          {
            key: 'processor',
            label:
              selectedPipelines.length === 1
                ? (processors.find((item) => item.id === selectedPipelines[0])
                    ?.name ?? selectedPipelines[0])
                : `${t('monitoring.filters.processor')} · ${selectedPipelines.length}`,
            clear: () => onPipelinesChange([]),
          },
        ]
      : []),
    ...executionFilters,
  ];
  const individualFilters = [
    ...selectedBots.map((id) => ({
      key: 'bot:' + id,
      label: bots.find((bot) => bot.uuid === id)?.name ?? id,
      clear: () => onBotsChange(selectedBots.filter((other) => other !== id)),
    })),
    ...selectedPipelines.map((id) => ({
      key: 'processor:' + id,
      label: processors.find((processor) => processor.id === id)?.name ?? id,
      clear: () =>
        onPipelinesChange(selectedPipelines.filter((other) => other !== id)),
    })),
    ...executionFilters,
  ];
  const changed = active.length > 0 || timeRange !== 'last24Hours';
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <Select
        value={timeRange === 'custom' ? '' : timeRange}
        onValueChange={handleTimeRangeChange}
      >
        <SelectTrigger
          id="monitoring-filter-time"
          ref={timeTrigger}
          aria-label={t('monitoring.filters.timeRange')}
          aria-description={customLabel}
          className="h-9 w-auto max-w-48 min-w-0 gap-2 @max-md/monitoring:max-w-32 @max-md/monitoring:px-2.5 [&>svg]:shrink-0"
          title={customLabel}
        >
          {customLabel ? (
            <span className="min-w-0 truncate text-xs tabular-nums">
              {customLabel}
            </span>
          ) : (
            <SelectValue />
          )}
        </SelectTrigger>
        <SelectContent
          onCloseAutoFocus={(event) => {
            if (customPending.current) {
              event.preventDefault();
              customPending.current = false;
              openCustom();
            }
          }}
        >
          <SelectItem value="lastHour">
            {t('monitoring.filters.lastHour')}
          </SelectItem>
          <SelectItem value="last6Hours">
            {t('monitoring.filters.last6Hours')}
          </SelectItem>
          <SelectItem value="last24Hours">
            {t('monitoring.filters.last24Hours')}
          </SelectItem>
          <SelectItem value="last7Days">
            {t('monitoring.filters.last7Days')}
          </SelectItem>
          {[30, 90, 180, 365].map((days) => (
            <SelectItem key={days} value={`last${days}Days`}>
              {t('monitoring.rangeDays', { days })}
            </SelectItem>
          ))}
          {onCustomDateRangeChange && (
            <SelectItem value="custom">
              {t('monitoring.customRange')}
            </SelectItem>
          )}{' '}
        </SelectContent>
      </Select>{' '}
      {onCustomDateRangeChange && (
        <>
          <Dialog open={dateOpen} onOpenChange={setDateOpen}>
            <DialogContent
              className="sm:max-w-md space-y-3"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                timeTrigger.current?.focus();
              }}
            >
              <DialogHeader>
                <DialogTitle>{t('monitoring.customRange')}</DialogTitle>
                <DialogDescription>
                  {t('monitoring.rangeHint')}
                </DialogDescription>
              </DialogHeader>
              <label className="block space-y-1 text-xs">
                {t('monitoring.rangeStart')}
                <Input
                  type="datetime-local"
                  value={fromDate}
                  aria-invalid={skippedFrom || undefined}
                  aria-describedby={
                    skippedFrom ? 'monitoring-skipped-time' : undefined
                  }
                  max={toDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs">
                {t('monitoring.rangeEnd')}
                <Input
                  type="datetime-local"
                  value={toDate}
                  aria-invalid={skippedTo || undefined}
                  aria-describedby={
                    skippedTo ? 'monitoring-skipped-time' : undefined
                  }
                  min={fromDate}
                  max={localDate(new Date())}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </label>

              {(skippedFrom || skippedTo) && (
                <p
                  id="monitoring-skipped-time"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {t('monitoring.skippedLocalTime')}
                </p>
              )}
              <Button
                size="sm"
                className="w-full"
                disabled={!validDates}
                onClick={() => {
                  onCustomDateRangeChange({ from, to });
                  onTimeRangeChange('custom');
                  setDateOpen(false);
                }}
              >
                {t('common.confirm')}
              </Button>
            </DialogContent>
          </Dialog>
        </>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="h-9 gap-2 px-3 font-normal @max-md/monitoring:gap-1 @max-md/monitoring:px-2.5"
            ref={filtersTrigger}
            data-testid="monitoring-filters"
          >
            <ListFilter className="size-4" />
            <span className="@max-md/monitoring:sr-only">
              {t('monitoring.filters.title')}
            </span>
            {individualFilters.length > 0 && (
              <Badge className="h-5 min-w-5 px-1.5 tabular-nums">
                {individualFilters.length}
              </Badge>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={8}
          aria-label={t('monitoring.filters.title')}
          className="grid max-h-(--radix-popover-content-available-height) w-[min(20rem,calc(100vw-1rem))] gap-3 overflow-y-auto [scrollbar-gutter:auto]"
        >
          <ActiveFilters
            items={individualFilters}
            className="flex max-h-32 min-w-0 flex-wrap gap-1.5 overflow-y-auto p-1"
            fallback={botTrigger}
          />
          {/* Bot Filter */}
          <div className="min-w-0 space-y-1.5">
            <Label
              htmlFor="monitoring-filter-bot"
              className="text-xs font-medium text-muted-foreground"
            >
              {t('monitoring.filters.bot')}
            </Label>
            <Popover
              onOpenChange={(open) => {
                setInitialBotIds(open ? selectedBots : []);
                setBotSearch('');
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  ref={botTrigger}
                  id="monitoring-filter-bot"
                  variant="outline"
                  className="h-9 w-full justify-between font-normal"
                  aria-description={botLabel ?? t('monitoring.filters.allBots')}
                >
                  <span className="truncate">
                    {botLabel ?? t('monitoring.filters.allBots')}
                  </span>
                  <ChevronDown className="ml-2 size-4 shrink-0 text-muted-foreground" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                ref={botPicker}
                aria-label={t('monitoring.filters.bot')}
                className="max-h-[min(24rem,var(--radix-popover-content-available-height))] w-[min(18rem,calc(100vw-1rem))] overflow-y-auto p-2"
              >
                <ClearableInput
                  value={botSearch}
                  aria-label={t('common.search')}
                  placeholder={t('common.search')}
                  onChange={(event) => setBotSearch(event.target.value)}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-1 w-full justify-start"
                  onClick={() => onBotsChange([])}
                >
                  {t('monitoring.filters.allBots')}
                </Button>
                {botStatus === 'loading' && (
                  <p
                    role="status"
                    className="px-2 py-2 text-sm text-muted-foreground"
                  >
                    {t('common.loading')}
                  </p>
                )}
                {(botStatus === 'failed' || botStatus === 'retrying') && (
                  <div
                    role={botStatus === 'retrying' ? 'status' : 'alert'}
                    aria-busy={botStatus === 'retrying'}
                    className="flex items-center justify-between gap-2 px-2 py-1 text-sm"
                  >
                    {botStatus === 'failed' && t('common.loadFailed')}
                    <Button
                      className="ml-auto"
                      ref={botRetry}
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-disabled={botStatus === 'retrying'}
                      onClick={() => {
                        if (botStatus !== 'failed') return;
                        setBotStatus('retrying');
                        setBotAttempt((value) => value + 1);
                      }}
                    >
                      {t(
                        botStatus === 'retrying'
                          ? 'common.loading'
                          : 'common.retry',
                      )}
                    </Button>
                  </div>
                )}
                {botStatus === 'ready' && shownBots.length === 0 && (
                  <p
                    role="status"
                    className="px-2 py-2 text-sm text-muted-foreground"
                  >
                    {t(
                      query
                        ? 'sidebar.searchEmpty'
                        : 'monitoring.filters.noBots',
                    )}
                  </p>
                )}
                {shownBots.map((bot) => (
                  <label
                    key={bot.uuid}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted"
                  >
                    <Checkbox
                      checked={selectedBots.includes(bot.uuid)}
                      onCheckedChange={(checked) =>
                        onBotsChange(
                          checked === true
                            ? [...selectedBots, bot.uuid]
                            : selectedBots.filter((id) => id !== bot.uuid),
                        )
                      }
                    />
                    {bot.iconURL && (
                      <img
                        src={bot.iconURL}
                        alt=""
                        className="size-4 shrink-0 rounded"
                      />
                    )}
                    <span className="min-w-0 break-all">{bot.name}</span>
                  </label>
                ))}
              </PopoverContent>
            </Popover>
          </div>

          {/* Processor Filter */}
          <div className="min-w-0 space-y-1.5">
            <Label
              htmlFor="monitoring-filter-processor"
              className="text-xs font-medium text-muted-foreground"
            >
              {t('monitoring.filters.processor')}
            </Label>
            <Popover
              onOpenChange={(open) => {
                setInitialProcessorIds(open ? selectedPipelines : []);
                setProcessorSearch('');
                if (!open) setFocusedId(null);
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  id="monitoring-filter-processor"
                  variant="outline"
                  className="h-9 w-full justify-between font-normal"
                >
                  <span className="truncate">
                    {selectedPipelines.length
                      ? t('agents.apiToolsSelected', {
                          count: selectedPipelines.length,
                        })
                      : t('monitoring.filters.allProcessors')}
                  </span>
                  <ChevronDown className="ml-2 size-4 shrink-0 text-muted-foreground" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                aria-label={t('monitoring.filters.processor')}
                className="max-h-[min(24rem,var(--radix-popover-content-available-height))] w-[min(18rem,calc(100vw-1rem))] overflow-y-auto p-2"
              >
                <ClearableInput
                  value={processorSearch}
                  aria-label={t('common.search')}
                  placeholder={t('common.search')}
                  onChange={(event) => setProcessorSearch(event.target.value)}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-1 w-full justify-start"
                  onClick={() => onPipelinesChange([])}
                >
                  {t('monitoring.filters.allProcessors')}
                </Button>
                {loadingProcessors && (
                  <p
                    role="status"
                    className="px-2 py-2 text-sm text-muted-foreground"
                  >
                    {t('common.loading')}
                  </p>
                )}
                {failedSources.length > 0 && (
                  <LoadErrorState
                    compact
                    title={
                      failedSources.length === 2
                        ? t('common.loadFailedTitle')
                        : t('adminNav.list.sourceUnavailable', {
                            source: t(
                              failedSources[0] === 'workflows'
                                ? 'workflows.title'
                                : 'agents.title',
                            ),
                          })
                    }
                    onRetry={() =>
                      Promise.all(failedSources.map(refreshProcessorSource))
                    }
                  />
                )}
                {processorQuery &&
                  !loadingProcessors &&
                  !failedSources.length &&
                  !shownProcessors.length &&
                  !shownMissingIds.length && (
                    <p
                      role="status"
                      className="px-2 py-2 text-sm text-muted-foreground"
                    >
                      {t('sidebar.searchEmpty')}
                    </p>
                  )}
                {shownMissingIds.map((id) => (
                  <label
                    key={id}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted"
                  >
                    <Checkbox
                      onFocus={() => setFocusedId(id)}
                      onBlur={() => setFocusedId(null)}
                      checked={selectedPipelines.includes(id)}
                      onCheckedChange={(checked) =>
                        toggleProcessors([id], checked === true)
                      }
                    />
                    <span className="min-w-0 break-all">
                      {processors.find((item) => item.id === id)?.name ?? id}
                    </span>
                  </label>
                ))}
                {PROCESSOR_GROUPS.map(([kind, label]) => {
                  const group = shownProcessors.filter(
                    (item) => item.kind === kind,
                  );
                  if (!group.length) return null;
                  const selected = group.filter((item) =>
                    selectedPipelines.includes(item.id),
                  ).length;
                  return (
                    <div key={kind} className="border-t py-2">
                      <label className="mb-1 flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted">
                        <Checkbox
                          checked={
                            selected === group.length
                              ? true
                              : selected
                                ? 'indeterminate'
                                : false
                          }
                          onCheckedChange={(checked) =>
                            toggleProcessors(
                              group.map((item) => item.id),
                              checked === true,
                            )
                          }
                        />
                        <span className="flex-1">{t(label)}</span>
                        <span>{t('agents.apiToolsSelectAll')}</span>
                      </label>
                      {group
                        .filter((item) => item.id !== focusedId)
                        .map((item) => (
                          <label
                            key={item.id}
                            className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted"
                          >
                            <Checkbox
                              checked={selectedPipelines.includes(item.id)}
                              onCheckedChange={(checked) =>
                                toggleProcessors([item.id], checked === true)
                              }
                            />
                            <span aria-hidden="true">{item.emoji}</span>
                            <span className="truncate">{item.name}</span>
                          </label>
                        ))}
                    </div>
                  );
                })}
              </PopoverContent>
            </Popover>
          </div>

          {/* Mode Filter */}
          {onModeChange && (
            <div className="min-w-0 space-y-1.5">
              <Label
                htmlFor="monitoring-filter-mode"
                className="text-xs font-medium text-muted-foreground"
              >
                {t('monitoring.execution.filters.mode')}
              </Label>
              <Select
                value={mode ?? 'all'}
                onValueChange={(value) =>
                  onModeChange(value as ExecutionModeFilter)
                }
              >
                <SelectTrigger
                  id="monitoring-filter-mode"
                  className="h-9 w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t('monitoring.execution.filters.modeAll')}
                  </SelectItem>
                  <SelectItem value="real">
                    {t('monitoring.execution.filters.modeLive')}
                  </SelectItem>
                  <SelectItem value="debug">
                    {t('monitoring.execution.filters.modeDebug')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Status Filter */}
          {onStatusGroupChange && (
            <div className="min-w-0 space-y-1.5">
              <Label
                htmlFor="monitoring-filter-status"
                className="text-xs font-medium text-muted-foreground"
              >
                {t('monitoring.execution.filters.status')}
              </Label>
              <Select
                value={statusGroup ?? 'all'}
                onValueChange={(value) => onStatusGroupChange(value)}
              >
                <SelectTrigger
                  id="monitoring-filter-status"
                  className="h-9 w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t('monitoring.execution.filters.statusAll')}
                  </SelectItem>
                  {STATUS_GROUP_OPTIONS.map((group) => (
                    <SelectItem key={group} value={group}>
                      <span
                        className={`flex items-center gap-2 ${STATUS_COLORS[group]}`}
                      >
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full bg-current"
                        />
                        {t(`monitoring.execution.status.${group}`)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Handling Filter */}
          {onHandlingChange && (
            <div className="min-w-0 space-y-1.5">
              <Label
                htmlFor="monitoring-filter-handling"
                className="text-xs font-medium text-muted-foreground"
              >
                {t('monitoring.execution.filters.handling')}
              </Label>
              <Select
                value={handling ?? 'all'}
                onValueChange={(value) =>
                  onHandlingChange(value as ExecutionHandlingFilter)
                }
              >
                <SelectTrigger
                  id="monitoring-filter-handling"
                  className="h-9 w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t('monitoring.execution.filters.handlingAll')}
                  </SelectItem>
                  {HANDLING_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`size-2 shrink-0 rounded-full ${HANDLING_COLORS[value]}`}
                        />
                        {t(`monitoring.execution.handling.${value}`)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {changed && (
            <Button
              variant="outline"
              size="sm"
              className="sm:hidden"
              onClick={() => {
                botTrigger.current?.focus();
                onReset();
              }}
            >
              <RotateCcw className="size-4" />
              {t('monitoring.filters.reset')}
            </Button>
          )}
        </PopoverContent>
      </Popover>
      <ActiveFilters
        items={active}
        className="contents @max-md/monitoring:hidden"
        fallback={filtersTrigger}
      />
      {changed && (
        <Button
          variant="ghost"
          size="sm"
          className="h-9 px-2 text-muted-foreground max-sm:hidden"
          aria-label={t('monitoring.filters.reset')}
          title={t('monitoring.filters.reset')}
          onClick={() => {
            filtersTrigger.current?.focus();
            onReset();
          }}
        >
          <RotateCcw className="size-4" />
          <span className="@max-3xl/monitoring:hidden">
            {t('monitoring.filters.reset')}
          </span>
        </Button>
      )}
    </div>
  );
}
