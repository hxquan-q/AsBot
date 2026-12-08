import {
  executionSteps,
  type DebugExecutionEvent,
  type ExecutionStep,
} from '@/app/home/agents/components/debug-execution';

/** A file a run produced; phase 2 shows these in the panel's artifacts tab. */
export interface WorkbenchArtifact {
  artifact_id: string;
  name: string;
  mime_type: string;
  size: number;
  run_id: string;
  created_at: string;
}

/**
 * One line of a run stream; history turns carry the same frames. `at` is when
 * this tab received a live frame (ms), the only clock most frames have.
 */
export type WorkbenchFrame =
  | { kind: 'result'; data: DebugExecutionEvent; at?: number }
  | { kind: 'completed'; data: { run_id: string }; at?: number }
  | { kind: 'error'; code: string; msg: string; at?: number }
  | { kind: 'idle' }
  | { kind: 'artifact'; data: WorkbenchArtifact };

/** A file the employee sent with a message; only its name and size stay to show. */
export interface WorkbenchAttachment {
  name: string;
  mime_type: string;
  size: number;
}

export type WorkbenchFeedback = 'like' | 'dislike';

/** One run: what the employee sent and the frames of the reply. */
export interface WorkbenchTurn {
  event_id?: string;
  text: string;
  /** The files sent with the message; a turn sent without any may leave it out. */
  attachments?: WorkbenchAttachment[];
  created_at?: string;
  /** When this tab sent the message (ms); history turns only have `created_at`. */
  sent_at?: number;
  frames: WorkbenchFrame[];
  /** The employee's word on the reply, as history gives it and this tab last set it. */
  feedback?: WorkbenchFeedback | null;
}

export type TurnState =
  | { status: 'running' }
  | { status: 'completed'; run_id: string }
  | { status: 'error'; code: string; msg: string };

export type ToolStep = Extract<ExecutionStep, { kind: 'tool' }> & {
  startedAt?: number;
  endedAt?: number;
};

export interface TurnView {
  /** The assistant's text: every message step, in order. */
  reply: string;
  /** Message and tool steps in execution order, as `executionSteps` gives them. */
  steps: ExecutionStep[];
  /** The tool steps with the times the frames tell, when they tell any. */
  tools: ToolStep[];
  state: TurnState;
  startedAt?: number;
  endedAt?: number;
  /** The run of this turn, once a frame names it; listed files match it. */
  runId?: string;
  artifacts: WorkbenchArtifact[];
}

function isTerminal(frame: WorkbenchFrame) {
  return frame.kind === 'completed' || frame.kind === 'error';
}

/** The run of this turn has ended, by its own terminal frame. */
export function turnEnded(turn: WorkbenchTurn): boolean {
  return turn.frames.some(isTerminal);
}

/** The highest event sequence of a turn; a run stream resumes after it. */
export function lastSequence(turn: WorkbenchTurn | undefined): number {
  let last = 0;
  for (const frame of turn?.frames ?? []) {
    const sequence = frame.kind === 'result' ? frame.data.sequence : undefined;
    if (typeof sequence === 'number' && sequence > last) last = sequence;
  }
  return last;
}

/** The run a frame belongs to, when the frame names it. */
export function frameRunId(frame: WorkbenchFrame): string | undefined {
  if (
    frame.kind === 'completed' ||
    frame.kind === 'artifact' ||
    frame.kind === 'result'
  )
    return frame.data.run_id || undefined;
  return undefined;
}

/** The run a turn's frames name; undefined until one has arrived. */
export function turnRunId(turn: WorkbenchTurn | undefined): string | undefined {
  for (const frame of turn?.frames ?? []) {
    const runId = frameRunId(frame);
    if (runId) return runId;
  }
  return undefined;
}

// Runner timestamps are optional integers; treat small ones as seconds.
function frameTime(frame: WorkbenchFrame): number | undefined {
  if (frame.kind === 'result') {
    const stamp: unknown = frame.data.timestamp;
    if (typeof stamp === 'number' && stamp > 0)
      return stamp < 1e12 ? stamp * 1000 : stamp;
  }
  return 'at' in frame ? frame.at : undefined;
}

const TABLE_SEPARATOR = /^\|(\s*:?-+:?\s*\|)+$/;
const tableCells = (line: string) =>
  line.replace(/^\||\|$/g, '').split('|').length;

// A stopped or still-streaming reply can end inside a table: a cut row, or a
// header whose separator line is missing or short, renders as raw pipes. Leave
// those lines out until they are complete.
export function withoutUnfinishedRow(text: string): string {
  const lines = text.split('\n');
  const last = lines.at(-1)!.trim();
  if (last.startsWith('|') && (last.length === 1 || !last.endsWith('|')))
    lines.pop();
  let start = lines.length;
  while (start > 0 && lines[start - 1].trim().startsWith('|')) start--;
  if (start < lines.length) {
    const header = lines[start].trim();
    const separator = lines[start + 1]?.trim();
    if (
      !separator ||
      !TABLE_SEPARATOR.test(separator) ||
      tableCells(separator) !== tableCells(header)
    )
      lines.splice(start);
  }
  return lines.join('\n').trimEnd();
}

/** Merge the frames of a turn; live and history frames go through the same path. */
export function mergeTurn(turn: WorkbenchTurn): TurnView {
  const events: DebugExecutionEvent[] = [];
  const artifacts: WorkbenchArtifact[] = [];
  const toolTimes = new Map<string, { startedAt?: number; endedAt?: number }>();
  let state: TurnState = { status: 'running' };
  let endedAt: number | undefined;
  for (const frame of turn.frames) {
    if (frame.kind === 'result') {
      events.push(frame.data);
      const id = frame.data.data?.tool_call_id;
      if (id === undefined || id === null) continue;
      const times = toolTimes.get(String(id)) ?? {};
      if (frame.data.type === 'tool.call.started')
        times.startedAt ??= frameTime(frame);
      else if (frame.data.type === 'tool.call.completed')
        times.endedAt = frameTime(frame);
      toolTimes.set(String(id), times);
    } else if (frame.kind === 'completed') {
      state = { status: 'completed', run_id: frame.data.run_id };
      endedAt = frameTime(frame);
    } else if (frame.kind === 'error') {
      state = { status: 'error', code: frame.code, msg: frame.msg };
      endedAt = frameTime(frame);
    } else if (frame.kind === 'artifact') artifacts.push(frame.data);
    // `idle` only tells a stream that no run is in progress; it is not part of a turn.
  }
  const steps = executionSteps(events);
  const text = steps
    .flatMap((step) =>
      step.kind === 'message' && step.text ? [step.text] : [],
    )
    .join('\n\n');
  const ended = state.status !== 'running';
  const tools = steps.flatMap((step): ToolStep[] => {
    if (step.kind !== 'tool') return [];
    const tool: ToolStep = { ...step, ...toolTimes.get(step.id) };
    // A run that ended while a step was still open left that step unfinished.
    return ended && tool.status === 'running'
      ? [{ ...tool, status: 'failed', endedAt: tool.endedAt ?? endedAt }]
      : [tool];
  });
  const created = turn.created_at ? Date.parse(turn.created_at) : NaN;
  return {
    reply: state.status === 'completed' ? text : withoutUnfinishedRow(text),
    steps,
    tools,
    state,
    startedAt: turn.sent_at ?? (Number.isNaN(created) ? undefined : created),
    endedAt,
    runId: turnRunId(turn),
    artifacts,
  };
}
