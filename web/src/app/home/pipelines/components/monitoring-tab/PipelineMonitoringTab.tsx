import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ChevronRight,
  ChevronDown,
  ExternalLink,
  RefreshCw,
  MessageCircle,
  CheckCircle2,
  Monitor,
} from 'lucide-react';
import { useMonitoringData } from '@/app/home/monitoring/hooks/useMonitoringData';
import { ConversationTurnList } from '@/app/home/monitoring/components/ConversationTurnList';
import { buildConversationTurns } from '@/app/home/monitoring/utils/conversationTurns';
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { useReloadWhenShown } from '@/app/home/components/processor-detail/monitoring-visibility';

interface PipelineMonitoringTabProps {
  pipelineId: string;
  onNavigateToMonitoring?: () => void;
}

export default function PipelineMonitoringTab({
  pipelineId,
  onNavigateToMonitoring,
}: PipelineMonitoringTabProps) {
  const { t } = useTranslation();

  // Filter state - only show data for this pipeline, last 24 hours
  const filterState = useMemo(
    () => ({
      selectedBots: [],
      selectedPipelines: [pipelineId],
      timeRange: 'last24Hours' as const,
      customDateRange: null,
    }),
    [pipelineId],
  );

  const { data, loading, refetch } = useMonitoringData(filterState);
  useReloadWhenShown(refetch);

  const conversationTurns = useMemo(
    () =>
      data
        ? buildConversationTurns(
            data.messages,
            data.llmCalls,
            data.errors,
            data.toolCalls,
          )
        : [],
    [data],
  );
  const [expandedTurnId, setExpandedTurnId] = useState<string | null>(null);
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>('messages');

  const toggleTurnExpand = (turnId: string) => {
    setExpandedTurnId(turnId);
  };

  const toggleErrorExpand = (errorId: string) => {
    if (expandedErrorId === errorId) {
      setExpandedErrorId(null);
    } else {
      setExpandedErrorId(errorId);
    }
  };

  const jumpToMessage = (messageId: string) => {
    setActiveTab('messages');

    const turn = conversationTurns.find((item) =>
      item.messages.some((message) => message.id === messageId),
    );

    if (turn) {
      setExpandedTurnId(turn.id);
    }
  };

  return (
    <div className="w-full h-full flex flex-col">
      {/* Header with refresh button */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <p className="text-sm text-muted-foreground">
          {t('pipelines.monitoring.description')}
        </p>
        <div className="flex items-center gap-2">
          {onNavigateToMonitoring && (
            <Button
              variant="outline"
              size="sm"
              onClick={onNavigateToMonitoring}
            >
              <ExternalLink className="w-4 h-4 mr-2" />
              {t('pipelines.monitoring.detailedLogs')}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={refetch}>
            <RefreshCw className="w-4 h-4 mr-2" />
            {t('monitoring.refreshData')}
          </Button>
        </div>
      </div>

      {/* Overview Stats */}
      {data && (
        <div className="mb-4 grid grid-cols-3 divide-x rounded-xl border bg-card">
          <div className="p-3">
            <div className="text-sm text-muted-foreground">
              {t('monitoring.totalMessages')}
            </div>
            <div className="text-2xl font-bold text-foreground mt-1">
              {data.overview.totalMessages}
            </div>
          </div>
          <div className="p-3">
            <div className="text-sm text-muted-foreground">
              {t('monitoring.successRate')}
            </div>
            <div className="text-2xl font-bold text-foreground mt-1">
              {data.overview.successRate.toFixed(1)}%
            </div>
          </div>
          <div className="p-3">
            <div className="text-sm text-muted-foreground">
              {t('monitoring.tabs.errors')}
            </div>
            <div className="text-2xl font-bold text-destructive mt-1">
              {data.errors.length}
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="flex-1 flex flex-col min-h-0"
      >
        <TabsList className="mb-4">
          <TabsTrigger value="messages" className="cursor-pointer px-4">
            {t('monitoring.tabs.messages')}
          </TabsTrigger>
          <TabsTrigger value="errors" className="cursor-pointer px-4">
            {t('monitoring.tabs.errors')}
          </TabsTrigger>
          <TabsTrigger value="llmCalls" className="cursor-pointer px-4">
            {t('monitoring.tabs.modelCalls')}
          </TabsTrigger>
        </TabsList>

        <div className="flex-1 overflow-y-auto min-h-0">
          {/* Messages Tab */}
          <TabsContent value="messages" className="m-0 h-full">
            {loading && <EntityLoadState />}

            {!loading && data && conversationTurns.length > 0 && (
              <ConversationTurnList
                turns={conversationTurns}
                expandedTurnId={expandedTurnId}
                onToggleTurn={toggleTurnExpand}
              />
            )}

            {!loading && (!data || conversationTurns.length === 0) && (
              <EmptyState
                compact
                icon={MessageCircle}
                description={t('monitoring.messageList.noMessages')}
              />
            )}
          </TabsContent>

          {/* Errors Tab */}
          <TabsContent value="errors" className="m-0 h-full">
            {loading && <EntityLoadState />}

            {!loading && data && data.errors && data.errors.length > 0 && (
              <div className="space-y-3">
                {data.errors.map((error) => (
                  <div
                    key={error.id}
                    className="border border-destructive/30 rounded-lg overflow-hidden hover:shadow-md transition-all duration-200"
                  >
                    <div
                      className="p-4 cursor-pointer"
                      onClick={() => toggleErrorExpand(error.id)}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-start flex-1">
                          <div className="mr-2 mt-0.5">
                            {expandedErrorId === error.id ? (
                              <ChevronDown className="w-4 h-4 text-destructive" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-destructive" />
                            )}
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              {error.messageId && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-5 px-1.5 text-xs"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    jumpToMessage(error.messageId!);
                                  }}
                                >
                                  <ExternalLink className="w-3 h-3 mr-1" />
                                  {t('monitoring.messageList.viewConversation')}
                                </Button>
                              )}
                            </div>
                            <div className="font-medium text-sm text-destructive mb-1">
                              {error.errorType}
                            </div>
                            <p className="text-sm text-destructive line-clamp-2">
                              {error.errorMessage}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground whitespace-nowrap ml-4">
                          {error.timestamp.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {expandedErrorId === error.id && (
                      <div className="border-t border-destructive/30 p-4 bg-card">
                        <div className="space-y-3">
                          <div className="bg-muted rounded-lg p-3">
                            <h4 className="text-sm font-semibold text-foreground mb-2">
                              {t('monitoring.errors.errorMessage')}
                            </h4>
                            <div className="text-sm text-foreground whitespace-pre-wrap break-words">
                              {error.errorMessage}
                            </div>
                          </div>

                          {error.stackTrace && (
                            <div className="bg-muted rounded-lg p-3">
                              <h4 className="text-sm font-semibold text-foreground mb-2">
                                {t('monitoring.errors.stackTrace')}
                              </h4>
                              <pre className="text-xs text-muted-foreground overflow-auto max-h-60 bg-card p-2 rounded whitespace-pre-wrap break-words">
                                {error.stackTrace}
                              </pre>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {!loading &&
              (!data || !data.errors || data.errors.length === 0) && (
                <EmptyState
                  compact
                  icon={CheckCircle2}
                  description={t('monitoring.errors.noErrors')}
                />
              )}
          </TabsContent>

          {/* LLM Calls Tab */}
          <TabsContent value="llmCalls" className="m-0 h-full">
            {loading && <EntityLoadState />}

            {!loading && data && data.llmCalls && data.llmCalls.length > 0 && (
              <div className="space-y-3">
                {data.llmCalls.map((call) => (
                  <div
                    key={call.id}
                    className="border rounded-lg p-4 hover:shadow-md transition-all duration-200"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge status={call.status}>
                            {t(`monitoring.pipelineTrace.${call.status}`, {
                              defaultValue: call.status,
                            })}
                          </Badge>
                        </div>
                        <div className="font-medium text-sm text-foreground mb-2">
                          {call.modelName}
                        </div>
                        <div className="text-xs text-muted-foreground space-y-1">
                          <div className="flex flex-wrap gap-4">
                            <span>
                              {t('monitoring.llmCalls.inputTokens')}:{' '}
                              {call.tokens.input}
                            </span>
                            <span>
                              {t('monitoring.llmCalls.outputTokens')}:{' '}
                              {call.tokens.output}
                            </span>
                            <span>
                              {t('monitoring.llmCalls.totalTokens')}:{' '}
                              {call.tokens.total}
                            </span>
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
                        </div>
                        {call.errorMessage && (
                          <div className="mt-2 text-xs text-destructive">
                            Error: {call.errorMessage}
                          </div>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap ml-4">
                        {call.timestamp.toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!loading &&
              (!data || !data.llmCalls || data.llmCalls.length === 0) && (
                <EmptyState
                  compact
                  icon={Monitor}
                  description={t('monitoring.llmCalls.noData')}
                />
              )}
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
