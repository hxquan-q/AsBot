// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/task-chat/TaskChatToolCard.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: the row leads with a plain-language title from the tool
// taxonomy and keeps the tool name as its mono target; the parameters and raw
// result sit behind a "details" toggle; a failed step is red and shows its
// error under the row (never as a result); a result naming a business-system
// draft through `form_url` adds a draft card under the row; diffs, provider
// icons, approval states, progress and the shimmer hook are dropped.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BrainIcon,
  CheckIcon,
  ChevronRightIcon,
  Loader2Icon,
  XIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { draftFromResult } from '../drafts';
import { mcpToolName, toolAction } from '../tool-taxonomy';
import {
  elapsedLabel,
  formatValue,
  stepDuration,
  stepError,
} from '../turn-summary';
import type { ToolStep } from '../turns';
import { DraftCard } from './draft-card';

const STATUS_ICON = {
  running: { Icon: Loader2Icon, tone: 'text-muted-foreground animate-spin' },
  completed: { Icon: CheckIcon, tone: 'text-muted-foreground' },
  failed: { Icon: XIcon, tone: 'text-destructive' },
} as const;

const ROW_CLASS =
  'flex min-h-6 w-full min-w-0 items-center gap-2 rounded-sm py-1 leading-none';
const TOGGLE_CLASS =
  'text-muted-foreground hover:text-foreground flex shrink-0 items-center gap-0.5 rounded-sm px-1 py-0.5 text-[11px] transition-colors';

function DetailBlock({
  label,
  text,
  danger,
}: {
  label: string;
  text: string;
  danger?: boolean;
}) {
  return (
    <div className="grid gap-1">
      <span className="text-muted-foreground text-[11px] font-medium">
        {label}
      </span>
      <pre
        className={cn(
          'bg-muted/50 max-h-[320px] overflow-auto rounded-md px-2.5 py-2 font-mono text-[11px] leading-[1.5] whitespace-pre-wrap [overflow-wrap:anywhere]',
          danger ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {text}
      </pre>
    </div>
  );
}

/** One tool call: [status] [title] [tool name] … [duration] [details ›]. */
export function ToolRow({ step, now }: { step: ToolStep; now: number }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { Icon, tone } = STATUS_ICON[step.status];
  const failed = step.status === 'failed';
  const duration = stepDuration(step, now);
  const error = stepError(step);
  const parameters = formatValue(step.parameters);
  const result = failed ? '' : formatValue(step.result);
  const draft =
    step.status === 'completed' ? draftFromResult(step.result) : null;

  return (
    <div
      data-testid="workbench-step"
      data-status={step.status}
      className="flex min-w-0 flex-col text-xs"
    >
      <div className={ROW_CLASS}>
        <span className="flex w-5 shrink-0 justify-center">
          <Icon className={cn('size-3.5', tone)} aria-hidden="true" />
        </span>
        <span
          className={cn(
            'shrink-0 leading-4 font-medium',
            failed ? 'text-destructive' : 'text-foreground/90',
          )}
        >
          {t(`workbench.step.${toolAction(step.name)}`)}
        </span>
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[11px] leading-4">
          {mcpToolName(step.name)}
        </span>
        {duration !== undefined && (
          <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">
            {elapsedLabel(duration)}
          </span>
        )}
        {parameters || result || error ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className={TOGGLE_CLASS}
          >
            {t('workbench.step.details')}
            <ChevronRightIcon
              aria-hidden="true"
              className={cn('size-3 transition-transform', open && 'rotate-90')}
            />
          </button>
        ) : null}
      </div>
      {draft ? (
        <div className="mt-0.5 mb-1.5 ml-7">
          <DraftCard draft={draft} />
        </div>
      ) : null}
      {failed && error && !open ? (
        <p className="text-destructive mb-1 ml-7 line-clamp-2 text-[11px] leading-4 [overflow-wrap:anywhere]">
          {error}
        </p>
      ) : null}
      {open ? (
        <div className="border-border mt-0.5 mb-1.5 ml-2.5 grid gap-2 border-l-2 py-1 pl-4">
          {parameters ? (
            <DetailBlock
              label={t('workbench.step.parameters')}
              text={parameters}
            />
          ) : null}
          {failed && error ? (
            <DetailBlock
              label={t('workbench.step.error')}
              text={error}
              danger
            />
          ) : null}
          {result ? (
            <DetailBlock label={t('workbench.step.result')} text={result} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The model's thinking before a reply or a step, folded behind a toggle. */
export function ReasoningRow({ text }: { text: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-w-0 flex-col text-xs">
      <div className={ROW_CLASS}>
        <span className="flex w-5 shrink-0 justify-center">
          <BrainIcon
            className="text-muted-foreground size-3.5"
            aria-hidden="true"
          />
        </span>
        <span className="text-foreground/90 min-w-0 flex-1 truncate leading-4 font-medium">
          {t('workbench.step.reasoning')}
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className={TOGGLE_CLASS}
        >
          {t('workbench.step.details')}
          <ChevronRightIcon
            aria-hidden="true"
            className={cn('size-3 transition-transform', open && 'rotate-90')}
          />
        </button>
      </div>
      {open ? (
        <p className="border-border text-muted-foreground mt-0.5 mb-1.5 ml-2.5 border-l-2 py-1 pl-4 text-xs leading-5 whitespace-pre-wrap">
          {text}
        </p>
      ) : null}
    </div>
  );
}
