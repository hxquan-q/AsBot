import type { TFunction } from 'i18next';
import type {
  AppendMessage,
  MessageStatus,
  ThreadMessageLike,
} from '@assistant-ui/react';
import { mergeTurn, type TurnState, type WorkbenchTurn } from './turns';
import { errorText } from './errors';

type AssistantContent = Exclude<ThreadMessageLike['content'], string>;

/** `convertMessage` for runtimes whose messages are already ThreadMessageLike. */
export const asMessage = (message: ThreadMessageLike) => message;

/** The text the employee typed in the composer. */
export function messageText(message: AppendMessage): string {
  return message.content
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('\n\n');
}

function replyStatus(
  state: TurnState,
  live: boolean,
  t: TFunction,
): MessageStatus {
  if (state.status === 'completed') return { type: 'complete', reason: 'stop' };
  if (state.status === 'error')
    return state.code === 'cancelled'
      ? { type: 'incomplete', reason: 'cancelled' }
      : {
          type: 'incomplete',
          reason: 'error',
          error: errorText(t, state.code),
        };
  // A turn without a terminal frame is only running while this tab streams it.
  return live ? { type: 'running' } : { type: 'incomplete', reason: 'other' };
}

/**
 * Each turn becomes the employee's message and the reply. Ids come from the
 * turn's `event_id`; turns sent from this tab have none and are numbered, which
 * stays stable when older history is put in front of them.
 */
export function turnsToMessages(
  turns: readonly WorkbenchTurn[],
  streaming: boolean,
  t: TFunction,
): ThreadMessageLike[] {
  let unsaved = 0;
  return turns.flatMap((turn, index) => {
    const key = turn.event_id ?? `live-${unsaved++}`;
    const createdAt = turn.created_at ? new Date(turn.created_at) : undefined;
    const { steps, state } = mergeTurn(turn);
    const content = steps.flatMap((step): AssistantContent => {
      if (step.kind === 'tool')
        return [
          {
            type: 'tool-call' as const,
            toolCallId: step.id,
            toolName: step.name,
            argsText: JSON.stringify(step.parameters ?? {}),
            result: step.error ?? step.result,
            isError: step.status === 'failed',
          },
        ];
      return [
        ...(step.reasoning
          ? [{ type: 'reasoning' as const, text: step.reasoning }]
          : []),
        ...(step.text ? [{ type: 'text' as const, text: step.text }] : []),
      ];
    });
    const live = streaming && index === turns.length - 1;
    return [
      { role: 'user', id: `${key}:u`, content: turn.text, createdAt },
      {
        role: 'assistant',
        id: `${key}:a`,
        content,
        createdAt,
        status: replyStatus(state, live, t),
      },
    ];
  });
}
