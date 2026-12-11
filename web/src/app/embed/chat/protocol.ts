// Wire format of the Business System adapter (`/bots/<bot_uuid>/...`) and of
// the messages the embedded chat exchanges with the page that embeds it.

/** The chat asks the embedding page for the signed-in user's token. */
export const TOKEN_REQUEST = 'bizsystem.token_request';
/** The embedding page answers with `{ type, token }`. */
export const TOKEN_REPLY = 'bizsystem.token';
/** With `?links=host`, a clicked link is handed over as `{ type, url }`. */
export const OPEN_LINK = 'bizsystem.open_link';

// Ask for a new token this long before the current one expires. A question's
// token is forwarded to MCP servers for the whole turn and is not renewed
// mid-turn, so it must outlast an Agent turn, not only the request.
const TOKEN_MARGIN_SECONDS = 300;

export interface Session {
  personal_knowledge?: boolean;
  knowledge_answer?: boolean;
  bot: { name: string };
  user: { id: string; name: string };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  excerpt?: boolean;
  text: string;
  /** The image the user sent: a `data:` URL on this page, its backend address in history. */
  image?: string;
}

export type StreamEvent =
  | { event: 'accepted'; data: { message_id: string } }
  | {
      event: 'reply';
      data: { reply_id: string; text: string; final: boolean };
    }
  | { event: 'done'; data: Record<string, never> }
  | { event: 'error'; data: { code: string; message: string } };

/** Whether a token can still be sent, read from its `exp` claim. */
export function tokenIsFresh(token: string, nowSeconds: number): boolean {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const exp = JSON.parse(atob(payload)).exp;
    return typeof exp === 'number' && exp - nowSeconds > TOKEN_MARGIN_SECONDS;
  } catch {
    return false;
  }
}

/**
 * Take the complete events off the front of an SSE buffer.
 * Returns them with the unfinished rest; keepalive comments are dropped.
 */
export function takeStreamEvents(buffer: string): {
  events: StreamEvent[];
  rest: string;
} {
  const blocks = buffer.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: StreamEvent[] = [];
  for (const block of blocks) {
    let event = '';
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event: ')) event = line.slice(7);
      else if (line.startsWith('data: ')) data += line.slice(6);
    }
    if (event) events.push({ event, data: JSON.parse(data) } as StreamEvent);
  }
  return { events, rest };
}
