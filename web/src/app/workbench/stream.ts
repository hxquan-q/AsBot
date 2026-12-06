import { workbenchFetch } from './api';
import type { WorkbenchFrame } from './turns';

/** Yield the frames of an NDJSON body as lines complete; blank keepalive lines are skipped. */
export async function* readFrames(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<WorkbenchFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split('\n');
    buffer = done ? '' : lines.pop()!;
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line);
    }
    if (done) return;
  }
}

/**
 * Send a message to a task and yield the frames of its run. A message with
 * files goes as a form; the browser sets its multipart type.
 * Aborting the signal only closes this connection; the run goes on until it
 * ends or is cancelled.
 */
export async function* streamMessage(
  taskUuid: string,
  text: string,
  signal?: AbortSignal,
  files: File[] = [],
): AsyncGenerator<WorkbenchFrame> {
  let body: BodyInit = JSON.stringify({ text });
  const headers: Record<string, string> = { Accept: 'application/x-ndjson' };
  if (files.length) {
    const form = new FormData();
    form.append('text', text);
    files.forEach((file) => form.append('files', file));
    body = form;
  } else {
    headers['Content-Type'] = 'application/json';
  }
  const response = await workbenchFetch(`/tasks/${taskUuid}/messages`, {
    method: 'POST',
    headers,
    body,
    signal,
  });
  yield* readFrames(response.body!);
}

/**
 * Follow the task's run in progress: its frames with a sequence after `after`,
 * then live frames until a terminal frame. `after` counts within the run
 * `runId`; when another run is in progress the server gives that one from its
 * start. Yields a single `idle` frame when no run is in progress.
 */
export async function* streamTask(
  taskUuid: string,
  after: number,
  runId: string | undefined,
  signal?: AbortSignal,
): AsyncGenerator<WorkbenchFrame> {
  const query = new URLSearchParams({ after: String(after) });
  if (runId) query.set('run_id', runId);
  const response = await workbenchFetch(`/tasks/${taskUuid}/stream?${query}`, {
    headers: { Accept: 'application/x-ndjson' },
    signal,
  });
  yield* readFrames(response.body!);
}
