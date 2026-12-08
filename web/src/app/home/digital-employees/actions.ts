// Operations on a digital employee that span its bot and its processor. The
// backend has no endpoint for either pairing, so each one composes the
// existing bot and processor APIs.
import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import { httpClient } from '@/app/infra/http/HttpClient';
import { showBotError } from '@/app/home/bots/bot-error';
import type { Bot, EventBinding } from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import { getDefaultValues } from '@/app/home/components/dynamic-form/DynamicFormItemConfig';
import { groupRunnerFields } from '@/app/home/components/runner-layout/RunnerConfigLayout';
import {
  BIZSYSTEM_ADAPTER,
  type ProcessorRef,
  type Values,
  errorMessage,
  primaryProcessor,
  retargetRoutes,
  withMessageRoutes,
} from './model';

/**
 * A bot write the backend saved but could not apply to the running bot: the
 * bot and its routes are stored, so nothing they reference may be removed.
 */
export function isApplyFailure(error: unknown) {
  return (error as { code?: string } | null)?.code === 'bot_apply_failed';
}

/** A failed bot write that still created the bot; the backend names it. */
export function createdBotUuid(error: unknown): string | null {
  const detail = error as { data?: { uuid?: string } } | null;
  return isApplyFailure(error) && detail?.data?.uuid ? detail.data.uuid : null;
}

/**
 * A step failed (`original`) and the processor made for it could not be
 * removed either (`deleteError`), so it is left in the workspace.
 */
export class RollbackError extends Error {
  constructor(
    readonly original: unknown,
    readonly deleteError: unknown,
  ) {
    super('rollback_failed');
  }
}

/** Explanations of the failures raised here rather than by the backend. */
const FAILURE_REASONS: Record<string, string | undefined> = {
  unsupported_processor: 'asbot.digitalEmployees.unsupportedProcessor',
  not_routed: 'asbot.digitalEmployees.notRouted',
};

/** Reports a failed step, and a processor that is left over from it. */
export function showFailure(error: unknown, message: string, t: TFunction) {
  const original = error instanceof RollbackError ? error.original : error;
  const reason =
    original instanceof Error ? FAILURE_REASONS[original.message] : undefined;
  if (reason) toast.error(message, { description: t(reason) });
  else showBotError(original, message, t);
  if (error instanceof RollbackError) {
    toast.error(t('asbot.digitalEmployees.rollbackFailed'), {
      description: errorMessage(error.deleteError),
    });
  }
}

/**
 * Removes the processor made by a step that failed with `original`, then
 * rethrows that failure, or a RollbackError when the removal fails too.
 */
export async function rollBack(
  processorUuid: string,
  original: unknown,
): Promise<never> {
  try {
    await httpClient.deleteAgent(processorUuid);
  } catch (deleteError) {
    throw new RollbackError(original, deleteError);
  }
  throw original;
}

/**
 * A copy of the processor named `name`, returning its uuid. An Agent is read
 * and created again (there is no copy endpoint for Agents); a Chat uses the
 * pipeline copy endpoint and is then renamed.
 */
export async function copyProcessor(
  processor: ProcessorRef,
  name: string,
): Promise<string> {
  if (processor.kind === 'pipeline') {
    const { uuid } = await httpClient.copyPipeline(processor.uuid);
    try {
      await httpClient.updateAgent(uuid, { name });
    } catch (error) {
      // A copy that cannot be renamed would pass for the original.
      await rollBack(uuid, error);
    }
    return uuid;
  }
  const { agent } = await httpClient.getAgent(processor.uuid);
  // Copying recreates the processor as an Agent, which fits no other kind.
  if (agent.kind !== 'agent') throw new Error('unsupported_processor');
  const { uuid } = await httpClient.createAgent({
    kind: 'agent',
    name,
    description: agent.description ?? '',
    emoji: agent.emoji,
    config: agent.config,
    supported_event_patterns:
      agent.supported_event_patterns ??
      agent.capability?.supported_event_patterns,
  });
  return uuid;
}

export interface NewDigitalEmployee {
  name: string;
  description: string;
  avatar: string;
  identity: string;
  connection: Values;
}

/**
 * Creates an Agent with the workspace's default runner whose system prompt is
 * the identity. Returns its uuid.
 */
