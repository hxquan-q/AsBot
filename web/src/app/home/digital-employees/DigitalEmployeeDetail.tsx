import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Activity,
  KeyRound,
  Loader2,
  MessageSquareText,
  MessagesSquare,
  Sparkles,
  Users,
} from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import { useCurrentWorkspace } from '@/app/infra/http';
import type { Agent, Bot, EventBinding } from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import EntityLoadState from '@/components/EntityLoadState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useUnsavedChanges } from '@/app/home/components/assistant/unsaved-changes';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import EntityBasicInfoDialog, {
  type EntityBasicInfoValues,
} from '@/app/home/components/entity-basic-info/EntityBasicInfoDialog';
import EntityTitleEditButton from '@/app/home/components/entity-basic-info/EntityTitleEditButton';
import { showBotError } from '@/app/home/bots/bot-error';
import BotSessionMonitor from '@/app/home/bots/components/bot-session/BotSessionMonitor';
import AgentMonitoringTab from '@/app/home/agents/components/AgentMonitoringTab';
import PipelineMonitoringTab from '@/app/home/pipelines/components/monitoring-tab/PipelineMonitoringTab';
import { isCurrentPipelineConfig } from '@/app/home/pipelines/pipeline-config-safety';
import { cn } from '@/lib/utils';
import AccessTab from './AccessTab';
import ConnectionTab from './ConnectionTab';
import DigitalEmployeeMenu from './DigitalEmployeeMenu';
import EmployeeAvatar from './EmployeeAvatar';
import OrchestrationTab from './OrchestrationTab';
import { useWideScreen } from './hooks';
import {
  copyProcessor,
  createIdentityAgent,
  isApplyFailure,
  rollBack,
  showFailure,
} from './actions';
import {
  ACCESS_SETTINGS_FIELDS,
  BIZSYSTEM_ADAPTER,
  type LoadedProcessor,
  type Values,
  adapterConfigOf,
  errorMessage,
  identityTemplate,
  pickFields,
  primaryProcessor,
  retargetRoutes,
  runnerConfigOf,
  runnerIdOf,
  sharingBots,
  stableStringify,
  unsupportedTarget,
  withMessageRoutes,
  withRunnerConfig,
} from './model';

const TABS = ['orchestration', 'access', 'runs', 'sessions', 'connection'];

/** The processor's settings in the shape its update call takes. */
function processorUpdate(processor: LoadedProcessor, config: Values) {
  // A Chat's update merges config sections, so only `ai` is sent.
  return processor.ref.kind === 'pipeline'
    ? { config: { ai: config.ai as Values } }
    : { config };
}

