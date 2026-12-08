// How a platform adapter's settings are turned into a form and how its
// connection mode (webhook or persistent) is read from them. Shared by the
// bot form and the digital employee's add-channel dialog.
import { UUID } from 'uuidjs';
import {
  DynamicFormItemConfig,
  parseDynamicFormItemType,
} from '@/app/home/components/dynamic-form/DynamicFormItemConfig';
import {
  DynamicFormItemType,
  type IDynamicFormItemSchema,
} from '@/app/infra/entities/form/dynamic';
import type { Adapter } from '@/app/infra/entities/api';
import { systemInfo } from '@/app/infra/http';
import { extractI18nObject } from '@/i18n/I18nProvider';
import type { IChooseAdapterEntity } from './ChooseEntity';

export type ConnectionMode = 'webhook' | 'persistent';

export function supportsConnectionMode(
  config: IDynamicFormItemSchema[],
  mode: ConnectionMode,
) {
  const webhookField = config.find(
    (item) =>
      item.name === 'webhook_url' ||
      item.name === '__system.webhook_url' ||
      item.type === DynamicFormItemType.WEBHOOK_URL,
  );
  if (!webhookField) return mode === 'persistent';
  if (webhookField.show_if) return true;
  return mode === 'webhook';
}

export function getSupportedConnectionModes(config: IDynamicFormItemSchema[]) {
  return (['webhook', 'persistent'] as const).filter((mode) =>
    supportsConnectionMode(config, mode),
  );
}

function conditionMatches(
  condition: NonNullable<IDynamicFormItemSchema['show_if']>,
  value: unknown,
) {
  if (condition.operator === 'eq') return value === condition.value;
  if (condition.operator === 'neq') return value !== condition.value;
  return Array.isArray(condition.value) && condition.value.includes(value);
}

/** Whether a setting's `show_if` holds for the values, defaults filled in. */
export function fieldShown(
  config: IDynamicFormItemSchema[],
  values: Record<string, unknown>,
  item: IDynamicFormItemSchema,
) {
  const condition = item.show_if;
  if (!condition) return true;
  return conditionMatches(
    condition,
    values[condition.field] ??
      config.find((other) => other.name === condition.field)?.default,
  );
}

export function applyConnectionMode(
  config: IDynamicFormItemSchema[],
  values: Record<string, unknown>,
  mode: ConnectionMode,
) {
  const webhookField = config.find(
    (item) => item.type === DynamicFormItemType.WEBHOOK_URL,
  );
  const condition = webhookField?.show_if;
  if (!condition) return values;

  const controller = config.find((item) => item.name === condition.field);
  const candidates: unknown[] = [
    controller?.default,
    ...(controller?.options?.map((option) => option.name) ?? []),
    true,
    false,
    '',
  ];
  const shouldMatch = mode === 'webhook';
  const nextValue = candidates.find(
    (candidate) =>
      candidate !== undefined &&
      conditionMatches(condition, candidate) === shouldMatch,
  );
  if (nextValue === undefined) return values;
  return { ...values, [condition.field]: nextValue };
}

export function detectConnectionMode(
  config: IDynamicFormItemSchema[],
  values: Record<string, unknown>,
): ConnectionMode {
  const webhookField = config.find(
    (item) => item.type === DynamicFormItemType.WEBHOOK_URL,
  );
  if (!webhookField) return 'persistent';
  return fieldShown(config, values, webhookField) ? 'webhook' : 'persistent';
}

/** The field that switches between the modes, which the mode picker sets. */
export function connectionModeControllers(
  config: IDynamicFormItemSchema[],
): string[] {
  if (getSupportedConnectionModes(config).length <= 1) return [];
  const webhookField = config.find(
    (item) => item.type === DynamicFormItemType.WEBHOOK_URL,
  );
  return webhookField?.show_if?.field ? [webhookField.show_if.field] : [];
}

/** The adapter's settings as dynamic form items. */
export function adapterFormItems(
  config: IDynamicFormItemSchema[],
): IDynamicFormItemSchema[] {
  return config.map(
    (item) =>
      new DynamicFormItemConfig({
        default: item.default,
        id: UUID.generate(),
        label: item.label,
        description: item.description,
        name: item.name,
        required: item.required,
        type: parseDynamicFormItemType(item.type),
        options: item.options,
        show_if: item.show_if,
        login_platform: item.login_platform,
        url: item.url,
        download_filename: item.download_filename,
        help_links: item.help_links,
        help_label: item.help_label,
      }),
  );
}

/** An adapter as the platform pickers list it. */
export function adapterEntity(adapter: Adapter): IChooseAdapterEntity {
  return {
    label: extractI18nObject(adapter.label),
    value: adapter.name,
    categories: adapter.spec.categories,
    legacy: adapter.spec.legacy,
    communityMaintained: adapter.spec.community_maintained,
  };
}

/**
 * The `__system.*` values an adapter form shows for a saved bot: its
 * callback addresses, embed title and the deployment's outbound IPs.
 */
export function adapterSystemContext({
  botUuid,
  webhookUrl,
  extraWebhookUrl,
  title,
}: {
  botUuid?: string;
  webhookUrl: string;
  extraWebhookUrl: string;
  title?: unknown;
}) {
  return {
    bot_uuid: botUuid,
    webhook_url: webhookUrl,
    onebot_ws_url: webhookUrl
      ? webhookUrl.replace(/^http/, 'ws').replace(/\/$/, '') + '/onebot/v11/ws'
      : '',
    extra_webhook_url: extraWebhookUrl,
    adapter_config: { title },
    outbound_ips: systemInfo.outbound_ips,
  };
}
