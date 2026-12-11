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
      | 'grant_required'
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
  private employeeId = '';
  private readonly tokens: TokenClient;

  constructor(
    botUuid: string,
    private readonly host: Window,
  ) {
    this.tokens = new TokenClient(
      botUuid,
      host,
      (reason) => new ChatError(reason),
      () => {
        if (this.employeeId)
          void this.request('session', { method: 'GET' }).catch(() => {});
      },
    );
  }

  close() {
    this.tokens.close();
  }

  private async request(
    path: string,
    init: RequestInit,
    confirmHost = false,
  ): Promise<Response> {
    const response = await this.tokens.request(
      path,
      {
        ...init,
        headers: {
          ...init.headers,
          ...(this.employeeId
            ? { 'X-AsBot-Employee-ID': encodeURIComponent(this.employeeId) }
            : {}),
        },
      },
      confirmHost,
    );
    if (
      response.status === 409 &&
      (
        await response
          .clone()
          .json()
          .catch(() => null)
      )?.code === 'identity_changed'
    ) {
      window.location.reload();
      throw new ChatError('unauthorized');
    }
    if (!response.ok) {
      if (
        response.status === 403 &&
        (
          await response
            .clone()
            .json()
            .catch(() => null)
        )?.code === 'grant_required'
      ) {
        throw new ChatError('grant_required');
      }
      throw new ChatError(STATUS_CODES[response.status] ?? 'failed');
    }
    return response;
  }

  private async json<T>(path: string, method = 'GET'): Promise<T> {
    const response = await this.request(path, { method });
    return (await response.json()).data as T;
  }

  async session(): Promise<Session> {
    const session = await this.json<Session>('session');
    this.employeeId = session.user.id;
    return session;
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

  async personalLibraries(
    method: 'GET' | 'POST' | 'DELETE',
    token?: string,
  ): Promise<{ id: string; name: string }[]> {
    const disconnect = method === 'DELETE';
    const response = await this.request(
      disconnect ? 'personal-knowledge/disconnect' : 'personal-knowledge',
      {
        method: disconnect ? 'POST' : method,
        cache: 'no-store',
        ...(method === 'POST'
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token }),
            }
          : {}),
      },
      true,
    );
    return (await response.json()).data.libraries ?? [];
  }

  /** Send a message and yield the events of its reply stream. */
  async *send(
    text: string,
    image?: string,
    libraryId?: string,
    modelAnswer = false,
  ): AsyncGenerator<StreamEvent> {
    const response = await this.request(
      'messages',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          libraryId
            ? { text, library_id: libraryId, model_answer: modelAnswer }
            : image
              ? { text, image }
              : { text },
        ),
      },
      Boolean(libraryId),
    );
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
