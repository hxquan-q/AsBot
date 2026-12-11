import { getBackendBaseUrl } from '@/app/infra/http/backendUrl';
import { TOKEN_REPLY, TOKEN_REQUEST, tokenIsFresh } from './chat/protocol';

// How long the embedding page has to answer a token request.
const TOKEN_WAIT_MS = 10_000;

/** Why a request could not be sent at all. */
export type SendFailure = 'no_token' | 'network';

/**
 * Sends requests to one Business System bot (`/bots/<bot_uuid>/...`) as the
 * user the embedding page signed in. An embedded page holds no credential of
 * its own: every token comes from that page (see `chat/protocol.ts`).
 */
export class TokenClient {
  private token = '';
  private origin = '';
  private waiting: ((token: string) => void)[] = [];
  private readonly base: string;

  /** `fail` builds the error a request rejects with when it cannot be sent. */
  constructor(
    botUuid: string,
    private readonly host: Window,
    private readonly fail: (reason: SendFailure) => Error,
    private readonly onHostSessionUpdate?: () => void,
  ) {
    this.base = `${getBackendBaseUrl()}/bots/${botUuid}`;
    window.addEventListener('message', this.onMessage);
  }

  /** Origin of the page that supplied the token. */
  get hostOrigin(): string {
    return this.origin;
  }

  close() {
    window.removeEventListener('message', this.onMessage);
  }

  private onMessage = (event: MessageEvent) => {
    // Only the page that embeds this one may name the user.
    if (event.source !== this.host || event.data?.type !== TOKEN_REPLY) return;
    if (typeof event.data.token !== 'string') return;
    const unsolicitedUpdate =
      this.waiting.length === 0 && this.token !== event.data.token;
    this.token = event.data.token;
    this.origin = event.origin;
    this.waiting.splice(0).forEach((resolve) => resolve(this.token));
    if (unsolicitedUpdate) this.onHostSessionUpdate?.();
  };

  private freshToken(renew: boolean): Promise<string> {
    if (!renew && tokenIsFresh(this.token, Date.now() / 1000)) {
      return Promise.resolve(this.token);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((entry) => entry !== deliver);
        reject(this.fail('no_token'));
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

  /**
   * Send a request with the user's token and resolve with the response,
   * whatever its status.
   */
  async request(
    path: string,
    init: RequestInit,
    confirmHost = false,
  ): Promise<Response> {
    const send = async (renew: boolean) => {
      const token = await this.freshToken(renew);
      try {
        const headers = { ...init.headers, Authorization: `Bearer ${token}` };
        if (confirmHost) {
          // Validate the displayed employee with this exact token before sending
          // either a grant or a private question, including after a 401 retry.
          const checked = await fetch(`${this.base}/session`, {
            headers,
            cache: 'no-store',
          });
          if (!checked.ok) return checked;
        }
        return await fetch(`${this.base}/${path}`, {
          ...init,
          headers,
        });
      } catch {
        throw this.fail('network');
      }
    };
    const response = await send(confirmHost);
    // The token may have been revoked or rotated early: ask once for another.
    return response.status === 401 ? send(true) : response;
  }
}
