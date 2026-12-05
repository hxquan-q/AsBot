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
 * Send a message to a task and yield the frames of its run.
 * Aborting the signal closes the connection, which the server treats as a stop.
 */
export async function* streamMessage(
  taskUuid: string,
  text: string,
  signal?: AbortSignal,
): AsyncGenerator<WorkbenchFrame> {
  const response = await workbenchFetch(`/tasks/${taskUuid}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson',
    },
    body: JSON.stringify({ text }),
    signal,
  });
  yield* readFrames(response.body!);
}
