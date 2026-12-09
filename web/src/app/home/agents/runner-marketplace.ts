import type { TFunction } from 'i18next';
import { httpClient } from '@/app/infra/http/HttpClient';
import { getCloudServiceClient, systemInfo } from '@/app/infra/http';
import { getActiveWorkspaceUuid } from '@/app/infra/http/workspaceContext';
import type { IDynamicFormItemOption } from '@/app/infra/entities/form/dynamic';
import type { PipelineConfigTab } from '@/app/infra/entities/pipeline';
import {
  bundledPluginAsCatalogEntry,
  installableVersion,
  supportsRunnerUsage,
  type PluginV4,
  type RunnerUsage,
} from '@/app/infra/entities/plugin';
import type {
  AsyncTask,
  CommandProcessorDescriptor,
  RunnerDescriptor,
} from '@/app/infra/entities/api';
import type { I18nObject } from '@/app/infra/entities/common';

export const CREATE_RUNNER_SCOPE = 'processor-create-agent';
export const RUNNER_COMPONENT_FILTER = 'Runner';
export const COMMAND_COMPONENT_FILTER = 'Command';

/** Catalog usage: Runner usages plus plugins that provide Command components. */
export type CatalogUsage = RunnerUsage | 'command';

const RUNNER_CATALOG_PAGE_SIZE = 100;
const RUNNER_INSTALL_TIMEOUT_MS = 120_000;
const RUNNER_REGISTRATION_TIMEOUT_MS = 60_000;
const RUNNER_INSTALL_INTENT_KEY_PREFIX = 'langbot-runner-install';
const RUNNER_INSTALL_INTENT_EVENT = 'langbot-runner-install-change';

export type RunnerMarketplaceErrorCode =
  | 'version-unavailable'
  | 'install-timeout'
  | 'registration-timeout'
  | 'pending-install';

export class RunnerMarketplaceError extends Error {
  constructor(public readonly code: RunnerMarketplaceErrorCode) {
    super(code);
    this.name = 'RunnerMarketplaceError';
  }
}

export interface RunnerCatalog {
  marketplaceRunners: PluginV4[];
  installedPluginIds: string[];
  installedPluginDescriptions: Record<string, I18nObject>;
  installedPluginLabels: Record<string, I18nObject>;
}

export interface InstalledRunner {
  configTab: PipelineConfigTab;
  runner: IDynamicFormItemOption;
}

export interface PendingRunnerInstall {
  taskId: number;
  pluginId: string;
  pluginAuthor: string;
  pluginName: string;
  pluginLabel: string;
  scope: string;
  startedAt: number;
  submissionId?: string;
  workspaceUuid?: string;
  registrationDelayed?: boolean;
  autoConfirmPermissions?: boolean;
}

export type RunnerInstallIntent =
  | PendingRunnerInstall
  | (Omit<PendingRunnerInstall, 'taskId'> & { taskId: null });

// Only a live page can still receive the POST response. A reloaded page reads the saved intent.
const awaitingInstallResponse = new Map<string, string>();
export function isAwaitingInstallResponse(
  scope: string,
  submissionId?: string,
) {
  return (
    submissionId != null &&
    awaitingInstallResponse.get(installIntentStorageKey(scope)) === submissionId
  );
}

interface InstallRunnerOptions {
  scope: string;
  autoConfirmPermissions?: boolean;
  onTaskCreated?: (taskId: number) => void;
  onProgress?: (task: AsyncTask) => void;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const value = error as { msg?: string; message?: string };
    return value.msg || value.message || '';
  }
  return typeof error === 'string' ? error : '';
}

export function runnerInstallErrorMessage(
  error: unknown,
  t: TFunction,
  usage: CatalogUsage = 'agent',
) {
  // Command plugins are not Runners; keep their install errors free of Runner wording.
  const scope =
    usage === 'command' ? 'agents.commandProcessor' : 'wizard.aiEngine';
  if (error instanceof RunnerMarketplaceError) {
    if (error.code === 'pending-install')
      return t('agents.runnerSubmissionPending');
    if (error.code === 'version-unavailable') {
      return t('wizard.aiEngine.versionUnavailable');
    }
    if (error.code === 'install-timeout') {
      return t(`${scope}.installTimeout`);
    }
    return t(`${scope}.registrationTimeout`);
  }
  return getErrorMessage(error) || t(`${scope}.installFailed`);
}

export function marketplacePluginId(plugin: Pick<PluginV4, 'author' | 'name'>) {
  return `${plugin.author}/${plugin.name}`;
}

