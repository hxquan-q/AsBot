import {
  WorkbenchError,
  cancelTask,
  createTask,
  getHistory,
  getToken,
  listArtifacts,
  sendFeedback,
  subscribeToken,
  type WorkbenchTask,
} from './api';
import { streamMessage, streamTask } from './stream';
import {
  frameRunId,
  lastSequence,
  turnEnded,
  turnRunId,
  type WorkbenchArtifact,
  type WorkbenchFeedback,
  type WorkbenchFrame,
  type WorkbenchTurn,
} from './turns';

/**
 * A message typed while a run was going; sent when the run ends. Its files
 * stay in this tab's memory until then.
 */
export interface QueuedMessage {
  id: number;
  text: string;
  files: File[];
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
  /**
   * The files the task keeps, newest first, as the server last listed them;
   * undefined before the first list. Streamed `artifact` frames stay on their
   * turns until a later list has them.
   */
  artifacts?: WorkbenchArtifact[];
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

// A send whose fate this tab cannot tell: the request failed, or its stream
// broke before any frame and the task has no run in progress now.
const CONNECTION_LOST: WorkbenchFrame = {
  kind: 'error',
  code: 'network',
  msg: 'the connection to the server was lost',
};
// Waits before opening a broken run stream again: doubling from the first, up to the cap.
const RECONNECT_FIRST_MS = 1000;
const RECONNECT_MAX_MS = 30_000;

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

/**
 * Replace the newest turns with the server's, keeping older pages already
 * loaded. Resolves with whether the store took the page; it does not when a
 * run of the task started meanwhile, since the page may not have its turn.
 */
async function reloadNewest(taskUuid: string): Promise<boolean> {
  const started = generation;
  const page = await getHistory(taskUuid);
  if (generation !== started || runs.has(taskUuid)) return false;
  update(taskUuid, (task) => {
    const first = page.turns[0]?.event_id;
    const index = first
      ? task.turns.findIndex((turn) => turn.event_id === first)
      : -1;
    return index >= 0
      ? { turns: [...task.turns.slice(0, index), ...page.turns] }
      : { turns: page.turns, nextBefore: page.next_before };
  });
  return true;
}

/** Fetch the task's file list again; files are matched to turns by `run_id`. */
export async function refreshArtifacts(taskUuid: string): Promise<void> {
  const started = generation;
  let artifacts: WorkbenchArtifact[];
  try {
    artifacts = await listArtifacts(taskUuid);
  } catch {
    // The files already shown (streamed frames or an earlier list) stay; the
    // next open, refresh or run end lists them again.
    return;
  }
  if (generation !== started) return;
  update(taskUuid, () => ({ artifacts }));
}

/** Resolve after `ms`, or at once when the signal aborts. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * Reload the newest turns after `live` lost its stream, and follow the newest
 * when it is another turn whose run has not ended. When the history cannot be
 * read, `live` ends with a network error rather than showing a run forever.
 */
async function reloadAndFollow(taskUuid: string, live: WorkbenchTurn) {
  try {
    if (!(await reloadNewest(taskUuid))) return;
  } catch {
    const current = getTaskState(taskUuid).turns.at(-1);
    if (current === live && !turnEnded(live))
      update(taskUuid, (task) => appendFrame(task, CONNECTION_LOST));
    return;
  }
  const newest = getTaskState(taskUuid).turns.at(-1);
  // A different event id keeps a run history still shows unended from being
  // followed again and again.
  if (newest && !turnEnded(newest) && newest.event_id !== live.event_id)
    void attachRun(taskUuid);
}

function sendNextQueued(taskUuid: string) {
  const next = getTaskState(taskUuid).queue[0];
  if (!next || runs.has(taskUuid)) return;
  update(taskUuid, (task) => ({ queue: task.queue.slice(1) }));
  void sendMessage(taskUuid, next.text, next.files);
}

/** The turn a message starts, as this tab shows it until the history has it. */
function sentTurn(text: string, files: File[]): WorkbenchTurn {
  return {
    text,
    ...(files.length > 0 && {
      attachments: files.map((file) => ({
        name: file.name,
        mime_type: file.type,
        size: file.size,
      })),
    }),
    sent_at: Date.now(),
    frames: [],
  };
}

/**
 * Append the frames of a run stream to the last turn until a terminal frame.
 * Frames at or below the turn's highest sequence are replays already shown.
 * `timed` stamps result frames with their arrival; replays of a reattached run
 * arrive together and are left unstamped. An error from the server ends the
 * turn with its code. A broken connection does not end the run: the stream is
 * opened again from the last frame this tab has, after a growing wait, until a
 * terminal or `idle` frame, or a frame of another run: the turn's run ended
 * while the connection was down and another started. Without the turn's end,
 * the newest turns are reloaded from history and a newer unended one is
 * followed. Queued messages wait for that end.
 */
async function follow(
  taskUuid: string,
  controller: AbortController,
  open: () => AsyncGenerator<WorkbenchFrame>,
  timed: boolean,
) {
  let failure: WorkbenchFrame | undefined;
  let idle = false;
  let switched = false;
  let seen = lastSequence(getTaskState(taskUuid).turns.at(-1));
  let stamp = timed;
  let delay = RECONNECT_FIRST_MS;
  for (;;) {
    let ended = false;
    try {
      for await (const frame of open()) {
        if (runs.get(taskUuid) !== controller) return;
        delay = RECONNECT_FIRST_MS;
        if (frame.kind === 'idle') {
          idle = ended = true;
          break;
        }
        const runId = frameRunId(frame);
        const ownRun = turnRunId(getTaskState(taskUuid).turns.at(-1));
        if (runId && ownRun && runId !== ownRun) {
          switched = ended = true;
          break;
        }
        let stamped = frame;
        if (frame.kind === 'result') {
          const sequence = frame.data.sequence;
          if (typeof sequence === 'number') {
            if (sequence <= seen) continue;
            seen = sequence;
          }
          if (stamp) stamped = { ...frame, at: Date.now() };
        } else if (frame.kind !== 'artifact') {
          stamped = { ...frame, at: Date.now() };
        }
        update(taskUuid, (task) => appendFrame(task, stamped));
        if (frame.kind === 'completed' || frame.kind === 'error') {
          ended = true;
          break;
        }
      }
    } catch (error) {
      // Network failures and aborts leave the run going; only the server's answers end it.
      if (error instanceof WorkbenchError) {
        failure = failureFrame(error);
        ended = true;
      }
    }
    if (runs.get(taskUuid) !== controller) return;
    if (ended) break;
    await wait(delay, controller.signal);
    if (runs.get(taskUuid) !== controller) return;
    delay = Math.min(delay * 2, RECONNECT_MAX_MS);
    const runId = turnRunId(getTaskState(taskUuid).turns.at(-1));
    open = () => streamTask(taskUuid, seen, runId, controller.signal);
    stamp = false;
  }
  // The server goes on streaming the other run to this connection: close it.
  if (switched) controller.abort();
  runs.delete(taskUuid);
  try {
    const live = getTaskState(taskUuid).turns.at(-1)!;
    if (idle && !live.event_id && !live.frames.length) {
      // This tab's send never showed a frame and no run is in progress: it may
      // not have reached the server, so the message stays with an error.
      update(taskUuid, (task) => ({
        ...appendFrame(task, CONNECTION_LOST),
        streaming: false,
      }));
    } else if (idle || switched) {
      // The run ended while no stream was open: the server's history has its
      // end, and the turn of a run that started since.
      update(taskUuid, () => ({ streaming: false }));
      await reloadAndFollow(taskUuid, live);
    } else {
      update(taskUuid, (task) => ({
        ...(failure && !turnEnded(live) ? appendFrame(task, failure) : {}),
        streaming: false,
      }));
    }
  } finally {
    void refreshArtifacts(taskUuid);
    sendNextQueued(taskUuid);
  }
}

function startRun(
  taskUuid: string,
  text: string,
  files: File[],
  newTurn: boolean,
) {
  const controller = new AbortController();
  runs.set(taskUuid, controller);
  update(taskUuid, (task) => ({
    turns: newTurn ? [...task.turns, sentTurn(text, files)] : task.turns,
    streaming: true,
  }));
  return follow(
    taskUuid,
    controller,
    () => streamMessage(taskUuid, text, controller.signal, files),
    true,
  );
}

/**
 * Send a message and its files and append the frames of its run to a new turn
 * until the run ends. Rejects only with `task_busy` while this tab still
 * follows the task's previous run; `submitMessage` queues instead.
 */
export async function sendMessage(
  taskUuid: string,
  text: string,
  files: File[] = [],
): Promise<void> {
  if (runs.has(taskUuid))
    throw new WorkbenchError(
      409,
      'task_busy',
      'this task is still answering the previous message',
    );
  await startRun(taskUuid, text, files, true);
}

/** Send now, or queue behind the run in progress and earlier queued messages. */
export function submitMessage(
  taskUuid: string,
  text: string,
  files: File[] = [],
) {
  const task = getTaskState(taskUuid);
  if (task.streaming || task.queue.length || runs.has(taskUuid)) {
    update(taskUuid, (current) => ({
      queue: [...current.queue, { id: ++counter, text, files }],
    }));
    return;
  }
  void sendMessage(taskUuid, text, files);
}

/**
 * Like or dislike the reply of the turn whose run is `runId`, or take that
 * back with null. The turn shows the new word at once and the old one again
 * when the server refuses; rejects with that refusal.
 */
export async function setFeedback(
  taskUuid: string,
  runId: string,
  value: WorkbenchFeedback | null,
): Promise<void> {
  const started = generation;
  const previous = getTaskState(taskUuid).turns.find(
    (turn) => turnRunId(turn) === runId,
  )?.feedback;
  const mark = (feedback: WorkbenchFeedback | null | undefined) =>
    update(taskUuid, (task) => ({
      turns: task.turns.map((turn) =>
        turnRunId(turn) === runId ? { ...turn, feedback } : turn,
      ),
    }));
  mark(value);
  try {
    await sendFeedback(taskUuid, runId, value ?? 'none');
  } catch (error) {
    if (generation === started) mark(previous);
    throw error;
  }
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
  const last = getTaskState(taskUuid).turns.at(-1);
  const after = lastSequence(last);
  const runId = turnRunId(last);
  await follow(
    taskUuid,
    controller,
    () => streamTask(taskUuid, after, runId, controller.signal),
    false,
  );
}

/**
 * Load the first page of a task opened in this tab and its file list, then
 * follow its run if the newest turn has not ended. A task this tab loaded
 * before gets its newest page again: a run may have gone on in another tab or
 * by a schedule since. `running` is the task list's word that a run is in
 * progress: one started after this tab read the turns is loaded and followed
 * too. Rejects with the history request's error.
 */
export async function openTask(
  taskUuid: string,
  running = false,
): Promise<void> {
  const loaded = getTaskState(taskUuid).nextBefore !== undefined;
  if (!loaded) await loadOlderTurns(taskUuid);
  void refreshArtifacts(taskUuid);
  if (getTaskState(taskUuid).streaming) return;
  let last = getTaskState(taskUuid).turns.at(-1);
  if ((running || loaded) && (!last || turnEnded(last))) {
    await reloadNewest(taskUuid);
    const task = getTaskState(taskUuid);
    if (task.streaming) return;
    last = task.turns.at(-1);
    // The run may have started too recently to be in the history. Following
    // the ended turn's run, the server waits for the new run's first frame and
    // answers idle; the history read after that has the new run's turn.
    if (running && last && turnEnded(last) && turnRunId(last)) {
      await attachRun(taskUuid);
      return;
    }
  }
  if (!last || turnEnded(last)) return;
  await attachRun(taskUuid);
}

/** Ask the server to stop the task's run; this tab keeps following it to its end. */
export function stopRun(taskUuid: string): Promise<boolean> {
  return cancelTask(taskUuid);
}

/**
 * Show the message at once under a draft key, create the task, then send the
 * message and its files to it. The draft's `movedTo` names the task once it
 * exists; `onCreated` gets the task before the reply starts.
 */
export function startTask(
  botUuid: string,
  text: string,
  onCreated: (task: WorkbenchTask) => void,
  files: File[] = [],
): string {
  const key = `draft-${++counter}`;
  const started = generation;
  update(key, () => ({
    turns: [sentTurn(text, files)],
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
      void startRun(task.uuid, text, files, false);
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
