// A digital employee is a Business System bot together with the processor its
// messages are routed to. Other platforms' bots whose messages go to the same
// processor are its channels; schedules and the channels' other event routes
// that lead to it are its triggers. These helpers read all of that from the
// existing bot, processor and schedule records; nothing here is stored on its
// own.
import type { TFunction } from 'i18next';
import type {
  Agent,
  AgentPlatformTool,
  Bot,
  EventBinding,
} from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import type { PipelineConfigTab } from '@/app/infra/entities/pipeline';
import type { ScheduledTask } from '@/app/infra/entities/schedule';
import { appendMessageRoutingTemplate } from '@/app/home/bots/components/bot-form/message-routing-template';

export const BIZSYSTEM_ADAPTER = 'bizsystem';
export const MESSAGE_EVENT = 'message.received';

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

/** The route that answers the bot's messages, else its first routed event. */
function primaryRoute(bot: Bot): EventBinding | undefined {
  const routes = (bot.event_bindings ?? []).filter(
    (binding) => binding.target_type !== 'discard' && binding.target_uuid,
  );
  return (
    routes.find((binding) => binding.event_pattern.startsWith('message.')) ??
    routes[0]
  );
}

/**
 * The processor that answers the bot's messages, when it is an Agent or a
 * Chat; this page edits no other kind.
 */
export function primaryProcessor(bot: Bot): ProcessorRef | null {
  const route = primaryRoute(bot);
  return route &&
    (route.target_type === 'agent' || route.target_type === 'pipeline')
    ? { uuid: route.target_uuid, kind: route.target_type }
    : null;
}

/** The kind of a primary target this page does not edit (a workflow, …). */
export function unsupportedTarget(
  bot: Bot,
): EventBinding['target_type'] | null {
  const route = primaryRoute(bot);
  return route && !primaryProcessor(bot) ? route.target_type : null;
}

/**
 * Whether a bot sends events to the processor, counted as the backend does
 * before it lets a processor be deleted (`require_processor_unbound`).
 */
export function referencesProcessorId(bot: Bot, processorUuid: string) {
  return (
    (bot.event_bindings ?? []).some(
      (binding) => binding.target_uuid === processorUuid,
    ) ||
    (bot.plugin_processors ?? []).some(
      (subscription) => subscription.processor_uuid === processorUuid,
    )
  );
}

function targetsProcessor(binding: EventBinding, processor: ProcessorRef) {
  return (
    binding.target_type === processor.kind &&
    binding.target_uuid === processor.uuid
  );
}

/** Whether some of the bot's messages go to the processor. */
export function sendsMessagesTo(bot: Bot, processor: ProcessorRef) {
  return (bot.event_bindings ?? []).some(
    (binding) =>
      binding.event_pattern === MESSAGE_EVENT &&
      targetsProcessor(binding, processor),
  );
}

/**
 * The other digital employees that use the same processor as this one, so
 * that changing its settings changes theirs too.
 */
export function sharingBots(bots: Bot[], bot: Bot): Bot[] {
  const processor = primaryProcessor(bot);
  if (!processor) return [];
  return bots.filter(
    (other) =>
      other.uuid !== bot.uuid &&
      isDigitalEmployee(other) &&
      (other.event_bindings ?? []).some((binding) =>
        targetsProcessor(binding, processor),
      ),
  );
}

/**
 * The digital employee's channels besides the business system: other
 * platforms' bots whose messages go to its processor.
 */
export function channelBots(bots: Bot[], bot: Bot): Bot[] {
  const processor = primaryProcessor(bot);
  if (!processor) return [];
  return bots.filter(
    (other) => !isDigitalEmployee(other) && sendsMessagesTo(other, processor),
  );
}

/** The routes of a channel other than messages that lead to the processor. */
export function eventTriggers(
  bot: Bot,
  processor: ProcessorRef,
): EventBinding[] {
  return (bot.event_bindings ?? []).filter(
    (binding) =>
      binding.event_pattern !== MESSAGE_EVENT &&
      targetsProcessor(binding, processor),
  );
}

/**
 * Every platform bot with events besides messages routed to the processor,
 * also one whose messages now go elsewhere: its triggers still work for this
 * processor and must show where the processor is edited.
 */
export function triggerBots(bots: Bot[], processor: ProcessorRef): Bot[] {
  return bots.filter(
    (other) =>
      !isDigitalEmployee(other) && eventTriggers(other, processor).length > 0,
  );
}

/**
 * Whether a channel also works for something besides the processor: a route
 * or plugin subscription to another target, or a schedule that runs another
 * processor through it. Such a channel is never deleted with the processor's
 * digital employee.
 */
export function servesOthers(
  bot: Bot,
  processor: ProcessorRef,
  tasks: ScheduledTask[],
) {
  return (
    (bot.event_bindings ?? []).some(
      (binding) =>
        binding.target_type !== 'discard' &&
        Boolean(binding.target_uuid) &&
        !targetsProcessor(binding, processor),
    ) ||
    (bot.plugin_processors ?? []).length > 0 ||
    tasks.some((task) => {
      const uses = scheduleUses(task);
      return (
        uses.bots.includes(bot.uuid ?? '') &&
        (task.owner_type === 'workflow' ||
          task.action_type === 'workflow' ||
          uses.processors.some(
            (target) =>
              target.kind !== processor.kind || target.uuid !== processor.uuid,
          ))
      );
    })
  );
}