export function runnerPluginPrefix(plugin: Pick<PluginV4, 'author' | 'name'>) {
  return `plugin:${plugin.author}/${plugin.name}/`;
}

function installIntentStorageKey(
  scope: string,
  workspaceUuid = getActiveWorkspaceUuid(),
) {
  return `${RUNNER_INSTALL_INTENT_KEY_PREFIX}:${workspaceUuid || 'default'}:${scope}`;
}

function emitInstallIntentChange(scope: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(RUNNER_INSTALL_INTENT_EVENT, { detail: { scope } }),
  );
}

export function readRunnerInstallIntent(
  scope: string,
  workspaceUuid = getActiveWorkspaceUuid(),
): RunnerInstallIntent | null {
  if (typeof window === 'undefined') return null;
  const key = installIntentStorageKey(scope, workspaceUuid);
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<RunnerInstallIntent>;
    if (
      value.scope !== scope ||
      (typeof value.taskId !== 'number' &&
        !(
          value.taskId === null &&
          scope === CREATE_RUNNER_SCOPE &&
          typeof value.submissionId === 'string'
        )) ||
      typeof value.pluginId !== 'string' ||
      typeof value.pluginAuthor !== 'string' ||
      typeof value.pluginName !== 'string' ||
      typeof value.pluginLabel !== 'string' ||
      typeof value.startedAt !== 'number'
    ) {
      sessionStorage.removeItem(key);
      return null;
    }
    // The workspace-scoped key also binds records written before workspaceUuid was stored.
    return {
      ...value,
      workspaceUuid: workspaceUuid ?? undefined,
    } as RunnerInstallIntent;
  } catch {
    return null;
  }
}

export function readPendingRunnerInstall(
  scope: string,
): PendingRunnerInstall | null {
  const intent = readRunnerInstallIntent(scope);
  return intent && intent.taskId !== null ? intent : null;
}

function writePendingRunnerInstall(
  intent: RunnerInstallIntent,
  key = installIntentStorageKey(intent.scope),
) {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(key, JSON.stringify(intent));
  emitInstallIntentChange(intent.scope);
}

export function clearPendingRunnerInstall(
  scope: string,
  taskId?: number | null,
  submissionId?: string,
) {
  if (typeof window === 'undefined') return;
  const current = readRunnerInstallIntent(scope);
  if (taskId !== undefined && current?.taskId !== taskId) return;
  if (submissionId !== undefined && current?.submissionId !== submissionId)
    return;
  sessionStorage.removeItem(installIntentStorageKey(scope));
  emitInstallIntentChange(scope);
}

export function subscribePendingRunnerInstall(
  scope: string,
  listener: () => void,
) {
  if (typeof window === 'undefined') return () => undefined;
  const handleChange = (event: Event) => {
    const detail = (event as CustomEvent<{ scope?: string }>).detail;
    if (detail?.scope === scope) listener();
  };
  const handleStorage = (event: StorageEvent) => {
    if (
      event.storageArea === sessionStorage &&
      event.key === installIntentStorageKey(scope)
    )
      listener();
  };
  window.addEventListener(RUNNER_INSTALL_INTENT_EVENT, handleChange);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(RUNNER_INSTALL_INTENT_EVENT, handleChange);
    window.removeEventListener('storage', handleStorage);
  };
}

