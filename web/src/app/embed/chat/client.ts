import { getBackendBaseUrl } from '@/app/infra/http/backendUrl';
import { TokenClient } from '../token-client';
import {
  ChatMessage,
  OPEN_LINK,
  Session,
  StreamEvent,
  takeStreamEvents,
} from './protocol';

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
      | 'invalid_image'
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
  422: 'invalid_image',
};

/**
 * Talks to one Business System bot as the user the embedding page signed in.
 * The chat holds no credential of its own: every token comes from that page.
 */
export class ChatClient {
  private readonly tokens: TokenClient;

  constructor(
    botUuid: string,
    private readonly host: Window,
  ) {
    this.tokens = new TokenClient(
      botUuid,
      host,
      (reason) => new ChatError(reason),
    );
  }

  close() {
    this.tokens.close();
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const response = await this.tokens.request(path, init);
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
    // Image paths are on the backend, which may not be this page's origin.
    return data.messages.map((message) =>
      message.image
        ? { ...message, image: `${getBackendBaseUrl()}${message.image}` }
        : message,
    );
  }

  /** Start a new conversation. */
  async reset(): Promise<void> {
    await this.json('reset', 'POST');
  }

  /** Send a message and yield the events of its reply stream. */
  async *send(text: string, image?: string): AsyncGenerator<StreamEvent> {
    const response = await this.request('messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(image ? { text, image } : { text }),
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
    // Links go only to the page that supplied the token.
    this.host.postMessage({ type: OPEN_LINK, url }, this.tokens.hostOrigin);
  }
}
