import type {
  AppendMessage,
  MessageStatus,
  ThreadMessageLike,
} from '@assistant-ui/react';
import { formatValue, stepError } from './turn-summary';
import {
  mergeTurn,
  withoutUnfinishedRow,
  type ToolStep,
  type TurnState,
  type TurnView,
  type WorkbenchAttachment,
  type WorkbenchTurn,
} from './turns';

type ReplyPart = Exclude<ThreadMessageLike['content'], string>[number];

/** What an assistant message carries in `metadata.custom` for the turn components. */
export interface TurnMessageData {
  [key: string]: unknown;
  view: TurnView;
  /** This tab follows the turn's run. */
  live: boolean;
  /** The turn the message shows: its text, files and feedback. */
  turn: WorkbenchTurn;
  /** The task's newest turn; only it may be retried. */
  last: boolean;
}

/** What an employee's message carries in `metadata.custom`. */
export interface SentMessageData {
  [key: string]: unknown;
  attachments: WorkbenchAttachment[];
}

/** `convertMessage` for runtimes whose messages are already ThreadMessageLike. */
export const asMessage = (message: ThreadMessageLike) => message;

/** The text of a message appended through the runtime. */
export function messageText(message: AppendMessage): string {
  return message.content
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('\n\n');
}

function replyStatus(state: TurnState, live: boolean): MessageStatus {
  if (state.status === 'completed') return { type: 'complete', reason: 'stop' };
  if (state.status === 'error')
    return state.code === 'cancelled'
      ? { type: 'incomplete', reason: 'cancelled' }
      : { type: 'incomplete', reason: 'error', error: state.code };
  // A turn without a terminal frame is only running while this tab streams it.
  return live ? { type: 'running' } : { type: 'incomplete', reason: 'other' };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A tool step as an assistant-ui tool call. A failed step carries its error as
 * the result. One the run left unfinished has no result, so it takes the
 * reply's status; it only counts as failed when the run was not stopped. A
 * finished step without a result still counts as done.
 */
function toolCallPart(tool: ToolStep, stopped: boolean): ReplyPart {
  const { parameters } = tool;
  const empty =
    parameters === undefined ||
    parameters === null ||
    (isObject(parameters) && Object.keys(parameters).length === 0);
  const error = stepError(tool);
  return {
    type: 'tool-call',
    toolCallId: tool.id,
    toolName: tool.name,
    ...(isObject(parameters) && {
      args: parameters as Extract<ReplyPart, { type: 'tool-call' }>['args'],
    }),
    argsText: empty ? '' : formatValue(parameters),
    ...(tool.status === 'completed' && { result: tool.result ?? null }),
    ...(tool.status === 'failed' &&
      (error !== ''
        ? { isError: true, result: error }
        : !stopped && { isError: true })),
    ...(tool.startedAt !== undefined && {
      timing: {
        startedAt: tool.startedAt,
        ...(tool.endedAt !== undefined && { completedAt: tool.endedAt }),
      },
    }),
  };
}

/**
 * The reply's parts in the order the run produced them: each message step's
 * reasoning and text, and each tool call. Until the run completes, the newest
 * text leaves out a table row still being written.
 */
export function replyParts(view: TurnView): ReplyPart[] {
  const tools = new Map(view.tools.map((tool) => [tool.id, tool]));
  const stopped =
    view.state.status === 'error' && view.state.code === 'cancelled';
  const lastText = view.steps.findLastIndex(
    (step) => step.kind === 'message' && step.text,
  );
  return view.steps.flatMap((step, index): ReplyPart[] => {
    if (step.kind === 'tool') {
      const tool = tools.get(step.id);
      return tool ? [toolCallPart(tool, stopped)] : [];
    }
    const parts: ReplyPart[] = [];
    if (step.reasoning) parts.push({ type: 'reasoning', text: step.reasoning });
    if (step.text)
      parts.push({
        type: 'text',
        text:
          index === lastText && view.state.status !== 'completed'
            ? withoutUnfinishedRow(step.text)
            : step.text,
      });
    return parts;
  });
}

interface CachedTurn {
  key: string;
  live: boolean;
  last: boolean;
  messages: [ThreadMessageLike, ThreadMessageLike];
}

// The store replaces only the turns that change, so the messages of the others
// are kept and their components skip re-rendering.
const cache = new WeakMap<WorkbenchTurn, CachedTurn>();

/**
 * Each turn becomes the employee's message and the reply. The reply's content
 * is its reasoning, tool calls and text in run order (`replyParts`); the
 * merged turn, its state and files go in `metadata.custom` as a
 * `TurnMessageData`. Ids come from the turn's `event_id`; turns sent from this
 * tab have none and are numbered, which stays stable when older history is put
 * in front of them.
 */
export function turnsToMessages(
  turns: readonly WorkbenchTurn[],
  streaming: boolean,
): ThreadMessageLike[] {
  let unsaved = 0;
  return turns.flatMap((turn, index) => {
    const key = turn.event_id ?? `live-${unsaved++}`;
    const last = index === turns.length - 1;
    const live = streaming && last;
    const cached = cache.get(turn);
    if (
      cached &&
      cached.key === key &&
      cached.live === live &&
      cached.last === last
    )
      return cached.messages;
    const view = mergeTurn(turn);
    const createdAt = turn.created_at
      ? new Date(turn.created_at)
      : turn.sent_at
        ? new Date(turn.sent_at)
        : undefined;
    const custom: TurnMessageData = { view, live, turn, last };
    const sent: SentMessageData = { attachments: turn.attachments ?? [] };
    const messages: CachedTurn['messages'] = [
      {
        role: 'user',
        id: `${key}:u`,
        content: turn.text,
        createdAt,
        metadata: { custom: sent },
      },
      {
        role: 'assistant',
        id: `${key}:a`,
        content: replyParts(view),
        createdAt,
        status: replyStatus(view.state, live),
        metadata: { custom },
      },
    ];
    cache.set(turn, { key, live, last, messages });
    return messages;
  });
}
