import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useExecutions } from '../hooks/useExecutions';
import {
  formatMonitoringDateRange,
  type resolveMonitoringWindow,
} from '../utils/dateUtils';
import type { FilterState } from '../types/monitoring';
import type { ExecutionSelection } from './executions/ExecutionDetailSheet';

export default function RecentFailures({
  filters,
  refreshKey,
  onSelect,
  timeWindow,
  onShowMore,
}: {
  filters: FilterState;
  refreshKey: number;
  timeWindow: ReturnType<typeof resolveMonitoringWindow>;
  onShowMore: () => void;
  onSelect: (selection: ExecutionSelection, trigger: HTMLElement) => void;
}) {
  const { t, i18n } = useTranslation();
  const { result, error, refetch, matchesWindow, loading } = useExecutions(
    {
      ...filters,
      selectedAgents: [],
      source: 'all',
      mode: filters.mode ?? 'all',
      statusGroup: 'failed',
      limit: 3,
      includeSummary: false,
      offset: 0,
      refreshKey,
    },
    timeWindow,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const destination = useRef<HTMLButtonElement | null>(null);
  const empty = useRef<HTMLParagraphElement>(null);
  const restoreAfterRetry = useRef(false);
  useLayoutEffect(() => {
    if (loading || !restoreAfterRetry.current) return;
    restoreAfterRetry.current = false;
    if (document.activeElement === heading.current)
      (destination.current ?? empty.current)?.focus();
  }, [loading, result, error]);
  const range = filters.timeRange;
  const rangeLabel =
    range === 'custom'
      ? filters.customDateRange
        ? formatMonitoringDateRange(
            filters.customDateRange,
            i18n.resolvedLanguage,
          )
        : t('monitoring.customRange')
      : range.endsWith('Days')
        ? t('monitoring.rangeDays', { days: Number(range.slice(4, -4)) })
        : t('monitoring.filters.' + range);
  return (
    <section
      aria-labelledby="dashboard-failures"
      aria-busy={loading || (!error && !matchesWindow)}
      className="min-w-0 rounded-lg border p-3 pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2
          ref={heading}
          tabIndex={-1}
          id="dashboard-failures"
          className="text-sm font-semibold"
        >
          {t('adminNav.dashboard.failures')}
        </h2>
        <span className="text-xs text-muted-foreground">{rangeLabel}</span>
      </div>
      {error ? (
        <div
          className="flex items-center justify-between gap-2 text-sm"
          role="alert"
        >
          {t('monitoring.loadError')}
          <Button
            ref={destination}
            size="sm"
            variant="ghost"
            onClick={(event) => {
              if (document.activeElement === event.currentTarget) {
                restoreAfterRetry.current = true;
                heading.current?.focus();
              }
              refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : !result ? (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {t('common.loading')}
        </p>
      ) : result.items.length === 0 ? (
        <p
          ref={empty}
          tabIndex={-1}
          className="mt-2 text-sm text-muted-foreground"
        >
          {t('adminNav.dashboard.noFailures')}
        </p>
      ) : (
        <>
          <ul className="mt-1 divide-y">
            {result.items.map((row, index) => {
              const label = row.target_name || row.title || row.id;
              const botName = row.bot_name === label ? null : row.bot_name;
              return (
                <li key={row.source + ':' + row.id}>
                  <button
                    ref={index === 0 ? destination : undefined}
                    type="button"
                    onClick={(event) => onSelect(row, event.currentTarget)}
                    className="flex w-full min-w-0 items-center gap-2 rounded py-2 text-start text-sm hover:bg-accent focus-visible:outline-ring"
                  >
                    <span className="grid min-w-0 flex-1 grid-cols-1 gap-1">
                      <span className="flex items-start gap-2">
                        <span className="line-clamp-2 min-w-0 break-words font-medium">
                          {label}
                        </span>
                        {row.debug && (
                          <Badge status="debug">
                            {t('monitoring.execution.debug')}
                          </Badge>
                        )}
                      </span>
                      {(botName || row.created_at_ms != null) && (
                        <span className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                          {botName && (
                            <span
                              className="max-w-full truncate"
                              title={botName}
                            >
                              {botName}
                            </span>
                          )}
                          {row.created_at_ms != null && (
                            <time
                              dateTime={new Date(
                                row.created_at_ms,
                              ).toISOString()}
                            >
                              {new Date(row.created_at_ms).toLocaleString(
                                i18n.resolvedLanguage,
                              )}
                            </time>
                          )}
                        </span>
                      )}
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
          {result.has_more && (
            <Button
              type="button"
              size="sm"
              variant="link"
              className="mt-1 h-auto max-w-full whitespace-normal px-0 py-1 text-start"
              disabled={!matchesWindow || loading}
              onClick={onShowMore}
            >
              {matchesWindow && !loading
                ? t('adminNav.dashboard.moreFailures', { total: result.total })
                : t('common.loading')}
              <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
            </Button>
          )}
        </>
      )}
    </section>
  );
}
