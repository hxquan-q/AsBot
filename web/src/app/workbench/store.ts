import {
  WorkbenchError,
  cancelTask,
  createTask,
  getHistory,
  getToken,
  subscribeToken,
  type WorkbenchTask,
} from './api';
import { streamMessage, streamTask } from './stream';
import {
  lastSequence,
  turnEnded,
  type WorkbenchFrame,
  type WorkbenchTurn,
} from './turns';

/** A message typed while a run was going; sent when the run ends. */
export interface QueuedMessage {
  id: number;
  text: string;
}

export interface TaskState {
  /** Oldest first; while `streaming`, the last turn is the live one. */
  turns: WorkbenchTurn[];
  /** Cursor for older turns: undefined before the first page, null once the oldest is loaded. */
  nextBefore?: string | null;
  loadingHistory: boolean;
  /** This tab follows the task's run. */
  streaming: boolean;
  /** Waiting messages, oldest first; the first is sent when the run ends. */
  queue: QueuedMessage[];
  /** Set on a draft once its task exists: the task the draft became. */
  movedTo?: string;
}

export interface WorkbenchSnapshot {
  tasks: Readonly<Record<string, TaskState>>;
}

export const EMPTY_TASK: TaskState = {
  turns: [],
  loadingHistory: false,
  streaming: false,
  queue: [],
};

// The server ends every run with a terminal frame; without one the connection broke.
const CONNECTION_LOST: WorkbenchFrame = {
  kind: 'error',
  code: 'network',
  msg: 'the connection to the server was lost',
};

let snapshot: WorkbenchSnapshot = { tasks: {} };
const listeners = new Set<() => void>();
// The run stream this tab follows for each task; one per task.
const runs = new Map<string, AbortController>();
// Bumped when the store is cleared, so that requests started before are dropped.
let generation = 0;
// Ids of queued messages and drafts.
let counter = 0;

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

/** Drafts stand for a task that is being created; their key is not a task uuid. */
export function isDraft(key: string): boolean {
  return key.startsWith('draft-');
}

function emit() {
  listeners.forEach((listener) => listener());
}