/** The bot's routes without those that lead to the processor. */
export function withoutRoutesTo(
  bindings: EventBinding[],
  processor: ProcessorRef,
): EventBinding[] {
  return bindings.filter((binding) => !targetsProcessor(binding, processor));
}

/** Workflows explicitly routed to, or listening on, one of these bots. */
export function linkedWorkflowIds(bots: Bot[]) {
  return new Set(
    bots.flatMap((bot) => [
      ...(bot.event_bindings ?? []).flatMap((binding) =>
        binding.target_type === 'workflow' && binding.target_uuid
          ? [binding.target_uuid]
          : [],
      ),
      ...(bot.plugin_processors ?? []).flatMap((binding) =>
        binding.kind === 'workflow' ? [binding.processor_uuid] : [],
      ),
    ]),
  );
}

/**
 * Whether a schedule works for the digital employee: it runs its Agent, has
 * one of its channels act, or delivers through one of them.
 */
export function isEmployeeSchedule(
  task: ScheduledTask,
  processor: ProcessorRef | null,
  channelUuids: string[],
  workflows: Set<string>,
) {
  if (
    task.owner_type === 'workflow' &&
    task.owner_ref &&
    workflows.has(task.owner_ref)
  )
    return true;
  const uses = scheduleUses(task);
  return (
    uses.processors.some(
      (target) =>
        target.kind === processor?.kind && target.uuid === processor.uuid,
    ) || uses.bots.some((uuid) => channelUuids.includes(uuid))
  );
}

/** The processors a schedule runs and the bots it acts or delivers through. */
export function scheduleUses(task: ScheduledTask) {
  const spec = (task.action_spec ?? {}) as Record<string, unknown>;
  const processor = (spec.processor ?? {}) as Record<string, unknown>;
  const delivery = (spec.response_delivery ?? {}) as Record<string, unknown>;
  const ids = (...values: unknown[]) =>
    values.filter((value): value is string => typeof value === 'string');
  return {
    processors: [
      ...ids(spec.agent_uuid, processor.agent_uuid).map((uuid) => ({
        kind: 'agent' as const,
        uuid,
      })),
      ...ids(processor.pipeline_uuid).map((uuid) => ({
        kind: 'pipeline' as const,
        uuid,
      })),
    ],
    bots: ids(spec.bot_uuid, delivery.bot_uuid),
  };
}

function sameRoute(a: EventBinding, b: EventBinding) {
  const filters = (binding: EventBinding) =>
    JSON.stringify(
      (binding.filters ?? [])
        .map((filter) => [filter.field, filter.operator, filter.value])
        .sort(),
    );
  return a.event_pattern === b.event_pattern && filters(a) === filters(b);
}

/**
 * The bot's routes plus a private-chat route and an @-mention group route to
 * the processor, through the bot form's routing template and its route notes.
 */
export function withMessageRoutes(
  t: TFunction,
  bindings: EventBinding[],
  processorUuid: string,
  kind: ProcessorKind = 'agent',
): EventBinding[] {
  const target = { target_type: kind, target_uuid: processorUuid };
  const template = appendMessageRoutingTemplate([], target);
  // The template skips a route the bot already has, also a discarded one;
  // a discarded one is pointed at the Agent instead, keeping its id and policy.
  const retargeted = bindings.map((binding) =>
    binding.target_type === 'discard' &&
    template.some((route) => sameRoute(route, binding))
      ? { ...binding, ...target }
      : binding,
  );
  return appendMessageRoutingTemplate(retargeted, target, {
    person: t('bots.routeNote.templatePerson'),
    group: t('bots.routeNote.templateGroup'),
  });
}

/** The message routes `routeMessagesTo` points at a processor. */
export function movedMessageRoutes(bindings: EventBinding[]): EventBinding[] {
  return bindings.filter(
    (binding) =>
      binding.event_pattern === MESSAGE_EVENT &&
      binding.target_type !== 'discard',
  );
}

/**
 * The bot's message routes pointed at the processor and switched on, ids
 * and policies kept; a bot with none that answer gets the private and
 * @-mention group routes.
 */
export function routeMessagesTo(
  t: TFunction,
  bindings: EventBinding[],
  processor: ProcessorRef,
): EventBinding[] {
  const moved = movedMessageRoutes(bindings);
  const retargeted = bindings.map((binding) =>
    moved.includes(binding)
      ? {
          ...binding,
          target_type: processor.kind,
          target_uuid: processor.uuid,
          enabled: true,
        }
      : binding,
  );
  return retargeted.some(
    (binding) =>
      binding.event_pattern === MESSAGE_EVENT &&
      binding.target_uuid === processor.uuid,
  )
    ? retargeted
    : withMessageRoutes(t, retargeted, processor.uuid, processor.kind);
}

/** The routes with every target `from` pointed at `to`; ids and policies stay. */
export function retargetRoutes(
  bindings: EventBinding[],
  from: ProcessorRef,
  to: string,
): EventBinding[] {
  return bindings.map((binding) =>
    targetsProcessor(binding, from) ? { ...binding, target_uuid: to } : binding,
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
