import {
  executionSteps,
  type DebugExecutionEvent,
  type ExecutionStep,
} from '@/app/home/agents/components/debug-execution';

/** One line of a run stream; history turns carry the same frames. */
export type WorkbenchFrame =
  | { kind: 'result'; data: DebugExecutionEvent }
  | { kind: 'completed'; data: { run_id: string } }
  | { kind: 'error'; code: string; msg: string };

/** One run: what the employee sent and the frames of the reply. */
export interface WorkbenchTurn {
  event_id?: string;
  text: string;
  created_at?: string;
  frames: WorkbenchFrame[];
}

export type TurnState =
  | { status: 'running' }
  | { status: 'completed'; run_id: string }
  | { status: 'error'; code: string; msg: string };

export interface TurnView {
  /** The assistant's text: every message step, in order. */
  reply: string;
  /** Message and tool steps in execution order, as `executionSteps` gives them. */
  steps: ExecutionStep[];
  state: TurnState;
}

/** Merge the frames of a turn; live and history frames go through the same path. */
export function mergeTurn(turn: WorkbenchTurn): TurnView {
  const events: DebugExecutionEvent[] = [];
  let state: TurnState = { status: 'running' };
  for (const frame of turn.frames) {
    if (frame.kind === 'result') events.push(frame.data);
    else if (frame.kind === 'completed')
      state = { status: 'completed', run_id: frame.data.run_id };
    else state = { status: 'error', code: frame.code, msg: frame.msg };
  }
  const steps = executionSteps(events);
  const reply = steps
    .flatMap((step) =>
      step.kind === 'message' && step.text ? [step.text] : [],
    )
    .join('\n\n');
  return { reply, steps, state };
}