function update(
  taskUuid: string,
  change: (task: TaskState) => Partial<TaskState>,
) {
  const task = getTaskState(taskUuid);
  snapshot = {
    tasks: { ...snapshot.tasks, [taskUuid]: { ...task, ...change(task) } },
  };
  emit();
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

function failureFrame(error: unknown): WorkbenchFrame {
  return error instanceof WorkbenchError
    ? { kind: 'error', code: error.code, msg: error.message }
    : CONNECTION_LOST;
}

/** Replace the newest turns with the server's, keeping older pages already loaded. */
async function reloadNewest(taskUuid: string) {
  const started = generation;
  const page = await getHistory(taskUuid);
  if (generation !== started) return;
  update(taskUuid, (task) => {
    const first = page.turns[0]?.event_id;
    const index = first
      ? task.turns.findIndex((turn) => turn.event_id === first)
      : -1;
    return index >= 0
      ? { turns: [...task.turns.slice(0, index), ...page.turns] }
      : { turns: page.turns, nextBefore: page.next_before };
  });
}

function sendNextQueued(taskUuid: string) {
  const next = getTaskState(taskUuid).queue[0];
  if (!next || runs.has(taskUuid)) return;
  update(taskUuid, (task) => ({ queue: task.queue.slice(1) }));
  void sendMessage(taskUuid, next.text);
}

/**
 * Append the frames of a run stream to the last turn until a terminal frame.
 * Frames at or below the turn's highest sequence are replays already shown.
 * `timed` stamps result frames with their arrival; replays of a reattached run
 * arrive together and are left unstamped. Request failures end the turn with an
 * error frame carrying the server's code (`network` when the connection failed).
 */
async function follow(
  taskUuid: string,
  controller: AbortController,
  frames: () => AsyncGenerator<WorkbenchFrame>,
  timed: boolean,
) {
  let failure = CONNECTION_LOST;
  let idle = false;
  let seen = lastSequence(getTaskState(taskUuid).turns.at(-1));
  try {
    for await (const frame of frames()) {
      if (runs.get(taskUuid) !== controller) return;
      if (frame.kind === 'idle') {
        idle = true;
        break;
      }
      let stamped = frame;
      if (frame.kind === 'result') {
        const sequence = frame.data.sequence;
        if (typeof sequence === 'number') {
          if (sequence <= seen) continue;
          seen = sequence;
        }
        if (timed) stamped = { ...frame, at: Date.now() };
      } else if (frame.kind !== 'artifact') {
        stamped = { ...frame, at: Date.now() };
      }
      update(taskUuid, (task) => appendFrame(task, stamped));
      if (frame.kind === 'completed' || frame.kind === 'error') break;
    }
  } catch (error) {
    failure = failureFrame(error);
  }
  if (runs.get(taskUuid) !== controller) return;
  runs.delete(taskUuid);
  try {
    if (idle) {
      // The run ended before the stream opened: the server's history has its end.
      update(taskUuid, () => ({ streaming: false }));
      await reloadNewest(taskUuid);
    } else {
      update(taskUuid, (task) => ({
        ...(turnEnded(task.turns.at(-1)!) ? {} : appendFrame(task, failure)),
        streaming: false,
      }));
    }
  } finally {
    sendNextQueued(taskUuid);
  }
}

function startRun(taskUuid: string, text: string, newTurn: boolean) {
  const controller = new AbortController();
  runs.set(taskUuid, controller);
  update(taskUuid, (task) => ({
    turns: newTurn
      ? [...task.turns, { text, sent_at: Date.now(), frames: [] }]
      : task.turns,
    streaming: true,
  }));
  return follow(
    taskUuid,
    controller,
    () => streamMessage(taskUuid, text, controller.signal),
    true,
  );
}

/**
 * Send a message and append the frames of its run to a new turn until the run
 * ends. Rejects only with `task_busy` while this tab still follows the task's
 * previous run; `submitMessage` queues instead.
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
  await startRun(taskUuid, text, true);
}

/** Send now, or queue behind the run in progress and earlier queued messages. */
export function submitMessage(taskUuid: string, text: string) {
  const task = getTaskState(taskUuid);
  if (task.streaming || task.queue.length || runs.has(taskUuid)) {
    update(taskUuid, (current) => ({
      queue: [...current.queue, { id: ++counter, text }],
    }));
    return;
  }
  void sendMessage(taskUuid, text);
}

/** Take a queued message back before it is sent. */
export function withdrawQueued(taskUuid: string, id: number) {
  update(taskUuid, (task) => ({
    queue: task.queue.filter((item) => item.id !== id),
  }));
}

/**
 * Follow the task's run in progress from the last frame this tab has. When no
 * run is in progress any more, reload the newest turns instead.
 */
export async function attachRun(taskUuid: string): Promise<void> {
  if (runs.has(taskUuid)) return;
  const controller = new AbortController();
  runs.set(taskUuid, controller);
  update(taskUuid, () => ({ streaming: true }));
  const after = lastSequence(getTaskState(taskUuid).turns.at(-1));
  await follow(
    taskUuid,
    controller,
    () => streamTask(taskUuid, after, controller.signal),
    false,
  );
}

/**
 * Load the first page of a task opened in this tab, then follow its run if the
 * newest turn has not ended. Rejects with the history request's error.
 */
export async function openTask(taskUuid: string): Promise<void> {
  if (getTaskState(taskUuid).nextBefore === undefined)
    await loadOlderTurns(taskUuid);
  const task = getTaskState(taskUuid);
  const last = task.turns.at(-1);
  if (!last || turnEnded(last) || task.streaming) return;
  await attachRun(taskUuid);
}

/** Ask the server to stop the task's run; this tab keeps following it to its end. */
export function stopRun(taskUuid: string): Promise<boolean> {
  return cancelTask(taskUuid);
}

/**
 * Show the message at once under a draft key, create the task, then send the
 * message to it. The draft's `movedTo` names the task once it exists;
 * `onCreated` gets the task before the reply starts.
 */
export function startTask(
  botUuid: string,
  text: string,
  onCreated: (task: WorkbenchTask) => void,
): string {
  const key = `draft-${++counter}`;
  const started = generation;
  update(key, () => ({
    turns: [{ text, sent_at: Date.now(), frames: [] }],
    nextBefore: null,
    streaming: true,
  }));
  createTask(botUuid).then(
    (task) => {
      if (generation !== started) return;
      const draft = getTaskState(key);
      snapshot = {
        tasks: {
          ...snapshot.tasks,
          [task.uuid]: draft,
          [key]: { ...draft, movedTo: task.uuid },
        },
      };
      emit();
      void startRun(task.uuid, text, false);
      onCreated(task);
    },
    (error) => {
      if (generation !== started) return;
      update(key, (task) => ({
        ...appendFrame(task, failureFrame(error)),
        streaming: false,
      }));
    },
  );
  return key;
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
  snapshot = { tasks: {} };
  emit();
});
