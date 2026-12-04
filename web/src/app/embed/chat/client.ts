import { getBackendBaseUrl } from '@/app/infra/http/backendUrl';
import {
  ChatMessage,
  OPEN_LINK,
  Session,
  StreamEvent,
  TOKEN_REPLY,
  TOKEN_REQUEST,
  takeStreamEvents,
  tokenIsFresh,
} from './protocol';

// How long the embedding page has to answer a token request.
const TOKEN_WAIT_MS = 10_000;

/** A request the chat cannot complete; `code` selects the message shown. */
export class ChatError extends Error {
  constructor(
    public code:
      | 'no_token'
      | 'unauthorized'
      | 'not_assigned'
      | 'unavailable'
      | 'busy'
      | 'too_large'
      | 'network'
      | 'failed',
  ) {
    super(code);
  }
}

const STATUS_CODES: Record<number, ChatError['code']> = {
  401: 'unauthorized',
  403: 'not_assigned',
  404: 'unavailable',
  503: 'unavailable',
  409: 'busy',
  413: 'too_large',
};

/**
 * Talks to one Business System bot as the user the embedding page signed in.
 * The chat holds no credential of its own: every token comes from that page.
 */
export class ChatClient {
  private token = '';
  // Origin of the page that supplied the token; links go only there.
  private hostOrigin = '';
  private waiting: ((token: string) => void)[] = [];
  private readonly base: string;

  constructor(
    botUuid: string,
    private readonly host: Window,
  ) {
    this.base = `${getBackendBaseUrl()}/bots/${botUuid}`;
    window.addEventListener('message', this.onMessage);
  }

  close() {
    window.removeEventListener('message', this.onMessage);
  }

  private onMessage = (event: MessageEvent) => {
    // Only the page that embeds the chat may name the user.
    if (event.source !== this.host || event.data?.type !== TOKEN_REPLY) return;
    if (typeof event.data.token !== 'string') return;
    this.token = event.data.token;
    this.hostOrigin = event.origin;
    this.waiting.splice(0).forEach((resolve) => resolve(this.token));
  };

  private freshToken(renew: boolean): Promise<string> {
    if (!renew && tokenIsFresh(this.token, Date.now() / 1000)) {
      return Promise.resolve(this.token);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((entry) => entry !== deliver);
        reject(new ChatError('no_token'));
      }, TOKEN_WAIT_MS);
      const deliver = (token: string) => {
        clearTimeout(timer);
        resolve(token);
      };
      this.waiting.push(deliver);
      // The request names no user and carries no secret, so any embedding
      // origin may receive it.
      this.host.postMessage({ type: TOKEN_REQUEST }, '*');
    });
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const send = async (renew: boolean) => {
      const token = await this.freshToken(renew);
      try {
        return await fetch(`${this.base}/${path}`, {
          ...init,
          headers: { ...init.headers, Authorization: `Bearer ${token}` },
        });
      } catch {
        throw new ChatError('network');
      }
    };
    let response = await send(false);
    // The token may have been revoked or rotated early: ask once for another.
    if (response.status === 401) response = await send(true);
    if (!response.ok) {
      throw new ChatError(STATUS_CODES[response.status] ?? 'failed');
    }
    return response;
  }

  private async json<T>(path: string, method = 'GET'): Promise<T> {
    const response = await this.request(path, { method });
    return (await response.json()).data as T;
  }

  session(): Promise<Session> {
    return this.json<Session>('session');
  }

  async history(): Promise<ChatMessage[]> {
    const data = await this.json<{ messages: ChatMessage[] }>('messages');
    return data.messages;
  }

  /** Start a new conversation. */
  async reset(): Promise<void> {
    await this.json('reset', 'POST');
  }

  /** Send a message and yield the events of its reply stream. */
  async *send(text: string): AsyncGenerator<StreamEvent> {
    const response = await this.request('messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        throw new ChatError('network');
      }
      if (chunk.done) return;
      const taken = takeStreamEvents(
        buffer + decoder.decode(chunk.value, { stream: true }),
      );
      buffer = taken.rest;
      yield* taken.events;
    }
  }

  /** Hand a link in a reply to the embedding page instead of opening it. */
  openLink(url: string) {
    this.host.postMessage({ type: OPEN_LINK, url }, this.hostOrigin);
  }
}
