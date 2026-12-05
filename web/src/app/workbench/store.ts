import { WorkbenchError, getHistory, getToken, subscribeToken } from './api';
import { streamMessage } from './stream';
import type { WorkbenchFrame, WorkbenchTurn } from './turns';

export interface TaskState {
  /** Oldest first; while `streaming`, the last turn is the live one. */
  turns: WorkbenchTurn[];
  /** Cursor for older turns: undefined before the first page, null once the oldest is loaded. */
  nextBefore?: string | null;
  loadingHistory: boolean;
  /** This tab has the task's run stream open. */
  streaming: boolean;
}

export interface WorkbenchSnapshot {
  tasks: Readonly<Record<string, TaskState>>;
}

export const EMPTY_TASK: TaskState = {
  turns: [],
  loadingHistory: false,
  streaming: false,
};

// The server ends every run with a terminal frame; without one the connection broke.
const CONNECTION_LOST: WorkbenchFrame = {
  kind: 'error',
  code: 'network',
  msg: 'the connection to the server was lost',
};

let snapshot: WorkbenchSnapshot = { tasks: {} };
const listeners = new Set<() => void>();
// The open run stream of each task; one per task, as the server allows.
const runs = new Map<string, AbortController>();
// Bumped when the store is cleared, so that requests started before are dropped.
let generation = 0;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): WorkbenchSnapshot {
  return snapshot;
}

/** A task's state; the same object until it changes, so it can be a `useSyncExternalStore` snapshot. */
export function getTaskState(taskUuid: string): TaskState {
  return snapshot.tasks[taskUuid] ?? EMPTY_TASK;
}

function update(
  taskUuid: string,
  change: (task: TaskState) => Partial<TaskState>,
) {
  const task = getTaskState(taskUuid);
  snapshot = {
    tasks: { ...snapshot.tasks, [taskUuid]: { ...task, ...change(task) } },
  };
  listeners.forEach((listener) => listener());
}

function appendFrame(task: TaskState, frame: WorkbenchFrame) {
  const live = task.turns.at(-1)!;
  return {
    turns: [
      ...task.turns.slice(0, -1),
      { ...live, frames: [...live.frames, frame] },
    ],
  };
}

// Leaving the page closes the stream, which stops the run.
function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
}

function setRun(taskUuid: string, controller: AbortController | null) {
  if (controller) runs.set(taskUuid, controller);
  else runs.delete(taskUuid);
  if (runs.size) window.addEventListener('beforeunload', warnBeforeUnload);
  else window.removeEventListener('beforeunload', warnBeforeUnload);
}

/**
 * Send a message and append the frames of its run to a new turn until the run ends.
 * Request failures end the turn with an error frame carrying the server's code
 * (`network` when the connection failed). Rejects only with `task_busy` while
 * this tab still streams the task's previous run.
 */
export async function sendMessage(
  taskUuid: string,
  text: string,
): Promise<void> {
  if (runs.has(taskUuid))
    throw new WorkbenchError(
      409,
      'task_busy',
      'this task is still answering the previous message',
    );
  const controller = new AbortController();
  setRun(taskUuid, controller);
  update(taskUuid, (task) => ({
    turns: [...task.turns, { text, frames: [] }],
    streaming: true,
  }));
  let failure = CONNECTION_LOST;
  try {
    for await (const frame of streamMessage(
      taskUuid,
      text,
      controller.signal,
    )) {
      if (runs.get(taskUuid) !== controller) return;
      update(taskUuid, (task) => appendFrame(task, frame));
    }
  } catch (error) {
    if (error instanceof WorkbenchError)
      failure = { kind: 'error', code: error.code, msg: error.message };
  }
  if (runs.get(taskUuid) !== controller) return;
  setRun(taskUuid, null);
  update(taskUuid, (task) => ({
    ...((task.turns.at(-1)!.frames.at(-1)?.kind ?? 'result') === 'result'
      ? appendFrame(task, failure)
      : {}),
    streaming: false,
  }));
}

/** Load the next page of older turns (the newest page first) and put it in front. */
export async function loadOlderTurns(taskUuid: string): Promise<void> {
  const task = getTaskState(taskUuid);
  if (task.loadingHistory || task.nextBefore === null) return;
  const started = generation;
  update(taskUuid, () => ({ loadingHistory: true }));
  try {
    const page = await getHistory(taskUuid, task.nextBefore);
    if (generation !== started) return;
    update(taskUuid, (current) => ({
      turns: [...page.turns, ...current.turns],
      nextBefore: page.next_before,
    }));
  } finally {
    if (generation === started)
      update(taskUuid, () => ({ loadingHistory: false }));
  }
}

// Logging out or any 401 clears the token: drop this employee's runs and turns.
subscribeToken(() => {
  if (getToken()) return;
  generation++;
  runs.forEach((controller) => controller.abort());
  runs.clear();
  window.removeEventListener('beforeunload', warnBeforeUnload);
  snapshot = { tasks: {} };
  listeners.forEach((listener) => listener());
});