export async function loadRunnerCatalog(
  usage: CatalogUsage,
): Promise<RunnerCatalog> {
  // AsBot: without the upstream marketplace the bundled plugins are offered.
  if (!systemInfo.enable_marketplace) {
    const [bundledResult, installedResult] = await Promise.all([
      httpClient.getBundledPlugins(),
      httpClient.getPlugins().catch(() => ({ plugins: [] })),
    ]);
    return installedCatalog(
      bundledResult.plugins
        .map(bundledPluginAsCatalogEntry)
        .filter((plugin) => matchesCatalogUsage(plugin, usage)),
      installedResult,
    );
  }
  const cloudClient = await getCloudServiceClient();
  const componentFilter =
    usage === 'command' ? COMMAND_COMPONENT_FILTER : RUNNER_COMPONENT_FILTER;
  const runnerUsage = usage === 'command' ? undefined : usage;
  const [firstSearchResult, recommendationResult, installedResult] =
    await Promise.all([
      cloudClient.searchMarketplaceExtensions({
        query: '',
        page: 1,
        page_size: RUNNER_CATALOG_PAGE_SIZE,
        type_filter: 'plugin',
        component_filter: componentFilter,
        runner_usage: runnerUsage,
      }),
      cloudClient.getRecommendationLists().catch(() => ({ lists: [] })),
      httpClient.getPlugins().catch(() => ({ plugins: [] })),
    ]);

  const remainingPageCount = Math.max(
    0,
    Math.ceil((firstSearchResult.total || 0) / RUNNER_CATALOG_PAGE_SIZE) - 1,
  );
  const remainingResults = await Promise.all(
    Array.from({ length: remainingPageCount }, (_, index) =>
      cloudClient.searchMarketplaceExtensions({
        query: '',
        page: index + 2,
        page_size: RUNNER_CATALOG_PAGE_SIZE,
        type_filter: 'plugin',
        component_filter: componentFilter,
        runner_usage: runnerUsage,
      }),
    ),
  );
  const catalogPlugins = [
    ...(firstSearchResult.plugins || []),
    ...remainingResults.flatMap((result) => result.plugins || []),
  ];

  const recommendationOrder = new Map<string, number>();
  let nextOrder = 0;
  for (const list of recommendationResult.lists || []) {
    for (const plugin of list.plugins || []) {
      if (!plugin.components?.[componentFilter]) continue;
      const id = marketplacePluginId(plugin);
      if (!recommendationOrder.has(id)) {
        recommendationOrder.set(id, nextOrder);
        nextOrder += 1;
      }
    }
  }

  const marketplaceRunners = catalogPlugins
    .filter((plugin) => matchesCatalogUsage(plugin, usage))
    .sort((left, right) => {
      const leftOrder = recommendationOrder.get(marketplacePluginId(left));
      const rightOrder = recommendationOrder.get(marketplacePluginId(right));
      if (leftOrder !== undefined && rightOrder !== undefined) {
        return leftOrder - rightOrder;
      }
      if (leftOrder !== undefined) return -1;
      if (rightOrder !== undefined) return 1;
      return right.install_count - left.install_count;
    });

  return installedCatalog(marketplaceRunners, installedResult);
}

function matchesCatalogUsage(plugin: PluginV4, usage: CatalogUsage) {
  return usage === 'command'
    ? Boolean(plugin.components?.[COMMAND_COMPONENT_FILTER])
    : supportsRunnerUsage(plugin, usage);
}

function installedCatalog(
  marketplaceRunners: PluginV4[],
  installedResult: Awaited<ReturnType<typeof httpClient.getPlugins>>,
): RunnerCatalog {
  const installedPluginDescriptions: Record<string, I18nObject> = {};
  const installedPluginLabels: Record<string, I18nObject> = {};
  const installedPluginIds = installedResult.plugins.map((plugin) => {
    const metadata = plugin.manifest.manifest.metadata;
    const pluginId = `${metadata.author ?? ''}/${metadata.name}`;
    if (metadata.description) {
      installedPluginDescriptions[pluginId] = metadata.description;
    }
    if (metadata.label) {
      installedPluginLabels[pluginId] = metadata.label;
    }
    return pluginId;
  });

  return {
    marketplaceRunners,
    installedPluginIds,
    installedPluginDescriptions,
    installedPluginLabels,
  };
}

export async function installMarketplaceRunner(
  plugin: PluginV4,
  options: InstallRunnerOptions,
): Promise<InstalledRunner> {
  const pending = await startRunnerInstall(plugin, options);
  return finishRunnerInstall(pending, options.onProgress);
}

