import ProactiveNotice from '@/app/home/components/proactive/ProactiveNotice';
import LoadErrorState from '@/components/LoadErrorState';
import EntityLoadState from '@/components/EntityLoadState';
import { showBotError } from '../../bot-error';
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import i18n from 'i18next';
import { IChooseAdapterEntity } from '@/app/home/bots/components/bot-form/ChooseEntity';
import { getDefaultValues } from '@/app/home/components/dynamic-form/DynamicFormItemConfig';
import { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import DynamicFormComponent from '@/app/home/components/dynamic-form/DynamicFormComponent';
import { httpClient } from '@/app/infra/http/HttpClient';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import {
  Adapter,
  Agent,
  Bot,
  EventBinding,
  MessagePolicy,
} from '@/app/infra/entities/api';
import { getAdapterDocUrl } from '@/app/infra/entities/adapter-docs';
import {
  TriangleAlert,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Route,
  Puzzle,
  Waypoints,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { MENU_CONFIG_KEY } from '@/app/home/bots/components/bot-menu/wxoa-menu-model';
import EventBindingsEditor, { type RouteDraft } from './EventBindingsEditor';
import { useSearchParams } from 'react-router-dom';
import EventRoutingHelp from './EventRoutingHelp';
import CommunityMaintainedBadge from './CommunityMaintainedBadge';
import PluginProcessorBindings from './PluginProcessorBindings';
import WorkflowListeners, { isListener } from './WorkflowListeners';
import RoutingLayer from './RoutingLayer';
import BotPluginsPanel from './BotPluginsPanel';
import BotMessagePolicyPanel from './BotMessagePolicyPanel';
import { BOT_SCOPE } from './PolicyScopeSelect';
import { normalizeRouteOverride } from './message-policy';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { CustomApiError } from '@/app/infra/entities/common';
import { NEW_BOT_COMMAND_SETTINGS } from './command-processors';
import {
  groupByCategory,
  getCategoryLabel,
} from '@/app/infra/entities/adapter-categories';
import {
  type ConnectionMode,
  adapterEntity,
  adapterFormItems,
  adapterSystemContext,
  applyConnectionMode,
  connectionModeControllers,
  detectConnectionMode,
  getSupportedConnectionModes,
  supportsConnectionMode,
} from './adapter-connection';
import AdapterGallery from './AdapterGallery';
import ConnectionModePicker from './ConnectionModePicker';
import GuidedTour, {
  GuidedTourStep,
} from '@/app/home/components/guided-tour/GuidedTour';

const getFormSchema = (t: (key: string) => string) =>
  z.object({
    name: z.string().min(1, { message: t('bots.botNameRequired') }),
    description: z.string().optional(),
    adapter: z.string().min(1, { message: t('bots.adapterRequired') }),
    adapter_config: z.record(z.string(), z.any()),
    enable: z.boolean().optional(),
    plugin_processors: z
      .array(
        z.object({
          processor_uuid: z.string(),
          enabled: z.boolean(),
          kind: z.literal('workflow').optional(),
        }),
      )
      .optional(),
    command_settings: z
      .object({
        enabled: z.boolean(),
        prefixes: z.array(z.string()),
        group_bypass_respond_rules: z.boolean().optional(),
        platform_commands: z
          .object({ enabled: z.boolean(), selected: z.array(z.string()) })
          .optional(),
        processors: z.array(
          z.object({
            processor_uuid: z.string(),
            enabled: z.boolean(),
          }),
        ),
      })
      .optional(),
    message_policy: z.any().optional(),
    event_bindings: z
      .array(
        z.object({
          id: z.string().optional(),
          event_pattern: z.string(),
          target_type: z.enum([
            'agent',
            'pipeline',
            'event_processor',
            'workflow',
            'discard',
          ]),
          target_uuid: z.string(),
          filters: z.array(z.record(z.string(), z.any())).optional(),
          priority: z.number(),
          enabled: z.boolean(),
          description: z.string().optional(),
          order: z.number().optional(),
          policy: z.any().optional(),
        }),
      )
      .optional(),
  });

// Adapter config keys edited outside the dynamic form (e.g. the WeChat
// Official Account menu tab). The dynamic form only emits declared fields, so
// keep these when it reports changes.
const EDITOR_MANAGED_CONFIG_KEYS = [MENU_CONFIG_KEY];

function preserveEditorManagedConfig(
  current: Record<string, unknown> | undefined,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const next = { ...values };
  for (const key of EDITOR_MANAGED_CONFIG_KEYS) {
    if (current && key in current && !(key in next)) next[key] = current[key];
  }
  return next;
}

export interface BotFormHandle {
  syncBasicInfo: (values: { name: string; description: string }) => void;
}

interface BotFormProps {
  initBotId?: string;
  initialBindingId?: string;
  onFormSubmit: (value: z.infer<ReturnType<typeof getFormSchema>>) => void;
  onNewBotCreated: (botId: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onAdapterLabelChange?: (label: string) => void;
  guideEnabled?: boolean;
}

const BotForm = forwardRef<BotFormHandle, BotFormProps>(function BotForm(
  {
    initBotId,
    initialBindingId,
    onFormSubmit,
    onNewBotCreated,
    onDirtyChange,
    onAdapterLabelChange,
    guideEnabled = true,
  },
  ref,
) {
  const { t } = useTranslation();
  const { refreshPipelines } = useSidebarData();
  const formSchema = getFormSchema(t);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      description: '',
      adapter: '',
      adapter_config: {},
      enable: true,
      event_bindings: [],
      plugin_processors: [],
      command_settings: NEW_BOT_COMMAND_SETTINGS,
    },
  });

  // Track whether initial data loading is complete.
  // setValue calls during init should NOT mark the form as dirty.
  const [adapterListState, setAdapterListState] = useState<
    'loading' | 'ready' | 'failed'
  >('loading');
  const formRequest = useRef<AbortController | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [initialDataLoaded, setInitialDataLoaded] = useState(false);
  const isInitializing = useRef(true);

  const [adapterNameToDynamicConfigMap, setAdapterNameToDynamicConfigMap] =
    useState(new Map<string, IDynamicFormItemSchema[]>());
  const [showDynamicForm, setShowDynamicForm] = useState<boolean>(false);
  const [adapterNameList, setAdapterNameList] = useState<
    IChooseAdapterEntity[]
  >([]);
  const [adapterDescriptionList, setAdapterDescriptionList] = useState<
    Record<string, string>
  >({});
  const [adapterHelpLinks, setAdapterHelpLinks] = useState<
    Record<string, Record<string, string>>
  >({});
  const [adapterSupportedEvents, setAdapterSupportedEvents] = useState<
    Record<string, string[]>
  >({});

  const [agentNameList, setAgentNameList] = useState<Agent[]>([]);
  const [policyScope, setPolicyScope] = useState(BOT_SCOPE);

  // `routeChat=group:<id>` (from Sessions or an execution trace) asks the
  // routing editor to pre-create a rule for that chat once the bot is loaded.
  const [searchParams, setSearchParams] = useSearchParams();
  // `section=routes|plugins|policy` opens a routing page (upgrade checks).
  const requestedSection = searchParams.get('section');
  const [routingTab, setRoutingTab] = useState(
    ['routes', 'plugins', 'policy'].includes(requestedSection ?? '')
      ? requestedSection!
      : 'routes',
  );
  useEffect(() => {
    if (['routes', 'plugins', 'policy'].includes(requestedSection ?? ''))
      setRoutingTab(requestedSection!);
  }, [requestedSection]);
  const routeChat = searchParams.get('routeChat');
  const routeTarget = searchParams.get('routeTarget');
  const routeDraft = useMemo<RouteDraft | null>(() => {
    const match = /^(group|person):(.+)$/.exec(routeChat ?? '');
    return match
      ? {
          chatType: match[1] as RouteDraft['chatType'],
          chatId: match[2],
          targetUuid: routeTarget ?? undefined,
        }
      : null;
  }, [routeChat, routeTarget]);
  const clearRouteDraft = useCallback(
    () =>
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete('routeChat');
          next.delete('routeTarget');
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );

  const [dynamicFormConfigList, setDynamicFormConfigList] = useState<
    IDynamicFormItemSchema[]
  >([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [webhookUrl, setWebhookUrl] = useState<string>('');
  const [extraWebhookUrl, setExtraWebhookUrl] = useState<string>('');
  const [connectionMode, setConnectionMode] = useState<ConnectionMode | null>(
    null,
  );

  // Watch adapter and adapter_config for filtering
  const currentAdapter = form.watch('adapter');
  const adapterLabel =
    adapterNameList.find((adapter) => adapter.value === currentAdapter)
      ?.label ?? '';
  useEffect(() => {
    onAdapterLabelChange?.(adapterLabel);
  }, [adapterLabel, onAdapterLabelChange]);
  const currentAdapterConfig = form.getValues('adapter_config');
  const embedTitle = useWatch({
    control: form.control,
    name: 'adapter_config',
    compute: (config) => config?.title,
  });
  const dynamicFormSystemContext = useMemo(
    () =>
      adapterSystemContext({
        botUuid: initBotId,
        webhookUrl,
        extraWebhookUrl,
        title: embedTitle,
      }),
    [initBotId, webhookUrl, extraWebhookUrl, embedTitle],
  );

  // Group adapters by category for the Select dropdown. Legacy adapters are
  // split out and shown in a collapsed group at the bottom so they're
  // de-emphasized but still usable for existing configurations.
  const activeAdapters = useMemo(
    () => adapterNameList.filter((a) => !a.legacy),
    [adapterNameList],
  );
  const legacyAdapters = useMemo(
    () => adapterNameList.filter((a) => a.legacy),
    [adapterNameList],
  );
  const groupedAdapters = useMemo(
    () => groupByCategory(activeAdapters),
    [activeAdapters],
  );
  const [commandCapabilities, setCommandCapabilities] = useState<
    Record<
      string,
      import('@/app/infra/entities/api').PlatformCommandCapability | undefined
    >
  >({});

  // Whether the collapsed legacy adapter group is expanded in the Select.
  const [showLegacyAdapters, setShowLegacyAdapters] = useState(false);

  // Auto-expand the legacy group when the selected adapter is itself legacy,
  // so editing an existing bot on a legacy adapter still reveals the choice.
  useEffect(() => {
    if (
      currentAdapter &&
      legacyAdapters.some((a) => a.value === currentAdapter)
    ) {
      setShowLegacyAdapters(true);
    }
  }, [currentAdapter, legacyAdapters]);

  // Notify parent when dirty state changes
  const { isDirty } = form.formState;
  const savedSubscriptions = useRef<NonNullable<Bot['plugin_processors']>>([]);
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useImperativeHandle(ref, () => ({
    syncBasicInfo(values) {
      form.reset(
        {
          ...form.getValues(),
          name: values.name,
          description: values.description,
        },
        { keepDirtyValues: true },
      );
    },
  }));

  useEffect(() => {
    const controller = new AbortController();
    formRequest.current = controller;
    void setBotFormValues(controller.signal);
    return () => controller.abort();
  }, [initBotId, loadAttempt]);

  async function setBotFormValues(signal: AbortSignal) {
    setInitialDataLoaded(false);
    setLoadFailed(false);
    isInitializing.current = true;
    try {
      const val = initBotId
        ? await getBotConfig(initBotId).catch((err) => {
            signal.throwIfAborted();
            toast.error(
              t('bots.getBotConfigError') + (err as CustomApiError).msg,
            );
            throw err;
          })
        : null;
      signal.throwIfAborted();
      await initBotFormComponent(signal, val?.adapter);
      signal.throwIfAborted();
      if (val) {
        savedSubscriptions.current = val.plugin_processors ?? [];
        // Use form.reset() to set values AND update the dirty baseline,
        // so isDirty stays false after initial load.
        form.reset({
          name: val.name,
          description: val.description,
          adapter: val.adapter,
          adapter_config: val.adapter_config,
          enable: val.enable,
          event_bindings: val.event_bindings || [],
          message_policy: val.message_policy,
          plugin_processors: val.plugin_processors || [],
          command_settings: val.command_settings || {
            enabled: true,
            prefixes: ['/'],
            processors: [],
          },
        });
        handleAdapterSelect(val.adapter, true);

        if (val.webhook_full_url) {
          setWebhookUrl(val.webhook_full_url);
        } else {
          setWebhookUrl('');
        }
        setExtraWebhookUrl(val.extra_webhook_full_url || '');
      } else {
        form.reset();
        setWebhookUrl('');
        setExtraWebhookUrl('');
      }
    } catch {
      if (!signal.aborted) setLoadFailed(true);
    } finally {
      if (!signal.aborted) {
        isInitializing.current = false;
        setInitialDataLoaded(true);
      }
    }
  }

  async function initBotFormComponent(
    signal: AbortSignal,
    existingAdapter?: string,
  ) {
    const [agentsRes, workflowsRes] = await Promise.all([
      httpClient.getAgents(),
      httpClient.getWorkflows().catch(() => ({ workflows: [] })),
    ]);
    signal.throwIfAborted();
    // Workflows are listed with the other processors so route cards can name them.
    setAgentNameList([
      ...agentsRes.agents,
      ...workflowsRes.workflows.map((workflow) => ({
        uuid: workflow.uuid,
        name: workflow.name,
        description: workflow.description ?? '',
        emoji: workflow.emoji ?? undefined,
        kind: 'workflow' as const,
      })),
    ]);

    await loadAdapters(signal, existingAdapter);
  }

  async function loadAdapters(signal: AbortSignal, existingAdapter?: string) {
    const listing = httpClient.getAdapters({ signal });
    if (existingAdapter) {
      // Either source can initialize the existing platform. Only the full list enables switching.
      const first = await Promise.any([
        listing,
        httpClient
          .getAdapter(existingAdapter, { signal })
          .then(({ adapter }) => ({ adapters: [adapter], partial: true })),
      ]);
      if (signal.aborted) return;
      if ('partial' in first) {
        applyAdapters(first.adapters);
        setAdapterListState('loading');
        void listing.then(
          ({ adapters }) => {
            if (signal.aborted) return;
            applyAdapters(adapters);
            setAdapterListState('ready');
          },
          () => {
            if (!signal.aborted) setAdapterListState('failed');
          },
        );
        return;
      }
    }
    const { adapters } = await listing;
    if (signal.aborted) return;
    applyAdapters(adapters);
    setAdapterListState('ready');
  }

  function applyAdapters(adapters: Adapter[]) {
    setCommandCapabilities(
      Object.fromEntries(
        adapters.map((item) => [item.name, item.spec.command_registration]),
      ),
    );
    setAdapterNameList(adapters.map(adapterEntity));

    setAdapterDescriptionList(
      adapters.reduce(
        (acc, item) => {
          acc[item.name] = extractI18nObject(item.description);
          return acc;
        },
        {} as Record<string, string>,
      ),
    );

    setAdapterHelpLinks(
      adapters.reduce(
        (acc, item) => {
          if (item.spec.help_links) {
            acc[item.name] = item.spec.help_links;
          }
          return acc;
        },
        {} as Record<string, Record<string, string>>,
      ),
    );

    setAdapterSupportedEvents(
      adapters.reduce(
        (acc, item) => {
          acc[item.name] = item.spec.supported_events || [];
          return acc;
        },
        {} as Record<string, string[]>,
      ),
    );

    adapters.forEach((rawAdapter) => {
      adapterNameToDynamicConfigMap.set(
        rawAdapter.name,
        adapterFormItems(rawAdapter.spec.config),
      );
    });
    setAdapterNameToDynamicConfigMap(adapterNameToDynamicConfigMap);
  }

  async function getBotConfig(botId: string): Promise<
    z.infer<typeof formSchema> & {
      webhook_full_url?: string;
      extra_webhook_full_url?: string;
    }
  > {
    return new Promise((resolve, reject) => {
      httpClient
        .getBot(botId)
        .then((res) => {
          const bot = res.bot;
          const runtimeValues = bot.adapter_runtime_values as
            Record<string, unknown> | undefined;
          resolve({
            adapter: bot.adapter,
            description: bot.description,
            name: bot.name,
            adapter_config: bot.adapter_config,
            enable: bot.enable ?? true,
            event_bindings: bot.event_bindings ?? [],
            message_policy: bot.message_policy,
            plugin_processors: bot.plugin_processors ?? [],
            command_settings: bot.command_settings,
            webhook_full_url: runtimeValues?.webhook_full_url as
              string | undefined,
            extra_webhook_full_url: runtimeValues?.extra_webhook_full_url as
              string | undefined,
          });
        })
        .catch((err) => {
          reject(err);
        });
    });
  }

  function handleAdapterSelect(adapterName: string, preserveConfig = false) {
    if (adapterName) {
      const adapterConfig = adapterNameToDynamicConfigMap.get(adapterName);
      if (adapterConfig) {
        setDynamicFormConfigList(adapterConfig);
        if (!preserveConfig) {
          const defaultValues = getDefaultValues(adapterConfig);
          const supportedModes = getSupportedConnectionModes(adapterConfig);
          const nextMode =
            supportedModes.length === 1 ? supportedModes[0] : null;
          setConnectionMode(nextMode);
          form.setValue(
            'adapter_config',
            nextMode
              ? applyConnectionMode(adapterConfig, defaultValues, nextMode)
              : defaultValues,
          );
        } else {
          setConnectionMode(
            detectConnectionMode(
              adapterConfig,
              form.getValues('adapter_config') || {},
            ),
          );
        }
      }
      setShowDynamicForm(true);
    } else {
      setConnectionMode(null);
      setShowDynamicForm(false);
    }
  }

  function selectAdapter(adapterName: string) {
    if (!form.getValues('name')?.trim()) {
      const selectedAdapter = adapterNameList.find(
        (adapter) => adapter.value === adapterName,
      );
      if (selectedAdapter) {
        form.setValue('name', selectedAdapter.label, {
          shouldDirty: true,
          shouldValidate: true,
        });
      }
    }
    form.setValue('adapter', adapterName, {
      shouldDirty: !isInitializing.current,
      shouldValidate: true,
    });
    handleAdapterSelect(adapterName, false);
  }

  function handleConnectionModeChange(mode: ConnectionMode) {
    if (!currentAdapter) return;
    const adapterConfig =
      adapterNameToDynamicConfigMap.get(currentAdapter) ?? [];
    if (!supportsConnectionMode(adapterConfig, mode)) return;
    setConnectionMode(mode);
    form.setValue(
      'adapter_config',
      applyConnectionMode(adapterConfig, currentAdapterConfig, mode),
      { shouldDirty: true },
    );
  }

  const supportedConnectionModes = useMemo(
    () =>
      currentAdapter
        ? getSupportedConnectionModes(
            adapterNameToDynamicConfigMap.get(currentAdapter) ?? [],
          )
        : [],
    [adapterNameToDynamicConfigMap, currentAdapter],
  );

  const connectionModeControllerNames = useMemo(
    () => connectionModeControllers(dynamicFormConfigList),
    [dynamicFormConfigList],
  );

  const botGuideSteps = useMemo<GuidedTourStep[]>(() => {
    const steps: GuidedTourStep[] = [];

    if (supportedConnectionModes.length > 1) {
      steps.push({
        id: 'connection',
        target: '[data-guide="bot-connection-mode"]',
        title: t('guidedTour.bot.connection.title'),
        description: t('guidedTour.bot.connection.description'),
      });
    }

    if (dynamicFormConfigList.length > 0) {
      const docsUrl = getAdapterDocUrl(
        currentAdapter ? adapterHelpLinks[currentAdapter] : undefined,
        i18n.language,
      );
      steps.push({
        id: 'parameters',
        target: '[data-guide="bot-adapter-parameters"]',
        title: t('guidedTour.bot.parameters.title'),
        description: t('guidedTour.bot.parameters.description'),
        action: docsUrl
          ? {
              href: docsUrl,
              label: t('guidedTour.bot.parameters.action'),
            }
          : undefined,
      });
    }

    steps.push({
      id: 'routing',
      target: '[data-guide="bot-routing"]',
      title: t('guidedTour.bot.routing.title'),
      description: t('guidedTour.bot.routing.description'),
    });
    steps.push({
      id: 'save',
      target: '[data-guide="bot-config-save"]',
      title: t('guidedTour.bot.save.title'),
      description: t('guidedTour.bot.save.description'),
    });
    return steps;
  }, [
    adapterHelpLinks,
    currentAdapter,
    dynamicFormConfigList,
    supportedConnectionModes.length,
    t,
  ]);

  async function createDraft() {
    if (initBotId || !currentAdapter) return;
    setIsLoading(true);
    const newBot: Bot = {
      name: form.getValues('name'),
      description: form.getValues('description') ?? '',
      adapter: currentAdapter,
      adapter_config: form.getValues('adapter_config') || {},
      enable: false,
      event_bindings: [],
      plugin_processors: [],
      command_settings:
        form.getValues('command_settings') || NEW_BOT_COMMAND_SETTINGS,
    };

    try {
      // A failed metadata refresh must not prevent creating the bot.
      const before = await httpClient.getPipelines().catch(() => null);
      const res = await httpClient.createBot(newBot);
      const [created] = await Promise.all([
        httpClient.getBot(res.uuid).catch(() => null),
        refreshPipelines(),
      ]);
      const automaticallyCreatedPipeline =
        before !== null &&
        created?.bot.event_bindings?.some(
          (binding) =>
            binding.event_pattern === 'message.received' &&
            binding.target_type === 'pipeline' &&
            !before.pipelines.some(
              (pipeline) => pipeline.uuid === binding.target_uuid,
            ),
        );
      toast.success(
        t(
          automaticallyCreatedPipeline
            ? 'bots.autoCreatedPipeline'
            : 'bots.createSuccess',
        ),
      );
      onNewBotCreated(res.uuid);
    } catch (error) {
      const err = error as CustomApiError & {
        code?: string;
        data?: { uuid?: string };
      };
      showBotError(err, t('bots.createError'), t);
      if (err.code === 'bot_apply_failed' && err.data?.uuid) {
        onNewBotCreated(err.data.uuid);
        return;
      }
      throw error;
    } finally {
      setIsLoading(false);
    }
  }

  function onDynamicFormSubmit() {
    if (!initBotId) {
      void createDraft();
      return;
    }
    setIsLoading(true);
    const nextSubscriptions = form.getValues().plugin_processors ?? [];
    const subscriptionsChanged =
      JSON.stringify(nextSubscriptions) !==
      JSON.stringify(savedSubscriptions.current);
    const updateBot: Bot & {
      expected_plugin_processors?: Bot['plugin_processors'];
    } = {
      uuid: initBotId,
      name: form.getValues().name,
      description: form.getValues().description ?? '',
      adapter: form.getValues().adapter,
      adapter_config: form.getValues().adapter_config,
      ...(initialBindingId ? {} : { enable: true }),
      event_bindings: (form.getValues().event_bindings ?? []).map((binding) =>
        binding.target_type === 'discard'
          ? binding
          : { ...binding, policy: normalizeRouteOverride(binding.policy) },
      ),
      ...(subscriptionsChanged
        ? {
            plugin_processors: nextSubscriptions,
            expected_plugin_processors: savedSubscriptions.current,
          }
        : {}),
      command_settings: form.getValues().command_settings,
      ...(form.getValues().message_policy
        ? { message_policy: form.getValues().message_policy }
        : {}),
    };
    httpClient
      .updateBot(initBotId, updateBot)
      .then(() => {
        if (subscriptionsChanged)
          savedSubscriptions.current = nextSubscriptions;
        // Reset dirty baseline to current values so isDirty becomes false
        form.reset({
          ...form.getValues(),
          ...(initialBindingId ? {} : { enable: true }),
        });
        onFormSubmit(form.getValues());
        toast.success(t('bots.saveSuccess'));
      })
      .catch((err) => {
        showBotError(err, t('bots.saveError'), t);
      })
      .finally(() => {
        setIsLoading(false);
      });
  }

  const hasProcessing =
    (form.watch('event_bindings') ?? []).some(
      (binding) =>
        binding.enabled !== false &&
        !!binding.event_pattern &&
        (binding.target_type === 'discard' ||
          agentNameList.some((agent) => agent.uuid === binding.target_uuid)),
    ) ||
    (form.watch('plugin_processors') ?? []).some(
      (processor) => processor.enabled !== false && !!processor.processor_uuid,
    );

  const routeCount = (form.watch('event_bindings') ?? []).length;
  const watchedBindings = (form.watch('event_bindings') ??
    []) as EventBinding[];
  const watchedPolicy = form.watch('message_policy') as
    MessagePolicy | undefined;
  const setBindings = (bindings: EventBinding[]) =>
    form.setValue('event_bindings', bindings, { shouldDirty: true });
  const setBotPolicy = (policy: MessagePolicy) =>
    form.setValue('message_policy', policy, { shouldDirty: true });
  const subscriptions = form.watch('plugin_processors') ?? [];
  const listenerCount = subscriptions.filter(isListener).length;
  const pluginProcessorCount = subscriptions.length - listenerCount;

  if (loadFailed)
    return (
      <EntityLoadState error onRetry={() => setLoadAttempt((n) => n + 1)} />
    );
  if (!initialDataLoaded) return <EntityLoadState />;

  return (
    <Form {...form}>
      <form
        id="bot-form"
        onSubmit={form.handleSubmit(onDynamicFormSubmit)}
        aria-busy={isLoading}
        className={cn('w-full min-w-0 max-w-full', initBotId && 'lg:h-full')}
      >
        <fieldset
          className={cn(
            'w-full min-w-0 max-w-full',
            initBotId
              ? 'grid gap-4 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[minmax(0,1fr)]'
              : 'grid items-start gap-6 lg:grid-cols-[minmax(16rem,0.7fr)_minmax(0,2fr)]',
          )}
          disabled={isLoading}
        >
          {/* Create: basic information and adapter selection */}
          {!initBotId ? (
            <>
              <Card data-guide="bot-basic" className="lg:sticky lg:top-0">
                <CardHeader>
                  <CardTitle>{t('bots.basicInfo')}</CardTitle>
                  <CardDescription>
                    {t('bots.basicInfoDescription')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('bots.botName')}
                          <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <Input {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('bots.botDescription')}</FormLabel>
                        <FormControl>
                          <Input {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>

              <AdapterGallery
                adapters={adapterNameList}
                descriptions={adapterDescriptionList}
                value={currentAdapter}
                onSelect={selectAdapter}
              />
            </>
          ) : (
            <Card
              className={cn(
                'min-w-0',
                initBotId && 'lg:min-h-0 lg:overflow-hidden',
              )}
            >
              <CardHeader>
                <CardTitle>{t('bots.adapterConfig')}</CardTitle>
                <CardDescription>
                  {t('bots.adapterConfigDescription')}
                </CardDescription>
              </CardHeader>
              <CardContent
                className={cn(
                  'min-w-0 space-y-4',
                  initBotId && 'lg:min-h-0 lg:flex-1 lg:overflow-y-auto',
                )}
              >
                <div data-guide="bot-adapter">
                  {adapterListState === 'loading' && (
                    <p
                      role="status"
                      aria-busy="true"
                      className="text-sm text-muted-foreground"
                    >
                      {t('asbot.digitalEmployees.loadingChannelOptions')}
                    </p>
                  )}
                  {adapterListState === 'failed' && (
                    <LoadErrorState
                      compact
                      title={t('asbot.digitalEmployees.channelOptionsFailed')}
                      onRetry={() =>
                        formRequest.current &&
                        loadAdapters(formRequest.current.signal)
                      }
                    />
                  )}
                  <FormField
                    control={form.control}
                    name="adapter"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('bots.platformAdapter')}
                          <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <div className="flex flex-wrap items-center gap-2">
                            <Select
                              disabled={adapterListState !== 'ready'}
                              onValueChange={(value) => {
                                selectAdapter(value);
                              }}
                              value={field.value}
                            >
                              <SelectTrigger className="w-full min-w-0 overflow-hidden sm:w-[240px]">
                                {field.value ? (
                                  <div className="flex min-w-0 items-center gap-2">
                                    <img
                                      src={httpClient.getAdapterIconURL(
                                        field.value,
                                      )}
                                      alt=""
                                      className="h-5 w-5 shrink-0 rounded"
                                    />
                                    {(() => {
                                      const selectedAdapter =
                                        adapterNameList.find(
                                          (a) => a.value === field.value,
                                        );

                                      return (
                                        <>
                                          <span className="min-w-0 truncate">
                                            {selectedAdapter?.label ??
                                              field.value}
                                          </span>
                                          {selectedAdapter?.legacy && (
                                            <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                                              {t('bots.legacyAdapterBadge')}
                                            </span>
                                          )}
                                          {selectedAdapter?.communityMaintained && (
                                            <CommunityMaintainedBadge />
                                          )}
                                        </>
                                      );
                                    })()}
                                  </div>
                                ) : (
                                  <SelectValue
                                    placeholder={t('bots.selectAdapter')}
                                  />
                                )}
                              </SelectTrigger>
                              <SelectContent className="z-[70]">
                                {groupedAdapters.map((group) => (
                                  <SelectGroup
                                    key={group.categoryId ?? 'uncategorized'}
                                  >
                                    {group.categoryId && (
                                      <SelectLabel>
                                        {getCategoryLabel(t, group.categoryId)}
                                      </SelectLabel>
                                    )}
                                    {group.items.map((item) => (
                                      <SelectItem
                                        key={`${group.categoryId ?? 'uncategorized'}:${item.value}`}
                                        value={item.value}
                                      >
                                        <div className="flex min-w-0 w-full items-center gap-2">
                                          <img
                                            src={httpClient.getAdapterIconURL(
                                              item.value,
                                            )}
                                            alt=""
                                            className="h-5 w-5 shrink-0 rounded"
                                          />
                                          <span className="min-w-0 truncate">
                                            {item.label}
                                          </span>
                                          {item.communityMaintained && (
                                            <CommunityMaintainedBadge className="ml-auto" />
                                          )}
                                        </div>
                                      </SelectItem>
                                    ))}
                                  </SelectGroup>
                                ))}
                                {legacyAdapters.length > 0 && (
                                  <>
                                    <div
                                      role="button"
                                      tabIndex={0}
                                      onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setShowLegacyAdapters((v) => !v);
                                      }}
                                      onKeyDown={(e) => {
                                        if (
                                          e.key === 'Enter' ||
                                          e.key === ' '
                                        ) {
                                          e.preventDefault();
                                          setShowLegacyAdapters((v) => !v);
                                        }
                                      }}
                                      className="flex cursor-pointer items-center gap-1 px-2 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground border-t mt-1 pt-2"
                                    >
                                      {showLegacyAdapters ? (
                                        <ChevronDown className="h-3.5 w-3.5" />
                                      ) : (
                                        <ChevronRight className="h-3.5 w-3.5" />
                                      )}
                                      {t('bots.legacyAdapters')}
                                      <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px]">
                                        {legacyAdapters.length}
                                      </span>
                                    </div>
                                    {showLegacyAdapters && (
                                      <>
                                        <p className="whitespace-pre-line px-2 pb-1 text-[11px] leading-snug text-muted-foreground">
                                          {t('bots.legacyAdaptersHint')}
                                        </p>
                                        <SelectGroup>
                                          {legacyAdapters.map((item) => (
                                            <SelectItem
                                              key={`legacy:${item.value}`}
                                              value={item.value}
                                            >
                                              <div className="flex min-w-0 w-full items-center gap-2 opacity-70">
                                                <img
                                                  src={httpClient.getAdapterIconURL(
                                                    item.value,
                                                  )}
                                                  alt=""
                                                  className="h-5 w-5 shrink-0 rounded grayscale"
                                                />
                                                <span className="min-w-0 truncate">
                                                  {item.label}
                                                </span>
                                                <span className="ml-auto shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                                                  {t('bots.legacyAdapterBadge')}
                                                </span>
                                                {item.communityMaintained && (
                                                  <CommunityMaintainedBadge />
                                                )}
                                              </div>
                                            </SelectItem>
                                          ))}
                                        </SelectGroup>
                                      </>
                                    )}
                                  </>
                                )}
                              </SelectContent>
                            </Select>
                            {currentAdapter &&
                              (() => {
                                const docUrl = getAdapterDocUrl(
                                  adapterHelpLinks[currentAdapter],
                                  i18n.language,
                                );
                                return docUrl ? (
                                  <a
                                    href={docUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline"
                                  >
                                    {t('bots.viewAdapterDocs')}
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : null;
                              })()}
                          </div>
                        </FormControl>
                        {currentAdapter &&
                          adapterDescriptionList[currentAdapter] && (
                            <FormDescription>
                              {adapterDescriptionList[currentAdapter]}
                            </FormDescription>
                          )}
                        <ProactiveNotice adapter={currentAdapter} />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {currentAdapter && supportedConnectionModes.length > 1 && (
                  <ConnectionModePicker
                    value={connectionMode}
                    supported={supportedConnectionModes}
                    onChange={handleConnectionModeChange}
                  />
                )}

                {showDynamicForm && dynamicFormConfigList.length > 0 && (
                  <div data-guide="bot-adapter-parameters">
                    <DynamicFormComponent
                      itemConfigList={dynamicFormConfigList}
                      hiddenItemNames={connectionModeControllerNames}
                      initialValues={currentAdapterConfig}
                      onSubmit={(values) => {
                        form.setValue(
                          'adapter_config',
                          preserveEditorManagedConfig(
                            form.getValues('adapter_config'),
                            values as Record<string, unknown>,
                          ),
                          { shouldDirty: !isInitializing.current },
                        );
                      }}
                      systemContext={dynamicFormSystemContext}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Card 2: Event Routing */}
          {initBotId && currentAdapter && (
            <Card
              data-guide="bot-routing"
              className={cn(
                'min-w-0',
                !hasProcessing && 'pt-0',
                initBotId && 'lg:min-h-0 lg:overflow-hidden',
              )}
            >
              {!hasProcessing && (
                <div
                  role="status"
                  className="flex shrink-0 items-start gap-2.5 rounded-t-xl border-b border-amber-200 bg-amber-50 px-6 py-3 text-sm leading-relaxed text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <TriangleAlert
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <p>{t('botSetup.warning')}</p>
                </div>
              )}
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5">
                  {t('bots.eventRouting')}
                  <EventRoutingHelp />
                </CardTitle>
                <CardDescription>
                  {t('bots.eventRoutingDescription')}
                </CardDescription>
              </CardHeader>
              <CardContent
                className={cn(
                  'min-w-0',
                  initBotId && 'lg:min-h-0 lg:flex-1 lg:overflow-y-auto',
                )}
              >
                <Tabs
                  value={routingTab}
                  onValueChange={setRoutingTab}
                  className="gap-4"
                >
                  <TabsList>
                    <TabsTrigger value="routes" className="gap-1.5">
                      <Route className="size-4" />
                      {t('bots.routingTabs.routes')}
                      {routeCount > 0 && (
                        <span className="rounded-full bg-muted-foreground/15 px-1.5 text-[11px] leading-4 tabular-nums">
                          {routeCount}
                        </span>
                      )}
                    </TabsTrigger>
                    <TabsTrigger value="plugins" className="gap-1.5">
                      <Puzzle className="size-4" />
                      {t('bots.routingTabs.plugins')}
                    </TabsTrigger>
                    <TabsTrigger value="policy" className="gap-1.5">
                      <ShieldCheck className="size-4" />
                      {t('bots.routingTabs.policy')}
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="routes" className="min-w-0">
                    <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
                      {t('bots.routingLayers.rulesDescription')}
                    </p>
                    <EventBindingsEditor
                      initialBindingId={initialBindingId}
                      form={form}
                      onAgentCreated={(agent) =>
                        setAgentNameList((items) => [
                          ...items.filter((item) => item.uuid !== agent.uuid),
                          agent,
                        ])
                      }
                      botId={initBotId}
                      routeDraft={initBotId ? routeDraft : null}
                      onRouteDraftApplied={clearRouteDraft}
                      supportedEvents={
                        adapterSupportedEvents[currentAdapter] || []
                      }
                      agentOptions={agentNameList.filter(
                        (agent) =>
                          agent.kind !== 'event_processor' &&
                          agent.kind !== 'command_processor',
                      )}
                    />
                  </TabsContent>
                  <TabsContent value="plugins" className="min-w-0">
                    <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
                      {t('bots.pluginHooks.tabDescription')}
                    </p>
                    <BotPluginsPanel
                      botId={initBotId}
                      botPolicy={watchedPolicy}
                      onBotPolicyChange={setBotPolicy}
                      bindings={watchedBindings}
                      onBindingsChange={setBindings}
                      agents={agentNameList}
                      scope={policyScope}
                      onScopeChange={setPolicyScope}
                      commandSettings={form.watch('command_settings')}
                      onCommandSettingsChange={(value) =>
                        form.setValue('command_settings', value, {
                          shouldDirty: true,
                        })
                      }
                      onAgentCreated={(agent) =>
                        setAgentNameList((items) => [
                          ...items.filter((item) => item.uuid !== agent.uuid),
                          agent,
                        ])
                      }
                      registrationCapability={
                        commandCapabilities[currentAdapter]
                      }
                      dirty={form.formState.isDirty}
                    >
                      <RoutingLayer
                        icon={Puzzle}
                        title={t('bots.routingLayers.processors')}
                        description={t('bots.pluginSubscriptions.description')}
                        count={pluginProcessorCount}
                      >
                        <PluginProcessorBindings
                          supportedEvents={
                            adapterSupportedEvents[currentAdapter] || []
                          }
                          value={subscriptions.filter(
                            (item) => !isListener(item),
                          )}
                          onChange={(value) =>
                            form.setValue(
                              'plugin_processors',
                              [...value, ...subscriptions.filter(isListener)],
                              { shouldDirty: true },
                            )
                          }
                          agents={agentNameList}
                          onCreated={(agent) =>
                            setAgentNameList((items) => [...items, agent])
                          }
                        />
                      </RoutingLayer>
                      <RoutingLayer
                        icon={Waypoints}
                        title={t('workflows.listeners.title')}
                        description={t('workflows.listeners.description')}
                        count={listenerCount}
                      >
                        <WorkflowListeners
                          value={subscriptions}
                          onChange={(value) =>
                            form.setValue('plugin_processors', value, {
                              shouldDirty: true,
                            })
                          }
                        />
                      </RoutingLayer>
                    </BotPluginsPanel>
                  </TabsContent>
                  <TabsContent value="policy" className="min-w-0">
                    <BotMessagePolicyPanel
                      botPolicy={watchedPolicy}
                      onBotPolicyChange={setBotPolicy}
                      bindings={watchedBindings}
                      onBindingsChange={setBindings}
                      agents={agentNameList}
                      scope={policyScope}
                      onScopeChange={setPolicyScope}
                      adapter={currentAdapter}
                    />
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          )}
        </fieldset>
      </form>
      <GuidedTour
        enabled={Boolean(initBotId) && guideEnabled}
        storageKey="langbot_bot_detail_guide_v1"
        steps={botGuideSteps}
        testId="bot-detail-guide"
      />
    </Form>
  );
});

export default BotForm;
