import { TokenClient } from '../token-client';

export interface AssistantModel {
  uuid: string;
  name: string;
}

export interface AssistantSkill {
  name: string;
  display_name: string;
  description: string;
}

export interface AssistantMcpServer {
  id: number;
  label: string;
  url: string;
  status: 'connecting' | 'connected' | 'error';
  tool_count: number;
  error: string | null;
}

export interface Assistant {
  bot_uuid: string;
  model_uuid: string;
  system_prompt: string;
  skills: string[];
  wechat: { status: 'unbound' | 'running' | 'error' | 'stopped' };
  mcp_servers: AssistantMcpServer[];
}

export interface AssistantUsage {
  /** `YYYY-MM` */
  month: string;
  used: number;
  /** 0 means no limit. */
  limit: number;
}

/** Everything the page shows; all empty when `enabled` is false. */
export interface AssistantOverview {
  enabled: boolean;
  /** Null until the employee saves the assistant for the first time. */
  assistant: Assistant | null;
  models: AssistantModel[];
  skills: AssistantSkill[];
  usage: AssistantUsage | null;
}

export interface AssistantSettings {
  model_uuid: string;
  system_prompt: string;
  skills: string[];
}

export interface WechatLogin {
  /** `none`: no login is in progress. */
  status: 'none' | 'pending' | 'waiting' | 'success' | 'error' | 'cancelled';
  /** A `data:` image URL of the QR code to scan. */
  qr_data_url: string | null;
  error: 'expired' | 'login_failed' | null;
}

export interface NewMcpServer {
  label: string;
  url: string;
  headers?: Record<string, string>;
}

/**
 * A request the page cannot complete. `code` is the backend's error code
 * (`unauthorized`, `not_assigned`, `bad_request`, ...), or `no_token`,
 * `network`, `unavailable` and `failed` when no such code came back.
 */
export class AssistantError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/**
 * Manages the signed-in employee's personal assistant under one Business
 * System bot, as the user the embedding page signed in.
 */
export class AssistantClient {
  private readonly tokens: TokenClient;

  constructor(botUuid: string, host: Window) {
    this.tokens = new TokenClient(
      botUuid,
      host,
      (reason) => new AssistantError(reason),
    );
  }

  close() {
    this.tokens.close();
  }

  private async get<T>(path: string): Promise<T> {
    return this.read<T>(await this.tokens.request(path, { method: 'GET' }));
  }

  private async post<T>(path: string, body?: unknown): Promise<T> {
    return this.read<T>(
      await this.tokens.request(
        path,
        body === undefined
          ? { method: 'POST' }
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            },
      ),
    );
  }

  private async read<T>(response: Response): Promise<T> {
    const envelope = await response.json().catch(() => null);
    if (response.ok && envelope?.code === 0) return envelope.data as T;
    if (typeof envelope?.code === 'string') {
      throw new AssistantError(envelope.code);
    }
    // Answered before the bot's adapter: the bot is missing or switched off.
    throw new AssistantError(
      [403, 404, 503].includes(response.status) ? 'unavailable' : 'failed',
    );
  }

  overview(): Promise<AssistantOverview> {
    return this.get('assistant');
  }

  /** Create the assistant, or change its model, prompt and skills. */
  async save(settings: AssistantSettings): Promise<void> {
    await this.post('assistant', settings);
  }

  /** Start binding a WeChat account; the QR code may follow in a later poll. */
  startWechatLogin(): Promise<WechatLogin> {
    return this.post('assistant/wechat/login');
  }

  wechatLogin(): Promise<WechatLogin> {
    return this.get('assistant/wechat/login');
  }

  async cancelWechatLogin(): Promise<void> {
    await this.post('assistant/wechat/cancel');
  }

  /** Forget the WeChat account; the assistant stops answering there. */
  async unbindWechat(): Promise<void> {
    await this.post('assistant/wechat/unbind');
  }

  async addMcpServer(server: NewMcpServer): Promise<void> {
    await this.post('assistant/mcp', server);
  }

  async deleteMcpServer(id: number): Promise<void> {
    await this.post('assistant/mcp/delete', { id });
  }
}