async function startRunnerInstall(
  plugin: PluginV4,
  options: InstallRunnerOptions,
): Promise<PendingRunnerInstall> {
  const version = installableVersion(plugin);
  if (!version) {
    throw new RunnerMarketplaceError('version-unavailable');
  }

  const trackSubmission = options.scope === CREATE_RUNNER_SCOPE;
  const submissionId = trackSubmission
    ? crypto.getRandomValues(new Uint32Array(4)).join('-')
    : undefined;
  const workspaceUuid = getActiveWorkspaceUuid();
  const descriptor = {
    workspaceUuid: trackSubmission ? (workspaceUuid ?? undefined) : undefined,
    submissionId,
    pluginId: marketplacePluginId(plugin),
    pluginAuthor: plugin.author,
    pluginName: plugin.name,
    pluginLabel: extractPluginLabel(plugin),
    scope: options.scope,
    startedAt: Date.now(),
    autoConfirmPermissions: options.autoConfirmPermissions,
  };
  const key = installIntentStorageKey(options.scope);
  const requestConfig =
    trackSubmission && workspaceUuid ? { workspaceUuid } : undefined;
  if (submissionId) {
    if (readRunnerInstallIntent(options.scope))
      throw new RunnerMarketplaceError('pending-install');
    awaitingInstallResponse.set(key, submissionId);
  }
  try {
    if (trackSubmission)
      writePendingRunnerInstall({ ...descriptor, taskId: null }, key);
    const { task_id: taskId } = plugin.bundled
      ? await httpClient.installBundledPlugin(
          plugin.author,
          plugin.name,
          options.autoConfirmPermissions,
          requestConfig,
        )
      : await httpClient.installPluginFromMarketplace(
          plugin.author,
          plugin.name,
          version,
          options.autoConfirmPermissions,
          requestConfig,
        );
    if (
      trackSubmission &&
      readRunnerInstallIntent(options.scope, workspaceUuid)?.submissionId !==
        submissionId
    )
      throw new DOMException('Install tracking changed', 'AbortError');
    if (trackSubmission && (!Number.isSafeInteger(taskId) || taskId < 0))
      throw new RunnerMarketplaceError('pending-install');
    const pending = { ...descriptor, taskId };
    writePendingRunnerInstall(pending, key);
    if (trackSubmission && workspaceUuid !== getActiveWorkspaceUuid()) {
      throw new DOMException('Workspace changed', 'AbortError');
    }
    options.onTaskCreated?.(taskId);
    return pending;
  } catch (error) {
    // A client rejection is definitive. A disconnect or gateway failure may follow acceptance.
    if (
      trackSubmission &&
      error &&
      typeof error === 'object' &&
      'httpStatus' in error &&
      typeof error.httpStatus === 'number' &&
      error.httpStatus >= 400 &&
      error.httpStatus < 500 &&
      error.httpStatus !== 408 &&
      error.httpStatus !== 499 &&
      readRunnerInstallIntent(options.scope, workspaceUuid)?.submissionId ===
        submissionId
    ) {
      sessionStorage.removeItem(key);
    }
    if (trackSubmission && workspaceUuid !== getActiveWorkspaceUuid())
      throw new DOMException('Workspace changed', 'AbortError');
    throw error;
  } finally {
    if (submissionId && awaitingInstallResponse.get(key) === submissionId) {
      awaitingInstallResponse.delete(key);
      emitInstallIntentChange(options.scope);
    }
  }
}

