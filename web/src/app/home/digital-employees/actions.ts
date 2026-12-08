// Operations on a digital employee that span its bot and its processor. The
// backend has no endpoint for either pairing, so each one composes the
// existing bot and processor APIs.
import type { TFunction } from 'i18next';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Bot } from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import { getDefaultValues } from '@/app/home/components/dynamic-form/DynamicFormItemConfig';
import { groupRunnerFields } from '@/app/home/components/runner-layout/RunnerConfigLayout';
import {
  BIZSYSTEM_ADAPTER,
  type ProcessorRef,
  type Values,
  messageRoutes,
  primaryProcessor,
  retargetRoutes,
} from './model';

/** A failed bot write that still created the bot; the backend names it. */
export function createdBotUuid(error: unknown): string | null {
  const detail = error as { code?: string; data?: { uuid?: string } } | null;
  return detail?.code === 'bot_apply_failed' && detail.data?.uuid
    ? detail.data.uuid
    : null;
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
    await httpClient.updateAgent(uuid, { name });
    return uuid;
  }
  const { agent } = await httpClient.getAgent(processor.uuid);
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
      event_bindings: messageRoutes('agent', agentUuid),
    });
    return uuid;
  } catch (error) {
    if (!createdBotUuid(error)) {
      // The bot was not created, so the Agent made for it is removed; the
      // caller reports the original error either way.
      await httpClient.deleteAgent(agentUuid).catch(() => undefined);
    }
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
    if (processorCopy && !createdBotUuid(error)) {
      await httpClient.deleteAgent(processorCopy).catch(() => undefined);
    }
    throw error;
  }
}

/**
 * Deletes the bot, then its processor when asked to; the processor can only
 * be deleted once no bot routes to it. Returns whether that second step
 * failed, with its error.
 */
export async function deleteDigitalEmployee(
  botUuid: string,
  processorUuid: string | null,
): Promise<{ processorError: unknown } | null> {
  await httpClient.deleteBot(botUuid);
  if (!processorUuid) return null;
  try {
    await httpClient.deleteAgent(processorUuid);
    return null;
  } catch (error) {
    return { processorError: error };
  }
}
