import { useState, useEffect, useMemo } from 'react';
import { httpClient } from '@/app/infra/http';
import { FeedbackRecord, FeedbackStats } from '../types/monitoring';
import { parseUTCTimestamp } from '../utils/dateUtils';

interface UseFeedbackDataParams {
  mode?: 'all' | 'real' | 'debug';
  statusGroup?: string;
  botIds?: string[];
  pipelineIds?: string[];
  startTime?: string;
  endTime?: string;
  feedbackType?: 'like' | 'dislike';
}

interface RawFeedbackRecord {
  id: string;
  timestamp: string;
  feedback_id: string;
  feedback_type: number;
  feedback_content?: string;
  inaccurate_reasons?: string;
  bot_id?: string;
  bot_name?: string;
  pipeline_id?: string;
  pipeline_name?: string;
  session_id?: string;
  message_id?: string;
  stream_id?: string;
  user_id?: string;
  platform?: string;
}

interface RawFeedbackStats {
  total_feedback: number;
  total_likes: number;
  total_dislikes: number;
  satisfaction_rate: number;
  by_bot?: Array<{
    bot_id: string;
    bot_name: string;
    total: number;
    likes: number;
    dislikes: number;
  }>;
}

async function loadStats(url: string): Promise<FeedbackStats> {
  const result = await httpClient.get<RawFeedbackStats>(url);
  return {
    totalFeedback: result.total_feedback,
    totalLikes: result.total_likes,
    totalDislikes: result.total_dislikes,
    satisfactionRate: result.satisfaction_rate,
    byBot: result.by_bot?.map((bot) => ({
      botId: bot.bot_id,
      botName: bot.bot_name,
      totalFeedback: bot.total,
      totalLikes: bot.likes,
      totalDislikes: bot.dislikes,
      satisfactionRate:
        bot.total > 0 ? Math.round((bot.likes / bot.total) * 100) : 0,
    })),
  };
}

const PAGE_SIZE = 50;

async function loadList(url: string) {
  const result = await httpClient.get<{
    feedback: RawFeedbackRecord[];
    total: number;
    limit: number;
    offset: number;
    next_offset: number | null;
  }>(url);
  const records: FeedbackRecord[] = result.feedback.map((item) => ({
    id: item.id,
    timestamp: parseUTCTimestamp(item.timestamp),
    feedbackId: item.feedback_id,
    feedbackType: item.feedback_type === 1 ? 'like' : 'dislike',
    feedbackContent: item.feedback_content,
    inaccurateReasons: item.inaccurate_reasons
      ? JSON.parse(item.inaccurate_reasons)
      : undefined,
    botId: item.bot_id,
    botName: item.bot_name,
    pipelineId: item.pipeline_id,
    pipelineName: item.pipeline_name,
    sessionId: item.session_id,
    messageId: item.message_id,
    streamId: item.stream_id,
    userId: item.user_id,
    platform: item.platform,
  }));
  // The server's final allowed offset can overlap the preceding window.
  return {
    records:
      result.next_offset != null
        ? records.slice(0, result.next_offset - result.offset)
        : records,
    total: result.total,
    limit: result.limit,
    offset: result.offset,
    next: result.next_offset,
  };
}

// A rolling time window refreshes the same view. Keep its successful data
// during refresh, but never show it under a different set of filters.
function useFeedbackRequest<T>(
  scope: string,
  url: string,
  refreshKey: number,
  load: (url: string) => Promise<T>,
) {
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(
    () => ({ scope, url, refreshKey, attempt }),
    [scope, url, refreshKey, attempt],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    data: T | null;
  } | null>(null);
  useEffect(() => {
    let active = true;
    load(request.url).then(
      (data) => {
        if (active) setResult({ request, data });
      },
      () => {
        if (active) setResult({ request, data: null });
      },
    );
    return () => {
      active = false;
    };
  }, [request, load]);
  const loading = result?.request !== request;
  return {
    data: result?.request.scope === scope ? result.data : null,
    loading,
    failed: result?.request.scope === scope && result.data === null,
    retry: () => setAttempt((value) => value + 1),
  };
}

export function useFeedbackData(
  params: UseFeedbackDataParams,
  period: string,
  refreshKey: number,
) {
  const query = new URLSearchParams();
  if (params.mode) query.set('mode', params.mode);
  if (params.statusGroup && params.statusGroup !== 'all')
    query.set('status', params.statusGroup);
  params.botIds?.forEach((id) => query.append('botId', id));
  params.pipelineIds?.forEach((id) => query.append('pipelineId', id));
  const scope = JSON.stringify([period, query.toString()]);
  if (params.startTime) query.set('startTime', params.startTime);
  if (params.endTime) query.set('endTime', params.endTime);
  const stats = useFeedbackRequest(
    scope,
    `/api/v1/monitoring/feedback/stats?${query}`,
    refreshKey,
    loadStats,
  );
  if (params.feedbackType)
    query.set('feedbackType', params.feedbackType === 'like' ? '1' : '2');
  const listScope = JSON.stringify([scope, params.feedbackType]);
  const [page, setPage] = useState({
    scope: listScope,
    offset: 0,
    size: PAGE_SIZE,
  });
  const offset = page.scope === listScope ? page.offset : 0;
  if (page.scope !== listScope)
    setPage({ scope: listScope, offset: 0, size: PAGE_SIZE });
  const exportQuery = query.toString();
  query.set('limit', String(PAGE_SIZE));
  if (offset) query.set('offset', String(offset));
  const list = useFeedbackRequest(
    JSON.stringify([listScope, offset]),
    `/api/v1/monitoring/feedback?${query}`,
    refreshKey,
    loadList,
  );
  const size = list.data?.limit ?? page.size;
  const goTo = (offset: number) => setPage({ scope: listScope, offset, size });
  if (!list.loading && list.data) {
    const { offset: actual, total } = list.data;
    if (offset > 0 && offset >= total)
      goTo(Math.max(0, Math.ceil(total / size) - 1) * size);
    else if (actual != null && actual !== offset) goTo(actual);
  }
  return {
    stats,
    list,
    offset,
    exportQuery,
    pageSize: size,
    goTo,
  };
}