function extractPluginLabel(plugin: PluginV4) {
  const label = plugin.label;
  if (typeof label === 'string') return label || plugin.name;
  if (label && typeof label === 'object') {
    const localized = Object.values(label).find(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    if (localized) return localized;
  }
  return plugin.name;
}

function checkInstallWorkspace(
  pending: Pick<PendingRunnerInstall, 'workspaceUuid'>,
) {
  if (
    pending.workspaceUuid &&
    pending.workspaceUuid !== getActiveWorkspaceUuid()
  ) {
    throw new DOMException('Workspace changed', 'AbortError');
  }
}

async function finishRunnerInstall(
  pending: PendingRunnerInstall,
  onProgress?: (task: AsyncTask) => void,
  signal?: AbortSignal,
): Promise<InstalledRunner> {
  try {
    await waitForRunnerInstall(pending, onProgress, signal);
  } catch (error) {
    signal?.throwIfAborted();
    checkInstallWorkspace(pending);
    if (
      !error ||
      typeof error !== 'object' ||
      !('code' in error) ||
      error.code !== 404
    )
      throw error;
    // Task history can expire independently of plugin registration.
    const registered = await lookupRegisteredRunner(pending, signal);
    signal?.throwIfAborted();
    checkInstallWorkspace(pending);
    clearPendingRunnerInstall(pending.scope, pending.taskId);
    if (registered) return registered;
    throw error;
  }
  try {
    return await waitForRunnerRegistration(pending, signal);
  } catch (error) {
    signal?.throwIfAborted();
    checkInstallWorkspace(pending);
    const current = readPendingRunnerInstall(pending.scope);
    if (
      pending.scope === CREATE_RUNNER_SCOPE &&
      current?.taskId === pending.taskId &&
      current.startedAt === pending.startedAt
    ) {
      // The install task succeeded; subsequent retries only need the registry.
      writePendingRunnerInstall({ ...pending, registrationDelayed: true });
    } else if (
      error instanceof RunnerMarketplaceError &&
      error.code === 'registration-timeout'
    ) {
      clearPendingRunnerInstall(pending.scope, pending.taskId);
    }
    throw error;
  }
}

async function waitForRunnerInstall(
  pending: PendingRunnerInstall,
  onProgress?: (task: AsyncTask) => void,
  signal?: AbortSignal,
) {
  // A refreshed page receives a fresh observation window. The backend task is
  // authoritative; `startedAt` is display metadata, not a reason to abandon a
  // still-running installation immediately after recovery.
  const installDeadline = Date.now() + RUNNER_INSTALL_TIMEOUT_MS;
  let installCompleted = false;
  while (true) {
    signal?.throwIfAborted();
    checkInstallWorkspace(pending);
    const task = await httpClient.getAsyncTask(pending.taskId, {
      signal,
      workspaceUuid: pending.workspaceUuid,
    });
    signal?.throwIfAborted();
    checkInstallWorkspace(pending);
    onProgress?.(task);
    if (task.runtime.done) {
      if (task.runtime.exception) {
        clearPendingRunnerInstall(pending.scope, pending.taskId);
        throw new Error(task.runtime.exception);
      }
      installCompleted = true;
      break;
    }
    if (Date.now() >= installDeadline) break;
    await wait(1000);
  }
  if (!installCompleted) {
    throw new RunnerMarketplaceError('install-timeout');
  }
}

export async function lookupRegisteredRunner(
  pending: Pick<
    RunnerInstallIntent,
    'pluginAuthor' | 'pluginName' | 'workspaceUuid'
  >,
  signal?: AbortSignal,
): Promise<InstalledRunner | null> {
  const prefix = runnerPluginPrefix({
    author: pending.pluginAuthor,
    name: pending.pluginName,
  });
  checkInstallWorkspace(pending);
  const metadata = await httpClient.getGeneralPipelineMetadata({
    signal,
    workspaceUuid: pending.workspaceUuid,
  });
  checkInstallWorkspace(pending);
  const configTab = metadata.configs.find((config) => config.name === 'ai');
  const runnerStage = configTab?.stages.find(
    (stage) => stage.name === 'runner',
  );
  const runnerOptions =
    runnerStage?.config.find((item) => item.name === 'id')?.options ?? [];
  const pluginRunnerOptions = runnerOptions.filter((option) =>
    option.name.startsWith(prefix),
  );
  const runner =
    pluginRunnerOptions.find((option) => option.name.endsWith('/default')) ??
    pluginRunnerOptions[0];

  return configTab && runner ? { configTab, runner } : null;
}

async function waitForRunnerRegistration(
  pending: PendingRunnerInstall,
  signal?: AbortSignal,
): Promise<InstalledRunner> {
  const registrationDeadline = Date.now() + RUNNER_REGISTRATION_TIMEOUT_MS;
  while (Date.now() < registrationDeadline) {
    signal?.throwIfAborted();
    const registered = await lookupRegisteredRunner(pending, signal);
    signal?.throwIfAborted();
    if (registered) {
      clearPendingRunnerInstall(pending.scope, pending.taskId);
      return registered;
    }
    await wait(1000);
  }

  signal?.throwIfAborted();
  throw new RunnerMarketplaceError('registration-timeout');
}

export async function resumePendingRunnerInstall(
  scope: string,
  onProgress?: (task: AsyncTask) => void,
  signal?: AbortSignal,
): Promise<InstalledRunner | null> {
  const pending = readPendingRunnerInstall(scope);
  if (!pending) return null;
  return finishRunnerInstall(pending, onProgress, signal);
}

export async function installMarketplaceEventProcessor(
  plugin: PluginV4,
  options: InstallRunnerOptions,
): Promise<RunnerDescriptor> {
  const pending = await startRunnerInstall(plugin, options);
  return finishEventProcessorInstall(pending, options.onProgress);
}

export async function resumePendingEventProcessorInstall(
  scope: string,
): Promise<RunnerDescriptor | null> {
  const pending = readPendingRunnerInstall(scope);
  return pending ? finishEventProcessorInstall(pending) : null;
}

async function finishEventProcessorInstall(
  pending: PendingRunnerInstall,
  onProgress?: (task: AsyncTask) => void,
): Promise<RunnerDescriptor> {
  await waitForRunnerInstall(pending, onProgress);
  const deadline = Date.now() + RUNNER_REGISTRATION_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const metadata = await httpClient.getAgentMetadata();
    // Only the event registry is authoritative; Agent-only Runners are invalid.
    const candidates = (metadata.event_processors ?? []).filter(
      (component) =>
        component.plugin_author === pending.pluginAuthor &&
        component.plugin_name === pending.pluginName,
    );
    const component =
      candidates.find((component) => component.id.endsWith('/default')) ??
      candidates[0];
    if (component) {
      clearPendingRunnerInstall(pending.scope, pending.taskId);
      return component;
    }
    await wait(1000);
  }
  clearPendingRunnerInstall(pending.scope, pending.taskId);
  throw new RunnerMarketplaceError('registration-timeout');
}

