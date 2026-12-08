// A digital employee is a Business System bot together with the processor its
// messages are routed to. These helpers read that pairing from the existing
// bot and processor records; nothing here is stored on its own.
import type { TFunction } from 'i18next';
import type {
  Agent,
  AgentPlatformTool,
  Bot,
  EventBinding,
} from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import type { PipelineConfigTab } from '@/app/infra/entities/pipeline';

export const BIZSYSTEM_ADAPTER = 'bizsystem';

export type Values = Record<string, unknown>;

/** Adapter settings edited on each part of the page, by field name. */
export const CONNECTION_FIELDS = [
  'jwt_public_key',
  'jwt_issuer',
  'jwt_audience',
  'user_id_claim',
  'user_name_claim',
] as const;
export const ACCESS_SETTINGS_FIELDS = ['webhook_url', ...CONNECTION_FIELDS];
export const DISPLAY_FIELDS = [
  'workbench_category',
  'starter_prompts',
  'workbench_avatar',
];
export const LIMIT_FIELDS = [
  'workbench_monthly_tokens',
  'personal_assistant',
  'assistant_monthly_tokens',
];

export type ProcessorKind = 'agent' | 'pipeline';

export interface ProcessorRef {
  uuid: string;
  kind: ProcessorKind;
}

/** The processor a digital employee's page edits, with the schema of its runner. */
export interface LoadedProcessor {
  ref: ProcessorRef;
  agent: Agent;
  /** Runner stages: the Agent metadata, or the Chat's `ai` section. */
  schema: PipelineConfigTab | null;
  platformTools: AgentPlatformTool[];
  /** A Chat whose config predates runners; only the advanced page migrates it. */
  legacy: boolean;
}

export const detailRoute = (uuid: string) =>
  `/home/digital-employees?id=${encodeURIComponent(uuid)}`;

export function isDigitalEmployee(bot: Bot) {
  return bot.adapter === BIZSYSTEM_ADAPTER;
}

/** The bot's adapter settings; members without manage rights do not get them. */
export function adapterConfigOf(bot: Bot): Values {
  return bot.adapter_config && typeof bot.adapter_config === 'object'
    ? (bot.adapter_config as Values)
    : {};
}

export function categoryOf(bot: Bot) {
  return String(adapterConfigOf(bot).workbench_category ?? '').trim();
}

export function isRestricted(bot: Bot) {
  return adapterConfigOf(bot).employee_access === 'assigned';
}

export function starterPromptsOf(config: Values): string[] {
  const prompts = config.starter_prompts;
  return Array.isArray(prompts)
    ? prompts.filter(
        (prompt): prompt is string =>
          typeof prompt === 'string' && prompt.trim() !== '',
      )
    : [];
}

/**
 * The processor that answers the bot's messages: the target of its first
 * message route to an Agent or a Chat, else of its first route to either.
 */
export function primaryProcessor(bot: Bot): ProcessorRef | null {
  const routes = (bot.event_bindings ?? []).filter(
    (binding) =>
      (binding.target_type === 'agent' || binding.target_type === 'pipeline') &&
      binding.target_uuid,
  );
  const chosen =
    routes.find((binding) => binding.event_pattern.startsWith('message.')) ??
    routes[0];
  return chosen
    ? { uuid: chosen.target_uuid, kind: chosen.target_type as ProcessorKind }
    : null;
}

/**
 * Whether a bot sends events to the processor, counted as the backend does
 * before it lets a processor be deleted (`require_processor_unbound`).
 */
export function routesTo(bot: Bot, processorUuid: string) {
  return (
    (bot.event_bindings ?? []).some(
      (binding) => binding.target_uuid === processorUuid,
    ) ||
    (bot.plugin_processors ?? []).some(
      (subscription) => subscription.processor_uuid === processorUuid,
    )
  );
}

/** The other bots that use the same processor as this one. */
export function sharingBots(bots: Bot[], bot: Bot): Bot[] {
  const processor = primaryProcessor(bot);
  if (!processor) return [];
  return bots.filter(
    (other) => other.uuid !== bot.uuid && routesTo(other, processor.uuid),
  );
}

/**
 * The two message routes a new bot gets, as the backend builds them for the
 * default Chat: private messages always, group messages when the bot is @-ed.
 */
