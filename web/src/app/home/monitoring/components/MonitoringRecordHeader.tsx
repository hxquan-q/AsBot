import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsibleTrigger } from '@/components/ui/collapsible';

export function MonitoringRecordHeader({
  title,
  timestamp,
  children,
  onViewMessage,
}: {
  title: ReactNode;
  timestamp: Date;
  children: ReactNode;
  onViewMessage?: (trigger: HTMLButtonElement) => void;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const timeId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-2 px-2 py-1">
      <CollapsibleTrigger
        type="button"
        aria-labelledby={`${titleId} ${timeId}`}
        className="group flex min-h-11 min-w-0 flex-[1_1_18rem] items-start gap-2 rounded-md p-2 text-start hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ChevronRight
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-90"
        />
        <span className="grid min-w-0 flex-1 gap-1">
          <span
            id={titleId}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium [overflow-wrap:anywhere]"
          >
            {title}
          </span>
          {children}
          <span id={timeId} className="text-xs text-muted-foreground">
            {timestamp.toLocaleString(i18n.resolvedLanguage)}
          </span>
        </span>
      </CollapsibleTrigger>
      {onViewMessage && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ms-auto"
          onClick={(event) => onViewMessage(event.currentTarget)}
        >
          <ExternalLink aria-hidden="true" />
          {t('monitoring.messageList.viewConversation')}
        </Button>
      )}
    </div>
  );
}