export async function installMarketplaceCommandProcessor(
  plugin: PluginV4,
  options: InstallRunnerOptions,
): Promise<CommandProcessorDescriptor> {
  const pending = await startRunnerInstall(plugin, options);
  return finishCommandProcessorInstall(pending, options.onProgress);
}

export async function resumePendingCommandProcessorInstall(
  scope: string,
): Promise<CommandProcessorDescriptor | null> {
  const pending = readPendingRunnerInstall(scope);
  return pending ? finishCommandProcessorInstall(pending) : null;
}

async function finishCommandProcessorInstall(
  pending: PendingRunnerInstall,
  onProgress?: (task: AsyncTask) => void,
): Promise<CommandProcessorDescriptor> {
  await waitForRunnerInstall(pending, onProgress);
  const deadline = Date.now() + RUNNER_REGISTRATION_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const metadata = await httpClient.getAgentMetadata();
    // Commands are usable once the Host lists the plugin's Command components.
    const component = (metadata.command_processors ?? []).find(
      (item) => item.plugin_id === pending.pluginId,
    );
    if (component) {
      clearPendingRunnerInstall(pending.scope, pending.taskId);
      return component;
    }
    await wait(1000);
  }
  clearPendingRunnerInstall(pending.scope, pending.taskId);
  throw new RunnerMarketplaceError('registration-timeout');
}

/** Component kinds a bot enables per plugin: commands and chat event hooks. */
export const BOT_PLUGIN_COMPONENT_FILTERS = ['Command', 'EventListener'];

async function searchAllMarketplacePlugins(
  componentFilter: string,
): Promise<PluginV4[]> {
  if (!systemInfo.enable_marketplace) return [];
  const cloudClient = await getCloudServiceClient();
  const search = (page: number) =>
    cloudClient.searchMarketplaceExtensions({
      query: '',
      page,
      page_size: RUNNER_CATALOG_PAGE_SIZE,
      type_filter: 'plugin',
      component_filter: componentFilter,
    });
  const first = await search(1);
  const pageCount = Math.ceil((first.total || 0) / RUNNER_CATALOG_PAGE_SIZE);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) =>
      search(index + 2),
    ),
  );
  return [first, ...rest].flatMap((result) => result.plugins || []);
}

/**
 * Marketplace plugins that provide commands or chat event hooks, most
 * installed first.
 */
export async function loadBotPluginCatalog(): Promise<PluginV4[]> {
  const results = await Promise.all(
    BOT_PLUGIN_COMPONENT_FILTERS.map(searchAllMarketplacePlugins),
  );
  const byId = new Map<string, PluginV4>();
  for (const plugin of results.flat()) {
    if (!BOT_PLUGIN_COMPONENT_FILTERS.some((kind) => plugin.components?.[kind]))
      continue;
    byId.set(marketplacePluginId(plugin), plugin);
  }
  return [...byId.values()].sort(
    (left, right) => right.install_count - left.install_count,
  );
}

/**
 * Install a marketplace plugin and wait until it is running, so its commands
 * and hooks are registered when the caller enables it.
 */
export async function installMarketplaceBotPlugin(
  plugin: PluginV4,
  options: InstallRunnerOptions,
): Promise<void> {
  const pending = await startRunnerInstall(plugin, options);
  await waitForRunnerInstall(pending, options.onProgress);
  const deadline = Date.now() + RUNNER_REGISTRATION_TIMEOUT_MS;
  try {
    while (Date.now() < deadline) {
      try {
        const { plugin: installed } = await httpClient.getPlugin(
          pending.pluginAuthor,
          pending.pluginName,
        );
        if (installed.status === 'initialized') return;
      } catch {
        // Restarting after install; keep polling.
      }
      await wait(1000);
    }
    throw new RunnerMarketplaceError('registration-timeout');
  } finally {
    clearPendingRunnerInstall(pending.scope, pending.taskId);
  }
}
