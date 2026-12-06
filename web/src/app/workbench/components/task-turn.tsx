// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/task-chat/TaskChatTurn.tsx and TaskChatStatusPill.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: one status line per reply ("Working 12s · <step>" while
// the run goes, "Done · 3 steps · 41s" after it) over the step timeline, which
// is open while the run goes and folds when it settles (failed steps and
// draft cards keep it open); token counts, diff counts, whimsy words, runner
// turns and the persistent protocol rows are dropped; texts are translated.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BanIcon,
  CheckIcon,
  ChevronRightIcon,
  Loader2Icon,
  UnplugIcon,
  XIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { draftFromResult } from '../drafts';
import { errorText } from '../errors';
import { toolAction } from '../tool-taxonomy';
import { elapsedLabel, summarizeTurn, type TurnPhase } from '../turn-summary';
import type { TurnView } from '../turns';
import { ReasoningRow, ToolRow } from './tool-row';

/** The current time, ticking every second while `live`. */
export function useNow(live: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);
  return now;
}

const PHASE_ICON: Record<TurnPhase, { Icon: typeof CheckIcon; tone: string }> =
  {
    thinking: { Icon: Loader2Icon, tone: 'animate-spin' },
    working: { Icon: Loader2Icon, tone: 'animate-spin' },
    completed: { Icon: CheckIcon, tone: '' },
    failed: { Icon: XIcon, tone: 'text-destructive' },
    stopped: { Icon: BanIcon, tone: '' },
    interrupted: { Icon: UnplugIcon, tone: '' },
  };

/** The status line of a reply and its step timeline. */
export function TaskTurn({ view, live }: { view: TurnView; live: boolean }) {
  const { t } = useTranslation();
  const running = live && view.state.status === 'running';
  const now = useNow(running);
  const summary = summarizeTurn(view, live, now);
  // Failed steps and draft cards stay in sight after the run.
  const keepOpen = view.tools.some(
    (tool) =>
      tool.status === 'failed' ||
      (tool.status === 'completed' && draftFromResult(tool.result) !== null),
  );
  const [open, setOpen] = useState(running || keepOpen);
  // Fold in the same render the run settles, so the open timeline never flashes.
  const [wasRunning, setWasRunning] = useState(running);
  if (running !== wasRunning) {
    setWasRunning(running);
    setOpen(running || keepOpen);
  }

  const timeline = view.steps.flatMap((step, index) => {
    if (step.kind === 'message')
      return step.reasoning
        ? [<ReasoningRow key={`reasoning-${index}`} text={step.reasoning} />]
        : [];
    const tool = view.tools.find((item) => item.id === step.id);
    return tool ? [<ToolRow key={tool.id} step={tool} now={now} />] : [];
  });
  const expandable = timeline.length > 0;

  const parts: string[] = [t(`workbench.turn.${summary.phase}`)];
  if (running) {
    if (summary.elapsed !== undefined)
      parts[0] += ` ${elapsedLabel(summary.elapsed)}`;
    if (summary.current)
      parts.push(
        t('workbench.turn.doing', {
          step: t(`workbench.step.${toolAction(summary.current.name)}`),
        }),
      );
    else if (summary.replying) parts.push(t('workbench.turn.replying'));
  } else {
    if (view.tools.length)
      parts.push(t('workbench.turn.steps', { count: view.tools.length }));
    if (summary.elapsed !== undefined)
      parts.push(elapsedLabel(summary.elapsed));
  }
  const { Icon, tone } = PHASE_ICON[summary.phase];
  const label = (
    <>
      <Icon className={cn('size-3.5 shrink-0', tone)} aria-hidden="true" />
      <span
        className={cn(
          'min-w-0 truncate',
          running && 'shimmer motion-reduce:animate-none',
          summary.phase === 'failed' && 'text-destructive',
        )}
      >
        {parts.join(' · ')}
      </span>
    </>
  );
  const headerClass =
    'text-muted-foreground flex max-w-full items-center gap-2 px-1 py-0.5 text-xs';

  return (
    <div
      data-testid="workbench-turn"
      data-phase={summary.phase}
      className="flex min-w-0 flex-col gap-1"
    >
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            headerClass,
            'group hover:text-foreground self-start transition-colors',
          )}
        >
          {label}
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              'size-3.5 shrink-0 opacity-60 transition-transform group-hover:opacity-100',
              open && 'rotate-90',
            )}
          />
        </button>
      ) : (
        <div className={headerClass} role={running ? 'status' : undefined}>
          {label}
        </div>
      )}
      {expandable ? (
        <div
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none',
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0',
          )}
          aria-hidden={!open}
          inert={!open}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="border-border ml-2.5 flex flex-col border-l pl-2">
              {timeline}
            </div>
          </div>
        </div>
      ) : null}
      {view.state.status === 'error' && summary.phase === 'failed' ? (
        <p
          role="alert"
          className="border-destructive/30 bg-destructive/5 text-destructive rounded-md border px-3 py-2 text-xs"
        >
          {errorText(t, view.state.code)}
        </p>
      ) : null}
    </div>
  );
}
