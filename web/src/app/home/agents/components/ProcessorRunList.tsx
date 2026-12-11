import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import type { ProcessorRun } from '@/app/infra/entities/api';
import { eventPatternLabel } from '@/app/home/components/event-patterns/event-pattern-groups';
import { ListDetailItem, ListDetailRows } from '@/components/page/list-detail';
import { Badge } from '@/components/ui/badge';
import {
  processorRunDuration,
  formatRunDuration,
} from './processor-run-timing';

export default function ProcessorRunList({
  runs,
  selectedId,
  onSelect,
  footer,
  runLabel,
}: {
  runs: ProcessorRun[];
  selectedId?: string;
  onSelect: (run: ProcessorRun) => void;
  footer?: ReactNode;
  runLabel?: (run: ProcessorRun) => string;
}) {
  const { t, i18n } = useTranslation();
  return (
    <ListDetailRows role="group" aria-label={t('agents.eventProcessor.runs')}>
      {runs.map((run) => {
        const duration = processorRunDuration(run);
        const selected = selectedId === run.run_id;
        const event = run.metadata.event_type ?? '';
        const label = runLabel?.(run) ?? eventPatternLabel(event, t);
        return (
          <ListDetailItem
            key={run.run_id}
            selected={selected}
            onClick={() => onSelect(run)}
            title={event}
            className="min-h-12 flex-row items-center justify-start gap-3"
          >
            <span className="min-w-0 flex-1 space-y-1">
              <span className="block truncate font-medium">{label}</span>
              {event && event !== label && (
                <span className="sr-only">{event}</span>
              )}
              <time
                className="block text-xs text-muted-foreground"
                dateTime={new Date(run.created_at * 1000).toISOString()}
              >
                {new Date(run.created_at * 1000).toLocaleString(
                  i18n.resolvedLanguage,
                )}
              </time>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              <Badge
                status={run.status}
                variant={
                  run.status === 'failed' || run.status === 'timeout'
                    ? 'destructive'
                    : 'outline'
                }
                className="px-1.5 py-0 text-xs"
              >
                {t(`agents.eventProcessor.status_${run.status}`, {
                  defaultValue: run.status,
                })}
              </Badge>
              {duration !== null && (
                <span className="font-mono text-xs text-muted-foreground">
                  {formatRunDuration(duration)}
                </span>
              )}
            </span>
            <ChevronRight
              className={`size-4 shrink-0 ${selected ? 'text-foreground' : 'text-muted-foreground'}`}
            />
          </ListDetailItem>
        );
      })}
      {footer}
    </ListDetailRows>
  );
}
