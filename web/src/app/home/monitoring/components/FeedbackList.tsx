import React from 'react';
import { useTranslation } from 'react-i18next';
import { ThumbsUp, ThumbsDown, Heart } from 'lucide-react';
import { FeedbackRecord } from '../types/monitoring';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { MonitoringRecordHeader } from './MonitoringRecordHeader';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { TabState } from './TabState';

interface FeedbackListProps {
  feedback: FeedbackRecord[];
  loading?: boolean;
  filtered: boolean;
  onViewMessage?: (messageId: string, trigger: HTMLElement) => void;
}

export function FeedbackList({
  feedback,
  filtered,
  loading,
  onViewMessage,
}: FeedbackListProps) {
  const { t } = useTranslation();
  const [expandedId, setExpandedId] = React.useState<string | null>(null);

  if (loading) {
    return <TabState loading rows={6} />;
  }

  if (!feedback || feedback.length === 0) {
    return (
      <TabState
        icon={<Heart className="w-16 h-16 text-muted-foreground/50" />}
        title={t(
          filtered
            ? 'monitoring.feedback.noMatch'
            : 'monitoring.feedback.noFeedback',
        )}
        hint={
          filtered ? undefined : t('monitoring.feedback.noFeedbackDescription')
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {feedback.map((item) => (
        <Collapsible
          key={item.id}
          open={expandedId === item.id}
          onOpenChange={(open) => setExpandedId(open ? item.id : null)}
          asChild
        >
          <Card
            className={`gap-0 overflow-hidden py-0 ${item.feedbackType === 'like' ? 'border-green-200 dark:border-green-900' : 'border-red-200 dark:border-red-900'}`}
          >
            <MonitoringRecordHeader
              title={
                <>
                  <span
                    className={`inline-flex items-center gap-2 ${item.feedbackType === 'like' ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}
                  >
                    {item.feedbackType === 'like' ? (
                      <ThumbsUp className="size-4" />
                    ) : (
                      <ThumbsDown className="size-4" />
                    )}
                    {t(
                      item.feedbackType === 'like'
                        ? 'monitoring.feedback.like'
                        : 'monitoring.feedback.dislike',
                    )}
                  </span>
                  {item.botName && <span>{item.botName}</span>}
                  {item.platform && (
                    <Badge
                      variant="outline"
                      className="max-w-full whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {item.platform}
                    </Badge>
                  )}
                </>
              }
              timestamp={item.timestamp}
              onViewMessage={
                item.streamId && onViewMessage
                  ? (trigger) => onViewMessage(item.streamId!, trigger)
                  : undefined
              }
            >
              {item.feedbackContent && (
                <span className="line-clamp-2 text-sm [overflow-wrap:anywhere]">
                  {item.feedbackContent}
                </span>
              )}
              {!!item.inaccurateReasons?.length && (
                <span className="flex flex-wrap gap-1">
                  {item.inaccurateReasons.map((reason, idx) => (
                    <Badge
                      key={idx}
                      variant="outline"
                      className="max-w-full whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {reason}
                    </Badge>
                  ))}
                </span>
              )}
            </MonitoringRecordHeader>
            <CollapsibleContent className="border-t p-3 sm:p-5">
              <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
                {/* Context Info */}
                <div className="bg-muted rounded-lg p-3">
                  <h4 className="text-sm font-semibold text-foreground mb-3">
                    {t('monitoring.feedback.contextInfo')}
                  </h4>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                    {item.botName && (
                      <div className="bg-background rounded p-2">
                        <div className="text-muted-foreground">
                          {t('monitoring.messageList.bot')}
                        </div>
                        <div className="font-medium text-foreground">
                          {item.botName}
                        </div>
                      </div>
                    )}
                    {item.pipelineName && (
                      <div className="bg-background rounded p-2">
                        <div className="text-muted-foreground">
                          {t('monitoring.messageList.pipeline')}
                        </div>
                        <div className="font-medium text-foreground">
                          {item.pipelineName}
                        </div>
                      </div>
                    )}
                    {item.sessionId && (
                      <div className="bg-background rounded p-2">
                        <div className="text-muted-foreground">
                          {t('monitoring.sessions.sessionId')}
                        </div>
                        <div className="font-medium text-foreground">
                          {item.sessionId}
                        </div>
                      </div>
                    )}
                    {item.userId && (
                      <div className="bg-background rounded p-2">
                        <div className="text-muted-foreground">
                          {t('monitoring.feedback.userId')}
                        </div>
                        <div className="font-medium text-foreground">
                          {item.userId}
                        </div>
                      </div>
                    )}
                    {item.messageId && (
                      <div className="bg-background rounded p-2">
                        <div className="text-muted-foreground">
                          {t('monitoring.feedback.messageId')}
                        </div>
                        <div className="font-medium text-foreground">
                          {item.messageId}
                        </div>
                      </div>
                    )}
                    {item.streamId && (
                      <div className="bg-background rounded p-2">
                        <div className="text-muted-foreground">
                          {t('monitoring.feedback.streamId')}
                        </div>
                        <div className="font-medium text-foreground">
                          {item.streamId}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Feedback Content */}
                {item.feedbackContent && (
                  <div className="bg-muted rounded-lg p-3">
                    <h4 className="text-sm font-semibold text-foreground mb-3">
                      {t('monitoring.feedback.feedbackContent')}
                    </h4>
                    <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                      {item.feedbackContent}
                    </p>
                  </div>
                )}
              </div>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      ))}
    </div>
  );
}