export function messageRoutes(
  targetType: ProcessorKind,
  targetUuid: string,
): EventBinding[] {
  return [
    {
      event_pattern: 'message.received',
      target_type: targetType,
      target_uuid: targetUuid,
      filters: [{ field: 'chat_type', operator: 'eq', value: 'person' }],
      priority: 0,
      enabled: true,
      description: 'Private chat: respond directly',
      order: 0,
    },
    {
      event_pattern: 'message.received',
      target_type: targetType,
      target_uuid: targetUuid,
      filters: [
        { field: 'chat_type', operator: 'eq', value: 'group' },
        { field: 'is_at_bot', operator: 'eq', value: true },
      ],
      priority: 0,
      enabled: true,
      description: 'Group chat: respond only when the bot is @mentioned',
      order: 1,
    },
  ];
}

/** The routes with every target `from` pointed at `to`; ids and policies stay. */
export function retargetRoutes(
  bindings: EventBinding[],
  from: string,
  to: string,
): EventBinding[] {
  return bindings.map((binding) =>
    binding.target_uuid === from ? { ...binding, target_uuid: to } : binding,
  );
}

/** The most recently created digital employee, whose connection a new one reuses. */
export function latestDigitalEmployee(bots: Bot[]): Bot | undefined {
  return bots
    .filter(isDigitalEmployee)
    .sort((a, b) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
    )[0];
}

/** Names in the locale's quotation marks, joined into one phrase. */
export function quoteNames(t: TFunction, names: string[]) {
  return names
    .map((name) => t('asbot.digitalEmployees.quotedName', { name }))
    .join(t('asbot.digitalEmployees.nameSeparator'));
}

export function identityTemplate(t: TFunction, name: string) {
  return t('asbot.digitalEmployees.identityTemplate', {
    name: name.trim() || t('asbot.digitalEmployees.identityNamePlaceholder'),
  });
}

/**
 * A prompt-editor value with the identity text at the start of its system
 * message. A system message that is empty or still the runner's generic
 * default is replaced; any other text is kept after the identity.
 */
export function withIdentity(prompt: unknown, identity: string): Values[] {
  const messages = Array.isArray(prompt)
    ? (prompt as Values[]).map((message) => ({ ...message }))
    : [];
  const first = messages[0];
  if (!first || first.role !== 'system') {
    return [{ role: 'system', content: identity }, ...messages];
  }
  const current = String(first.content ?? '').trim();
  if (current.includes(identity)) return messages;
  first.content =
    !current || current === 'You are a helpful assistant.'
      ? identity
      : `${identity}\n\n${current}`;
  return messages;
}

/** The runner selected in a processor's stored config. */
export function runnerIdOf(kind: ProcessorKind, config: Values): string {
  const holder =
    kind === 'pipeline' ? (config.ai as Values | undefined) : config;
  const runner = holder?.runner as Values | undefined;
  return typeof runner?.id === 'string' ? runner.id : '';
}

export function runnerConfigOf(
  kind: ProcessorKind,
  config: Values,
  runnerId: string,
): Values {
  const holder =
    kind === 'pipeline' ? ((config.ai as Values | undefined) ?? {}) : config;
  const configs = (holder.runner_config as Values | undefined) ?? {};
  return (configs[runnerId] as Values | undefined) ?? {};
}

/** The processor config with the runner's settings replaced by `next`. */
export function withRunnerConfig(
  kind: ProcessorKind,
  config: Values,
  runnerId: string,
  next: Values,
): Values {
  if (kind === 'pipeline') {
    const ai = (config.ai as Values | undefined) ?? {};
    return {
      ...config,
      ai: {
        ...ai,
        runner_config: {
          ...((ai.runner_config as Values | undefined) ?? {}),
          [runnerId]: next,
        },
      },
    };
  }
  return {
    ...config,
    runner_config: {
      ...((config.runner_config as Values | undefined) ?? {}),
      [runnerId]: next,
    },
  };
}

/** Adapter schema fields by name, in the order given. */
export function pickFields(
  schema: IDynamicFormItemSchema[],
  names: readonly string[],
): IDynamicFormItemSchema[] {
  return names
    .map((name) => schema.find((item) => item.name === name))
    .filter((item): item is IDynamicFormItemSchema => Boolean(item))
    .map((item) => ({ ...item, id: item.id || `bizsystem.${item.name}` }));
}

/** JSON with object keys sorted, so equal settings compare equal. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Values).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : item,
  );
}

export function errorMessage(error: unknown) {
  if (error && typeof error === 'object') {
    const detail = error as { msg?: string; message?: string };
    return detail.msg || detail.message || '';
  }
  return '';
}