export default function DigitalEmployeeDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const workspace = useCurrentWorkspace();
  const permissions = workspace?.permissions ?? [];
  const canManage = permissions.includes('resource.manage');
  const canView = permissions.includes('resource.view');
  const canOperate = permissions.includes('runtime.operate');
  const { refreshBots, setDetailEntityName } = useSidebarData();

  const [bot, setBot] = useState<Bot | null>(null);
  const [bots, setBots] = useState<Bot[]>([]);
  const [processors, setProcessors] = useState<Agent[]>([]);
  const [adapterSchema, setAdapterSchema] = useState<IDynamicFormItemSchema[]>(
    [],
  );
  const [processor, setProcessor] = useState<LoadedProcessor | null>(null);
  const [missingProcessor, setMissingProcessor] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  // Drafts are mirrored in refs: the settings forms read the latest value at
  // write time, before React has rendered the previous write.
  const [adapterDraft, setAdapterDraft] = useState<Values>({});
  const adapterRef = useRef<Values>({});
  const [adapterSaved, setAdapterSaved] = useState('');
  const [processorDraft, setProcessorDraft] = useState<Values | null>(null);
  const processorRef = useRef<Values | null>(null);
  const [processorSaved, setProcessorSaved] = useState('');

  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [togglingEnable, setTogglingEnable] = useState(false);
  const [basicInfoOpen, setBasicInfoOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const wide = useWideScreen();

  const requestedTab = searchParams.get('tab') || '';
  const visibleTabs = TABS.filter(
    (tab) => canView || !['access', 'runs', 'sessions'].includes(tab),
  );
  const activeTab = visibleTabs.includes(requestedTab)
    ? requestedTab
    : 'orchestration';
  const setActiveTab = useCallback(
    (tab: string) =>
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set('tab', tab);
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );

  const applyAdapterDraft = useCallback((next: Values) => {
    adapterRef.current = next;
    setAdapterDraft(next);
  }, []);
  const applyProcessorDraft = useCallback((next: Values | null) => {
    processorRef.current = next;
    setProcessorDraft(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    (async () => {
      const [botResponse, botsResponse, adapterResponse, agentsResponse] =
        await Promise.all([
          httpClient.getBot(id),
          httpClient.getBots(),
          httpClient.getAdapter(BIZSYSTEM_ADAPTER).catch(() => null),
          httpClient.getAgents(),
        ]);
      const loadedBot = botResponse.bot;
      const ref = primaryProcessor(loadedBot);
      let loaded: LoadedProcessor | null = null;
      // A route to a processor missing from the workspace's list leads to a
      // deleted one. Any failure to read a listed one is a load error.
      const listed =
        ref !== null &&
        agentsResponse.agents.some((item) => item.uuid === ref.uuid);
      const agent =
        ref && listed ? (await httpClient.getAgent(ref.uuid)).agent : null;
      if (ref && agent) {
        if (agent.kind === 'pipeline') {
          const metadata = await httpClient.getGeneralPipelineMetadata();
          loaded = {
            ref: { uuid: ref.uuid, kind: 'pipeline' },
            agent,
            schema: metadata.configs.find((tab) => tab.name === 'ai') ?? null,
            platformTools: [],
            legacy: !isCurrentPipelineConfig(agent.config),
          };
        } else {
          const metadata = await httpClient.getAgentMetadata();
          loaded = {
            ref: { uuid: ref.uuid, kind: 'agent' },
            agent,
            schema: metadata.runner_config ?? null,
            platformTools: Array.isArray(metadata.platform_tools)
              ? metadata.platform_tools
              : [],
            legacy: false,
          };
        }
      }
      if (cancelled) return;
      setBot(loadedBot);
      setBots(botsResponse.bots);
      setProcessors(agentsResponse.agents);
      setAdapterSchema(adapterResponse?.adapter.spec.config ?? []);
      setProcessor(loaded);
      setMissingProcessor(Boolean(ref && !listed));
      const adapterConfig = adapterConfigOf(loadedBot);
      applyAdapterDraft(adapterConfig);
      setAdapterSaved(stableStringify(adapterConfig));
      const config = loaded ? ((loaded.agent.config ?? {}) as Values) : null;
      applyProcessorDraft(config);
      setProcessorSaved(config ? stableStringify(config) : '');
    })().catch(() => {
      if (!cancelled) setLoadFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [id, loadAttempt, applyAdapterDraft, applyProcessorDraft]);

  useEffect(() => {
    setDetailEntityName(bot?.name ?? null);
    return () => setDetailEntityName(null);
  }, [bot?.name, setDetailEntityName]);

  const adapterDirty =
    Boolean(adapterSaved) && stableStringify(adapterDraft) !== adapterSaved;
  const processorDirty =
    processorDraft !== null &&
    stableStringify(processorDraft) !== processorSaved;
  const dirty = adapterDirty || processorDirty;
  useUnsavedChanges(dirty);

  const kind = processor?.ref.kind ?? 'agent';
  const readAdapter = useCallback(() => adapterRef.current, []);
  const writeAdapter = useCallback(
    (next: Values) => applyAdapterDraft(next),
    [applyAdapterDraft],
  );
  const readRunner = useCallback(() => {
    const config = processorRef.current;
    if (!config) return {};
    return runnerConfigOf(kind, config, runnerIdOf(kind, config));
  }, [kind]);
  const writeRunner = useCallback(
    (next: Values) => {
      const config = processorRef.current;
      if (!config) return;
      applyProcessorDraft(
        withRunnerConfig(kind, config, runnerIdOf(kind, config), next),
      );
    },
    [kind, applyProcessorDraft],
  );

  const sharers = useMemo(
    () => (bot ? sharingBots(bots, bot) : []),
    [bots, bot],
  );
  const reload = useCallback(() => {
    setLoadAttempt((value) => value + 1);
    void refreshBots();
  }, [refreshBots]);

  const save = useCallback(async (): Promise<boolean> => {
    if (saving) return false;
    if (!adapterDirty && !processorDirty) return true;
    if (
      adapterDirty &&
      !String(adapterRef.current.jwt_public_key ?? '').trim()
    ) {
      toast.error(t('asbot.digitalEmployees.keyRequired'));
      setActiveTab('connection');
      return false;
    }
    setSaving(true);
    try {
      if (processorDirty && processor && processorRef.current) {
        const config = processorRef.current;
        await httpClient.updateAgent(
          processor.ref.uuid,
          processorUpdate(processor, config),
        );
        setProcessorSaved(stableStringify(config));
      }
      if (adapterDirty) {
        const config = adapterRef.current;
        await httpClient.updateBot(id, { adapter_config: config });
        setAdapterSaved(stableStringify(config));
        setBot((current) =>
          current ? { ...current, adapter_config: config } : current,
        );
      }
      toast.success(t('asbot.digitalEmployees.saved'));
      return true;
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
      return false;
    } finally {
      setSaving(false);
    }
  }, [saving, adapterDirty, processorDirty, processor, id, t, setActiveTab]);

  async function toggleEnable(checked: boolean) {
    if (!bot) return;
    setTogglingEnable(true);
    try {
      await httpClient.updateBot(id, { enable: checked });
      setBot({ ...bot, enable: checked });
      toast.success(
        t(checked ? 'bots.enableConfirmed' : 'bots.disableConfirmed'),
      );
      void refreshBots();
    } catch (error) {
      showBotError(error, t('bots.setBotEnableError'), t);
    } finally {
      setTogglingEnable(false);
    }
  }

  async function saveBasicInfo(values: EntityBasicInfoValues) {
    try {
      await httpClient.updateBot(id, {
        name: values.name,
        description: values.description,
      });
      setBot((current) =>
        current
          ? { ...current, name: values.name, description: values.description }
          : current,
      );
      void refreshBots();
      toast.success(t('asbot.digitalEmployees.saved'));
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
      throw error;
    }
  }

  /** Saves who may use it right away, apart from the other settings. */
  async function changeAccess(access: 'all' | 'assigned') {
    const committed = { ...JSON.parse(adapterSaved), employee_access: access };
    try {
      await httpClient.updateBot(id, { adapter_config: committed });
      setAdapterSaved(stableStringify(committed));
      applyAdapterDraft({ ...adapterRef.current, employee_access: access });
      setBot((current) =>
        current ? { ...current, adapter_config: committed } : current,
      );
      toast.success(t('asbot.digitalEmployees.saved'));
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
    }
  }

  /**
   * Points this bot's routes at a processor just made for it. When the
   * backend saved the routes but could not apply them to the running bot, the
   * new processor is in use and stays; any other failure removes it.
   */
  async function rebind(
    eventBindings: EventBinding[],
    created: string,
    success: string,
  ) {
    // Routes that do not lead to it would leave the new processor unused.
    if (!eventBindings.some((binding) => binding.target_uuid === created))
      await rollBack(created, new Error('not_routed'));
    try {
      await httpClient.updateBot(id, { event_bindings: eventBindings });
      toast.success(success);
    } catch (error) {
      if (!isApplyFailure(error)) await rollBack(created, error);
      toast.warning(t('asbot.digitalEmployees.savedNotApplied'), {
        description: errorMessage(error),
      });
    }
    reload();
  }

  /**
   * Gives this digital employee its own copy of a shared processor; only this
   * bot's routes to the shared one are moved. Offered with no unsaved edits,
   * since the page reloads afterwards.
   */
  async function makeDedicated() {
    if (!bot || !processor || dirty) return;
    setBusy(true);
    try {
      const copied = await copyProcessor(processor.ref, bot.name);
      await rebind(
        retargetRoutes(bot.event_bindings ?? [], processor.ref.uuid, copied),
        copied,
        t('asbot.digitalEmployees.madeDedicated'),
      );
    } catch (error) {
      showFailure(error, t('asbot.digitalEmployees.makeDedicatedFailed'), t);
    } finally {
      setBusy(false);
    }
  }

  /** Creates an Agent for a digital employee whose routes lead nowhere. */
  async function createDedicated() {
    if (!bot || dirty) return;
    setBusy(true);
    try {
      const agentUuid = await createIdentityAgent(
        bot.name,
        bot.description ?? '',
        identityTemplate(t, bot.name),
      );
      // Routes to a deleted processor are pointed at the new Agent.
      const missing = primaryProcessor(bot)?.uuid;
      await rebind(
        missing
          ? (bot.event_bindings ?? []).map((binding) =>
              binding.target_uuid === missing
                ? { ...binding, target_type: 'agent', target_uuid: agentUuid }
                : binding,
            )
          : withMessageRoutes(t, bot.event_bindings ?? [], agentUuid),
        agentUuid,
        t('asbot.digitalEmployees.createdDedicated'),
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'no_runner')
        toast.error(t('asbot.digitalEmployees.noRunner'));
      else showFailure(error, t('asbot.digitalEmployees.createFailed'), t);
    } finally {
      setBusy(false);
    }
  }

  if (loadFailed)
    return (
      <EntityLoadState error onRetry={() => setLoadAttempt((n) => n + 1)} />
    );
  if (!bot) return <EntityLoadState />;
  // Other channels keep their own page.
  if (bot.adapter !== BIZSYSTEM_ADAPTER)
    return <Navigate to={`/home/bots?id=${encodeURIComponent(id)}`} replace />;

  const saveState = saving
    ? t('asbot.digitalEmployees.saving')
    : dirty
      ? t('asbot.digitalEmployees.unsaved')
      : t('asbot.digitalEmployees.allSaved');

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[1680px] flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <EmployeeAvatar
            botUuid={id}
            value={adapterDraft.workbench_avatar}
            size="lg"
          />
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1">
              <h1 className="truncate text-xl font-semibold">{bot.name}</h1>
              {canManage && (
                <EntityTitleEditButton onClick={() => setBasicInfoOpen(true)} />
              )}
            </div>
            <p className="truncate text-sm text-muted-foreground">
              {bot.description || t('asbot.digitalEmployees.noDescription')}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 pl-2">
            <Badge
              status={
                togglingEnable ? 'pending' : bot.enable ? 'enabled' : 'disabled'
              }
              className="gap-1.5 rounded-full"
              role="status"
            >
              {togglingEnable ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <span
                  className="size-1.5 rounded-full bg-current"
                  aria-hidden="true"
                />
              )}
              {t(
                bot.enable
                  ? 'asbot.digitalEmployees.enabled'
                  : 'asbot.digitalEmployees.disabled',
              )}
            </Badge>
            <Switch
              checked={bot.enable ?? false}
              onCheckedChange={(checked) => void toggleEnable(checked)}
              disabled={!canManage || togglingEnable}
              aria-label={t('common.enable')}
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              'text-xs text-muted-foreground',
              dirty && !saving && 'text-amber-700 dark:text-amber-400',
            )}
            role="status"
            aria-live="polite"
            data-testid="digital-employee-save-state"
          >
            {saveState}
          </span>
          {canManage && (
            <Button
              onClick={() => void save()}
              disabled={!dirty || saving || busy}
              data-testid="digital-employee-save"
            >
              {saving && <Loader2 className="animate-spin" />}
              {t('common.save')}
            </Button>
          )}
          {canManage && (
            <DigitalEmployeeMenu
              bot={bot}
              bots={bots}
              onChanged={reload}
              onDeleted={() => {
                void refreshBots();
                navigate('/home/digital-employees');
              }}
            />
          )}
        </div>
      </header>

      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="orchestration" className="gap-1.5">
              <Sparkles className="size-3.5" />
              {t('asbot.digitalEmployees.tabOrchestration')}
            </TabsTrigger>
            {canView && (
              <TabsTrigger value="access" className="gap-1.5">
                <Users className="size-3.5" />
                {t('asbot.digitalEmployees.tabAccess')}
              </TabsTrigger>
            )}
            {canView && (
              <TabsTrigger value="runs" className="gap-1.5">
                <Activity className="size-3.5" />
                {t('asbot.digitalEmployees.tabRuns')}
              </TabsTrigger>
            )}
            {canView && (
              <TabsTrigger value="sessions" className="gap-1.5">
                <MessagesSquare className="size-3.5" />
                {t('asbot.digitalEmployees.tabSessions')}
              </TabsTrigger>
            )}
            <TabsTrigger value="connection" className="gap-1.5">
              <KeyRound className="size-3.5" />
              {t('asbot.digitalEmployees.tabConnection')}
            </TabsTrigger>
          </TabsList>
          {activeTab === 'orchestration' && !wide && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewOpen(true)}
              data-testid="digital-employee-preview-toggle"
            >
              <MessageSquareText />
              {t('asbot.digitalEmployees.preview')}
            </Button>
          )}
        </div>

        <TabsContent
          value="orchestration"
          className="mt-4 flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden"
        >
          <OrchestrationTab
            bot={bot}
            adapterSchema={adapterSchema}
            adapterDraft={adapterDraft}
            readAdapter={readAdapter}
            writeAdapter={writeAdapter}
            processor={processor}
            missingProcessor={missingProcessor}
            processorDraft={processorDraft}
            readRunner={readRunner}
            writeRunner={writeRunner}
            sharers={sharers}
            processorDirty={processorDirty}
            save={save}
            canManage={canManage}
            canOperate={canOperate}
            busy={busy}
            onMakeDedicated={() => void makeDedicated()}
            onCreateDedicated={() => void createDedicated()}
            dirty={dirty}
            unsupportedTarget={unsupportedTarget(bot)}
            previewOpen={previewOpen}
            onPreviewOpenChange={setPreviewOpen}
          />
        </TabsContent>

        {canView && (
          <TabsContent
            value="access"
            className="mt-4 min-h-0 min-w-0 flex-1 overflow-y-auto"
          >
            <AccessTab
              botUuid={id}
              access={
                // Members without manage rights do not get the settings.
                bot.adapter_config
                  ? String(
                      (JSON.parse(adapterSaved || '{}') as Values)
                        .employee_access ?? 'all',
                    )
                  : undefined
              }
              canManage={canManage}
              onAccessChange={changeAccess}
            />
          </TabsContent>
        )}

        {canView && (
          <TabsContent
            value="runs"
            className="mt-4 min-h-0 min-w-0 flex-1 overflow-y-auto"
          >
            {!processor ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {t('asbot.digitalEmployees.noProcessorRuns')}
              </p>
            ) : processor.ref.kind === 'agent' ? (
              <AgentMonitoringTab
                key={processor.ref.uuid}
                agentId={processor.ref.uuid}
                platformTools={processor.platformTools}
              />
            ) : (
              <PipelineMonitoringTab
                key={processor.ref.uuid}
                pipelineId={processor.ref.uuid}
                onNavigateToMonitoring={() => navigate('/home/monitoring')}
              />
            )}
          </TabsContent>
        )}

        {canView && (
          <TabsContent value="sessions" className="mt-4 min-h-0 flex-1">
            <BotSessionMonitor botId={id} />
          </TabsContent>
        )}

        <TabsContent
          value="connection"
          className="mt-4 min-h-0 min-w-0 flex-1 overflow-y-auto"
        >
          <ConnectionTab
            bot={bot}
            fields={pickFields(adapterSchema, ACCESS_SETTINGS_FIELDS)}
            read={readAdapter}
            write={writeAdapter}
            processors={processors}
            canManage={canManage}
          />
        </TabsContent>
      </Tabs>

      <EntityBasicInfoDialog
        open={basicInfoOpen}
        onOpenChange={setBasicInfoOpen}
        values={{ name: bot.name, description: bot.description ?? '' }}
        showEmoji={false}
        onSave={saveBasicInfo}
      />
    </div>
  );
}
