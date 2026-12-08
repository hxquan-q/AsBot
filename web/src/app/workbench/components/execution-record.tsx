// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/chat/components/ExecutionRecord.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: shows the newest reply's steps in the task page's
// "Progress" panel, always expanded; the SVG trace icons are replaced by lucide
// status icons, each line carries the tool's name (an MCP tool's own name,
// without the server prefix) and duration, failed lines show their error, the
// code-block details and MCP app views are dropped, and colours come from the
// theme tokens.
import { useTranslation } from 'react-i18next';
import {
  BanIcon,
  CheckIcon,
  CircleDashedIcon,
  Loader2Icon,
  UnplugIcon,
  XIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorText } from '../errors';
import { mcpToolName } from '../tool-taxonomy';
import {
  elapsedLabel,
  stepDuration,
  stepError,
  summarizeTurn,
  type TurnPhase,
} from '../turn-summary';
import type { TurnView } from '../turns';
import { useNow } from './reply-parts';

const LINE_ICON = {
  running: {
    Icon: Loader2Icon,
    tone: 'text-muted-foreground animate-spin motion-reduce:animate-none',
  },
  completed: { Icon: CheckIcon, tone: 'text-muted-foreground' },
  failed: { Icon: XIcon, tone: 'text-destructive' },
} as const;

const SUMMARY_ICON: Record<TurnPhase, typeof CheckIcon> = {
  thinking: Loader2Icon,
  working: Loader2Icon,
  completed: CheckIcon,
  failed: XIcon,
  stopped: BanIcon,
  interrupted: UnplugIcon,
};

/** The steps of one reply with their times, for the side panel. */
export function ExecutionRecord({
  view,
  live,
}: {
  view: TurnView | undefined;
  live: boolean;
}) {
  const { t } = useTranslation();
  const running = !!view && live && view.state.status === 'running';
  const now = useNow(running);

  if (!view)
    return (
      <div className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-10 text-center text-xs">
        <CircleDashedIcon className="size-5 opacity-60" aria-hidden="true" />
        {t('workbench.panel.empty')}
      </div>
    );

  const summary = summarizeTurn(view, live, now);
  const SummaryIcon = SUMMARY_ICON[summary.phase];
  const metrics = [t('workbench.turn.steps', { count: view.tools.length })];
  if (summary.elapsed !== undefined)
    metrics.push(elapsedLabel(summary.elapsed));

  return (
    <div data-testid="workbench-progress" className="min-w-0 px-4 py-3">
      <div
        className={cn(
          'inline-flex items-center gap-[7px] text-note font-semibold',
          summary.phase === 'failed' ? 'text-destructive' : 'text-foreground',
        )}
      >
        <SummaryIcon
          className={cn(
            'size-4 shrink-0',
            running && 'animate-spin motion-reduce:animate-none',
          )}
          aria-hidden="true"
        />
        <span>{t(`workbench.turn.${summary.phase}`)}</span>
        <span className="text-muted-foreground text-xs font-normal">
          {metrics.join(' · ')}
        </span>
      </div>
      {view.tools.length ? (
        <ol className="border-border mt-3 ml-2 grid gap-3 border-l-[1.5px] pl-3.5">
          {view.tools.map((tool) => {
            const { Icon, tone } = LINE_ICON[tool.status];
            const duration = stepDuration(tool, now);
            const error = stepError(tool);
            return (
              <li
                key={tool.id}
                data-status={tool.status}
                className="grid grid-cols-[18px_minmax(0,1fr)] items-start gap-2"
              >
                <Icon
                  className={cn('mt-0.5 size-4', tone)}
                  aria-hidden="true"
                />
                <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
                  <span
                    className={cn(
                      'text-note flex min-w-0 items-baseline gap-2',
                      tool.status === 'failed'
                        ? 'text-destructive'
                        : 'text-foreground/90',
                    )}
                  >
                    <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
                      {mcpToolName(tool.name)}
                    </span>
                    {duration !== undefined && (
                      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                        {elapsedLabel(duration)}
                      </span>
                    )}
                  </span>
                  {error ? (
                    <span className="text-destructive line-clamp-3 text-xs leading-[1.5] [overflow-wrap:anywhere]">
                      {error}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {view.state.status === 'error' && summary.phase === 'failed' ? (
        <p className="text-destructive mt-3 text-xs">
          {errorText(t, view.state.code)}
        </p>
      ) : null}
    </div>
  );
}