export async function createIdentityAgent(
  name: string,
  description: string,
  identity: string,
): Promise<string> {
  const metadata = await httpClient.getAgentMetadata();
  const stages = metadata.runner_config?.stages ?? [];
  const runnerField = stages
    .find((stage) => stage.name === 'runner')
    ?.config.find((item) => item.name === 'id');
  const runnerId = String(
    runnerField?.default || runnerField?.options?.[0]?.name || '',
  );
  const runnerStage = stages.find((stage) => stage.name === runnerId);
  if (!runnerId || !runnerStage) throw new Error('no_runner');
  const promptField =
    groupRunnerFields(runnerStage.config).prompt[0]?.name ?? 'prompt';

  // The backend fills the workspace default model into the empty model field.
  const { uuid } = await httpClient.createAgent({
    kind: 'agent',
    name,
    description,
    emoji: '🤖',
    config: {
      runner: { id: runnerId, 'expire-time': 0 },
      runner_config: {
        [runnerId]: {
          ...getDefaultValues(runnerStage.config),
          [promptField]: [{ role: 'system', content: identity }],
        },
      },
    },
  });
  return uuid;
}

/**
 * Creates a dedicated Agent for the identity, then a Business System bot
 * routed to it explicitly, so the backend does not bind the bot to the shared
 * default Chat. Returns the bot.
 */
export async function createDigitalEmployee(
  values: NewDigitalEmployee,
  adapterSchema: IDynamicFormItemSchema[],
  t: TFunction,
): Promise<string> {
  const agentUuid = await createIdentityAgent(
    values.name,
    values.description,
    values.identity,
  );
  try {
    const { uuid } = await httpClient.createBot({
      name: values.name,
      description: values.description,
      adapter: BIZSYSTEM_ADAPTER,
      enable: true,
      adapter_config: {
        ...getDefaultValues(adapterSchema),
        ...values.connection,
        employee_access: 'assigned',
        workbench_avatar: values.avatar,
      },
      event_bindings: withMessageRoutes(t, [], agentUuid),
    });
    return uuid;
  } catch (error) {
    // Without the bot, the Agent made for it is removed.
    if (!createdBotUuid(error)) await rollBack(agentUuid, error);
    throw error;
  }
}

/**
 * A copy of the digital employee with a copy of its processor, so the two do
 * not share settings. Role grants are not copied. Returns the new bot.
 */
export async function copyDigitalEmployee(
  botUuid: string,
  t: TFunction,
): Promise<string> {
  const { bot } = await httpClient.getBot(botUuid);
  const name = t('asbot.digitalEmployees.copyName', { name: bot.name });
  const processor = primaryProcessor(bot);
  const processorCopy = processor ? await copyProcessor(processor, name) : null;
  // The copy's routes get new ids from the backend.
  const routes = (bot.event_bindings ?? []).map((binding) => {
    const route = { ...binding };
    delete route.id;
    return route;
  });
  const copy: Bot = {
    name,
    description: bot.description ?? '',
    adapter: bot.adapter,
    adapter_config: bot.adapter_config,
    enable: bot.enable,
    event_bindings:
      processor && processorCopy
        ? retargetRoutes(routes, processor.uuid, processorCopy)
        : routes,
    plugin_processors: bot.plugin_processors,
    command_settings: bot.command_settings,
    message_policy: bot.message_policy,
  };
  try {
    return (await httpClient.createBot(copy)).uuid;
  } catch (error) {
    if (processorCopy && !createdBotUuid(error))
      await rollBack(processorCopy, error);
    throw error;
  }
}

/**
 * Deletes the channels asked for, then the bot, then its processor when asked
 * to; the processor can only be deleted once no bot routes to it. Returns
 * whether that last step failed, with its error.
 */
export async function deleteDigitalEmployee(
  botUuid: string,
  channelUuids: string[],
  processorUuid: string | null,
): Promise<{ processorError: unknown } | null> {
  for (const channel of channelUuids) await httpClient.deleteBot(channel);
  await httpClient.deleteBot(botUuid);
  if (!processorUuid) return null;
  try {
    await httpClient.deleteAgent(processorUuid);
    return null;
  } catch (error) {
    return { processorError: error };
  }
}

/**
 * Rewrites a bot's routes from the bot as saved now, so routes others added
 * meanwhile are kept. Returns false when the backend saved them but could not
 * apply them to the running bot.
 */
export async function changeRoutes(
  botUuid: string,
  change: (bindings: EventBinding[]) => EventBinding[],
): Promise<boolean> {
  const { bot } = await httpClient.getBot(botUuid);
  try {
    await httpClient.updateBot(botUuid, {
      event_bindings: change(bot.event_bindings ?? []),
    });
    return true;
  } catch (error) {
    if (isApplyFailure(error)) return false;
    throw error;
  }
}

/** Switches a bot on or off; false when saved but not applied. */
export async function setBotEnabled(
  botUuid: string,
  enable: boolean,
): Promise<boolean> {
  try {
    await httpClient.updateBot(botUuid, { enable });
    return true;
  } catch (error) {
    if (isApplyFailure(error)) return false;
    throw error;
  }
}
