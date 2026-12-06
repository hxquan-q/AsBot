// `elapsedLabel` is adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/task-chat/TaskChatStatusPill.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see third_party/paperclip/LICENSE).
// Modified for AsBot: a plain function over milliseconds, outside the status pill.
import type { ToolStep, TurnView } from './turns';

/** What a reply's status line says. */
export type TurnPhase =
  'thinking' | 'working' | 'completed' | 'failed' | 'stopped' | 'interrupted';

export interface TurnSummary {
  phase: TurnPhase;
  /** From the message to the end of the run, or to `now` while it runs; unknown for most history turns. */
  elapsed?: number;
  /** The tool step that is running, if one is. */
  current?: ToolStep;
  /** The reply text is arriving. */
  replying: boolean;
}

/** Sum up a turn for its status line; `live` turns without a terminal frame are still running. */
export function summarizeTurn(
  view: TurnView,
  live: boolean,
  now: number,
): TurnSummary {
  const { state, steps, tools, startedAt, endedAt } = view;
  let phase: TurnPhase;
  if (state.status === 'completed') phase = 'completed';
  else if (state.status === 'error')
    phase = state.code === 'cancelled' ? 'stopped' : 'failed';
  else if (!live) phase = 'interrupted';
  else phase = steps.length || view.reply ? 'working' : 'thinking';
  const running = phase === 'thinking' || phase === 'working';
  const end = endedAt ?? (running ? now : undefined);
  const last = steps.at(-1);
  return {
    phase,
    elapsed:
      startedAt !== undefined && end !== undefined
        ? Math.max(0, end - startedAt)
        : undefined,
    current: running
      ? tools.findLast((tool) => tool.status === 'running')
      : undefined,
    replying: running && last?.kind === 'message' && Boolean(last.text),
  };
}

/** "12s", or "3m 4s" from a minute on. */
export function elapsedLabel(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** How long a tool step took, or has been running until `now`. */
export function stepDuration(step: ToolStep, now: number): number | undefined {
  if (step.startedAt === undefined) return undefined;
  const end = step.endedAt ?? (step.status === 'running' ? now : undefined);
  return end === undefined ? undefined : Math.max(0, end - step.startedAt);
}

function prettyText(text: string): string {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return text;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return text;
  }
}

/**
 * A tool's parameters or result as readable text. MCP results wrap their text
 * in `{value: [{type: 'text', text}]}`; that wrapper is taken off, and JSON text
 * is indented.
 */
export function formatValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return prettyText(value);
  const parts = (value as { value?: unknown }).value;
  if (Array.isArray(parts)) {
    const texts = parts.flatMap((part) =>
      part && typeof part === 'object' && typeof part.text === 'string'
        ? [part.text as string]
        : [],
    );
    if (texts.length) return prettyText(texts.join('\n'));
  }
  return JSON.stringify(value, null, 2);
}

/** The error of a failed step: its error field, or the result it failed with. */
export function stepError(step: ToolStep): string {
  if (step.status !== 'failed') return '';
  return step.error || formatValue(step.result);
}
