// The reply's parts as the assistant-ui registry thread's `AssistantMessage`
// lays them out (https://r.assistant-ui.com/thread.json, MIT License, see
// ../../../components/assistant-ui/LICENSE): `MessagePrimitive.GroupedParts`
// gathers reasoning and tool calls into a chain of thought, each run of tool
// calls under the registry tool group and each run of reasoning under the
// registry reasoning disclosure, with the text between them where the run
// wrote it.
// Modified for AsBot: the text sits on the approved cobalt task draft's light
// card (dev-docs/digital-employee/frontend-baseline.md, wb4), and the
// reasoning and tool group take that card's radius; the tool group
// is open while its calls run and stays open when one failed or left a
// business-system draft, until the employee folds it; its trigger counts the
// steps and failures and gives the group's time; tool calls are the
// workbench's `ToolCall`; the pending indicator says whether the run is
// thinking or working and for how long; a stopped, interrupted or failed run
// says so after the parts; texts are translated.
import { useEffect, useState, type PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import {
  groupPartByType,
  MessagePrimitive,
  useAuiState,
} from '@assistant-ui/react';
import { BanIcon, UnplugIcon } from 'lucide-react';
import { MarkdownText } from '@/components/assistant-ui/elements/markdown-text';
import {
  Reasoning,
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
} from '@/components/assistant-ui/elements/reasoning.aui';
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from '@/components/assistant-ui/elements/tool-group.aui';
import { draftFromResult } from '../drafts';
import { errorText } from '../errors';
import type { TurnMessageData } from '../runtime';
import { elapsedLabel, summarizeTurn } from '../turn-summary';
import type { TurnView } from '../turns';
import { ToolCall } from './tool-call';

type GroupPart = MessagePrimitive.GroupedParts.GroupPart;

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

const messageGroupBy = groupPartByType({
  reasoning: ['group-chainOfThought', 'group-reasoning'],
  'tool-call': ['group-chainOfThought', 'group-tool'],
});

/**
 * The reasoning disclosure and the tool group in their registry `outline`
 * variant, with the radius of the reply's text card. They keep the page's
 * background, which the reasoning's edge fades are drawn in.
 */
const CARD_CLASS = 'mb-0 rounded-2xl';

const reasoningDuration = (timing: GroupPart['timing']) =>
  timing?.completedAt === undefined
    ? undefined
    : Math.round((timing.completedAt - timing.startedAt) / 1000);

/** The reply's reasoning, tool calls and text in the order the run produced them. */
export function ReplyParts({ data }: { data: TurnMessageData }) {
  const { t } = useTranslation();
  return (
    <MessagePrimitive.GroupedParts groupBy={messageGroupBy}>
      {({ part, children }) => {
        switch (part.type) {
          case 'group-chainOfThought':
            return (
              <div
                data-slot="aui_chain-of-thought"
                className="flex w-full flex-col gap-3"
              >
                {children}
              </div>
            );
          case 'group-tool':
            return <StepGroup group={part}>{children}</StepGroup>;
          case 'group-reasoning': {
            const running = part.status.type === 'running';
            return (
              <ReasoningRoot
                streaming={running}
                className={CARD_CLASS}
                data-testid="workbench-reasoning"
              >
                <ReasoningTrigger
                  active={running}
                  label={t('workbench.step.reasoning')}
                  duration={reasoningDuration(part.timing)}
                />
                <ReasoningContent aria-busy={running}>
                  <ReasoningText>{children}</ReasoningText>
                </ReasoningContent>
              </ReasoningRoot>
            );
          }
          case 'text':
            return (
              <div
                data-testid="workbench-reply-text"
                className="bg-muted/60 w-full rounded-2xl px-4 py-3"
              >
                <MarkdownText />
              </div>
            );
          case 'reasoning':
            return <Reasoning {...part} />;
          case 'tool-call':
            return part.toolUI ?? <ToolCall {...part} />;
          case 'indicator':
            return <RunIndicator view={data.view} live={data.live} />;
          default:
            return null;
        }
      }}
    </MessagePrimitive.GroupedParts>
  );
}

/**
 * A run of tool calls under the registry tool group: open while a call runs,
 * and kept open when one failed or left a draft, until the employee toggles it.
 */
function StepGroup({
  group,
  children,
}: PropsWithChildren<{ group: GroupPart }>) {
  const { t } = useTranslation();
  const running = group.status.type === 'running';
  const failed = useAuiState(
    (s) =>
      group.indices.filter((index) => {
        const part = s.message.parts[index];
        return part?.type === 'tool-call' && part.isError === true;
      }).length,
  );
  const drafts = useAuiState((s) =>
    group.indices.some((index) => {
      const part = s.message.parts[index];
      return (
        part?.type === 'tool-call' &&
        !part.isError &&
        draftFromResult(part.result) !== null
      );
    }),
  );
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? (running || failed > 0 || drafts);

  const count = group.indices.length;
  const label = [
    t(running ? 'workbench.step.groupRunning' : 'workbench.turn.steps', {
      count,
    }),
  ];
  if (failed) label.push(t('workbench.step.groupFailed', { count: failed }));
  const { timing } = group;
  if (!running && timing?.completedAt !== undefined)
    label.push(elapsedLabel(timing.completedAt - timing.startedAt));

  return (
    <ToolGroupRoot
      open={open}
      onOpenChange={setUserOpen}
      data-testid="workbench-step-group"
      className={CARD_CLASS}
    >
      <ToolGroupTrigger
        count={count}
        active={running}
        label={label.join(' · ')}
      />
      <ToolGroupContent>{children}</ToolGroupContent>
    </ToolGroupRoot>
  );
}

/** What a running reply is doing before its next part, and for how long. */
function RunIndicator({ view, live }: { view: TurnView; live: boolean }) {
  const { t } = useTranslation();
  const now = useNow(live);
  const summary = summarizeTurn(view, live, now);
  const label = [t(`workbench.turn.${summary.phase}`)];
  if (summary.elapsed !== undefined) label.push(elapsedLabel(summary.elapsed));
  return (
    <span
      role="status"
      data-testid="workbench-run-indicator"
      className="text-muted-foreground shimmer py-1 text-sm motion-reduce:animate-none"
    >
      {label.join(' · ')}
    </span>
  );
}

/** How the reply's run ended when it did not complete. */
export function ReplyStatus({ view, live }: { view: TurnView; live: boolean }) {
  const { t } = useTranslation();
  const { phase } = summarizeTurn(view, live, 0);
  if (phase === 'failed' && view.state.status === 'error')
    return (
      <p
        role="alert"
        data-testid="workbench-reply-error"
        className="border-destructive/30 bg-destructive/5 text-destructive w-full rounded-xl border px-3.5 py-2.5 text-sm"
      >
        {errorText(t, view.state.code)}
      </p>
    );
  if (phase !== 'stopped' && phase !== 'interrupted') return null;
  const Icon = phase === 'stopped' ? BanIcon : UnplugIcon;
  return (
    <p
      data-testid="workbench-reply-status"
      data-phase={phase}
      className="text-muted-foreground flex items-center gap-1.5 text-sm"
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {t(`workbench.turn.${phase}`)}
    </p>
  );
}
