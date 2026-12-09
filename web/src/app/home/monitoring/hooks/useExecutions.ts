import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { TimeRangeOption, DateRange } from '../types/monitoring';
import { backendClient, useCurrentWorkspace } from '@/app/infra/http';
import { getCurrentWorkspaceSnapshot } from '@/app/infra/http/currentWorkspaceStore';
import type { resolveMonitoringWindow } from '../utils/dateUtils';
import type {
  ExecutionHandlingFilter,
  ExecutionListResult,
  ExecutionModeFilter,
  ExecutionSourceFilter,
} from '@/app/infra/entities/api/monitoring-executions';

/**
 * Custom hook for fetching the unified execution list
 */
export function useExecutions(
  params: {
    selectedBots: string[];
    selectedPipelines: string[];
    selectedAgents: string[];
    source: ExecutionSourceFilter;
    mode: ExecutionModeFilter;
    handling?: ExecutionHandlingFilter;
    statusGroup: string;
    timeRange: TimeRangeOption;
    customDateRange: DateRange | null;
    limit: number;
    offset: number;
    refreshKey?: number;
    includeSummary?: boolean;
  },
  { startTime, endTime }: ReturnType<typeof resolveMonitoringWindow>,
) {
  const [result, setResult] = useState<ExecutionListResult | null>(null);
  const windowKey = startTime + '/' + endTime;
  const [loadedWindow, setLoadedWindow] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [nonce, setNonce] = useState(0);
  const workspaceUuid = useCurrentWorkspace()?.workspace.uuid;
  const requestIdRef = useRef(0);
  const scope = JSON.stringify([
    workspaceUuid,
    { ...params, refreshKey: undefined },
  ]);
  const [requestScope, setRequestScope] = useState<string | null>(null);

  // Memoize filter parameters to prevent unnecessary re-renders
  const selectedBotsStr = useMemo(
    () => JSON.stringify(params.selectedBots),
    [params.selectedBots],
  );
  const selectedPipelinesStr = useMemo(
    () => JSON.stringify(params.selectedPipelines),
    [params.selectedPipelines],
  );
  const selectedAgentsStr = useMemo(
    () => JSON.stringify(params.selectedAgents),
    [params.selectedAgents],
  );
  const customDateRangeStr = useMemo(
    () => JSON.stringify(params.customDateRange),
    [params.customDateRange],
  );

  // Fetch data based on filters
  const fetchData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const isCurrent = () =>
      requestId === requestIdRef.current &&
      getCurrentWorkspaceSnapshot()?.workspace.uuid === workspaceUuid;
    setLoading(true);
    setError(null);

    try {
      const response = await backendClient.getExecutions({
        botId: params.selectedBots.length > 0 ? params.selectedBots : undefined,
        pipelineId:
          params.selectedPipelines.length > 0
            ? params.selectedPipelines
            : undefined,
        agentId:
          params.selectedAgents.length > 0 ? params.selectedAgents : undefined,
        status: params.statusGroup === 'all' ? undefined : [params.statusGroup],
        source: params.source,
        mode: params.mode,
        handling: params.handling,
        startTime,
        endTime,
        limit: params.limit,
        offset: params.offset,
        includeSummary: params.includeSummary,
      });
      if (!isCurrent()) return;

      setResult(response);
      setLoadedWindow(windowKey);
      setRequestScope(scope);
    } catch (err) {
      if (!isCurrent()) return;
      setRequestScope(scope);
      setResult((current) => (requestScope === scope ? current : null));
      setError(err as Error);
      console.error('Failed to fetch executions:', err);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [
    params.selectedBots,
    params.selectedPipelines,
    params.selectedAgents,
    params.source,
    params.mode,
    params.handling,
    params.statusGroup,
    params.limit,
    params.offset,
    params.includeSummary,
    startTime,
    endTime,
    scope,
    requestScope,
    windowKey,
    workspaceUuid,
  ]);

  // Fetch data when filter state changes
  useEffect(() => {
    fetchData();
    return () => {
      requestIdRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedBotsStr,
    selectedPipelinesStr,
    selectedAgentsStr,
    params.source,
    params.mode,
    params.handling,
    params.statusGroup,
    params.timeRange,
    customDateRangeStr,
    params.limit,
    params.offset,
    params.includeSummary,
    startTime,
    endTime,
    params.refreshKey,
    nonce,
    workspaceUuid,
  ]);

  // Manual refetch function
  const refetch = () => {
    setNonce((value) => value + 1);
  };

  return {
    result: requestScope === scope ? result : null,
    matchesWindow: requestScope === scope && loadedWindow === windowKey,
    loading: requestScope !== scope || loading,
    error: requestScope === scope ? error : null,
    refetch,
  };
}
