import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  ArrowLeft,
  AlertTriangle,
  Cable,
  Copy,
  Info,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import { useCurrentWorkspace } from '@/app/infra/http';
import type {
  Adapter,
  Agent,
  Bot,
  EventBinding,
} from '@/app/infra/entities/api';
import LoadErrorState from '@/components/LoadErrorState';
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import EntityBasicInfoDialog, {
  type EntityBasicInfoValues,
} from '@/app/home/components/entity-basic-info/EntityBasicInfoDialog';
import EntityTitleEditButton from '@/app/home/components/entity-basic-info/EntityTitleEditButton';
import { BotOption } from '@/app/home/components/entity-select/EntityOptions';
import ProcessorDetailWorkbench from '@/app/home/components/processor-detail/ProcessorDetailWorkbench';
import { showBotError } from '@/app/home/bots/bot-error';
import BotSessionMonitor from '@/app/home/bots/components/bot-session/BotSessionMonitor';
import AgentDebugPanel from '@/app/home/agents/components/AgentDebugPanel';
import AgentMonitoringTab from '@/app/home/agents/components/AgentMonitoringTab';
import {
  MonitoringVisibleContext,
  useMonitoringVisible,
} from '@/app/home/components/processor-detail/monitoring-visibility';
import DebugDialog from '@/app/home/pipelines/components/debug-dialog/DebugDialog';
import PipelineMonitoringTab from '@/app/home/pipelines/components/monitoring-tab/PipelineMonitoringTab';
import { isCurrentPipelineConfig } from '@/app/home/pipelines/pipeline-config-safety';
import PipelineMigration, {
  migrationWorkspaceKey,
} from '../pipelines/PipelineMigration';
import WorkflowDetailContent from '../workflows/WorkflowDetailContent';
import AgentDetailContent from '../agents/AgentDetailContent';
import BotDetailContent from '../bots/BotDetailContent';
import { hasUnsavedForms } from '../components/assistant/unsaved-changes';
import AccessTab from './AccessTab';
import ChannelsTab, { channelSettingsButtonId } from './ChannelsTab';
import ConnectionTab from './ConnectionTab';
import DigitalEmployeeMenu from './DigitalEmployeeMenu';
import EmployeeAvatar from './EmployeeAvatar';
import MakeDedicatedDialog from './MakeDedicatedDialog';
import OrchestrationTab from './OrchestrationTab';
import TriggersTab, { eventRuleButtonId } from './TriggersTab';
import {
  changeRoutes,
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
  channelBots,
  errorMessage,
  identityTemplate,
  pickFields,
  primaryProcessor,
  quoteNames,
  retargetRoutes,
  runnerConfigOf,
  runnerIdOf,
  sharingBots,
  stableStringify,
  starterPromptsOf,
  unsupportedTarget,
  withMessageRoutes,
  withRunnerConfig,
} from './model';

type EmployeeEditor = {
  kind: 'bot' | 'processor' | 'workflow';
  id: string;
  itemId?: string;
};

const FORM_ID = 'digital-employee-form';
const SECTIONS = [
  'orchestration',
  'channels',
  'triggers',
  'access',
  'connection',
] as const;
type Section = (typeof SECTIONS)[number];

/** The processor's settings in the shape its update call takes. */
function processorUpdate(processor: LoadedProcessor, config: Values) {
  // A Chat's update merges config sections, so only `ai` is sent.
  return processor.ref.kind === 'pipeline'
    ? { config: { ai: config.ai as Values } }
    : { config };
}

/**
 * A config tab's content, scrolling on its own on wide screens. It is a
 * size container: the tabs lay out by the pane's width, which beside the
 * chat preview is much narrower than the window.
 */
function Pane({ children }: { children: ReactNode }) {
  return (
    <div className="h-full min-h-0 min-w-0 overflow-x-clip lg:overflow-y-auto">
      <div className="@container mx-auto w-full max-w-4xl space-y-6 pb-6">
        {children}
      </div>
    </div>
  );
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
  const [adapters, setAdapters] = useState<Adapter[] | null>(null);
  const [adapterAttempt, setAdapterAttempt] = useState(0);
  const [adapterFailed, setAdapterFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    httpClient.getAdapters({ signal: controller.signal }).then(
      ({ adapters }) => {
        if (!controller.signal.aborted) setAdapters(adapters);
      },
      () => {
        if (!controller.signal.aborted) setAdapterFailed(true);
      },
    );
    return () => controller.abort();
  }, [adapterAttempt]);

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
  const [dedicatedOpen, setDedicatedOpen] = useState(false);

  const [editor, setEditor] = useState<EmployeeEditor | null>(null);
  const [transition, setTransition] = useState<
    EmployeeEditor | 'return' | null
  >(null);
  const transitionOrigin = useRef<HTMLElement | null>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  const [transitionFailed, setTransitionFailed] = useState(false);
  const returningFromEditor = useRef<{
    section: 'triggers' | 'channels';
    buttonId: string;
    previousBots: Bot[];
  } | null>(null);
  const requested = searchParams.get('section') as Section | null;
  const sections = SECTIONS.filter((item) => canView || item !== 'access');
  const section: Section =
    requested && sections.includes(requested) ? requested : 'orchestration';
  const setSection = useCallback(
    (next: string) =>
      setSearchParams(
        (previous) => {
          const params = new URLSearchParams(previous);
          params.set('section', next);
          return params;
        },
        { replace: true },
      ),
    [setSearchParams],
  );

  useEffect(() => {
    const origin = returningFromEditor.current;
    if (!origin || editor || bots === origin.previousBots) return;
    returningFromEditor.current = null;
    if (section !== origin.section || document.activeElement !== document.body)
      return;
    const target =
      document.getElementById(origin.buttonId) ??
      (section === 'channels'
        ? document.getElementById('employee-channel-search')
        : null) ??
      document.querySelector<HTMLElement>(
        `[data-guide="${FORM_ID}-tab-${section}"]`,
      );
    target?.focus();
  }, [bots, editor, section]);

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
      const [botResponse, botsResponse, agentsResponse] = await Promise.all([
        httpClient.getBot(id),
        httpClient.getBots(),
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

  const adapterSchema = useMemo(
    () =>
      adapters?.find((adapter) => adapter.name === BIZSYSTEM_ADAPTER)?.spec
        .config ?? [],
    [adapters],
  );
  const adapterDirty =
    Boolean(adapterSaved) && stableStringify(adapterDraft) !== adapterSaved;
  const processorDirty =
    processorDraft !== null &&
    stableStringify(processorDraft) !== processorSaved;
  const dirty = adapterDirty || processorDirty;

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
  const channels = useMemo(
    () => (bot ? channelBots(bots, bot) : []),
    [bots, bot],
  );
  const reload = useCallback(() => {
    setLoadAttempt((value) => value + 1);
    void refreshBots();
  }, [refreshBots]);
  // Channels and triggers live on the bots; reloading only them keeps the
  // page's unsaved edits.
  const reloadBots = useCallback(async () => {
    try {
      setBots((await httpClient.getBots()).bots);
    } catch {
      toast.error(t('asbot.digitalEmployees.loadFailed'));
    }
    void refreshBots();
  }, [refreshBots, t]);

  const persistAdapter = useCallback(
    async (config: Values) => {
      let applied = true;
      try {
        await httpClient.updateBot(id, { adapter_config: config });
      } catch (error) {
        if (!isApplyFailure(error)) throw error;
        applied = false;
        toast.warning(t('bots.applyFailed'), {
          description: errorMessage(error),
        });
      }
      // The API commits configuration before asking the running adapter to reload.
      setAdapterSaved(stableStringify(config));
      setBot((current) =>
        current ? { ...current, adapter_config: config } : current,
      );
      return applied;
    },
    [id, t],
  );

  const save = useCallback(async (): Promise<boolean> => {
    if (saving) return false;
    if (!adapterDirty && !processorDirty) return true;
    if (
      adapterDirty &&
      !String(adapterRef.current.jwt_public_key ?? '').trim()
    ) {
      toast.error(t('asbot.digitalEmployees.keyRequired'));
      setTransition(null);
      setSection('connection');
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
        if (!(await persistAdapter(config))) {
          setTransition(null);
          return false;
        }
      }
      toast.success(t('asbot.digitalEmployees.saved'));
      return true;
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    saving,
    adapterDirty,
    processorDirty,
    processor,
    persistAdapter,
    t,
    setSection,
  ]);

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
      const applied = await persistAdapter(committed);
      applyAdapterDraft({ ...adapterRef.current, employee_access: access });
      if (applied) toast.success(t('asbot.digitalEmployees.saved'));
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
  }

  /**
   * Gives this digital employee its own copy of a shared processor; this
   * bot's routes to the shared one, and those of the channels chosen to move
   * along, are moved. Offered with no unsaved edits, since the page reloads.
   */
  async function makeDedicated(moved: string[]) {
    if (!bot || !processor || dirty) return;
    setBusy(true);
    try {
      const shared = processor.ref;
      const copied = await copyProcessor(shared, bot.name);
      await rebind(
        retargetRoutes(bot.event_bindings ?? [], shared, copied),
        copied,
        t('asbot.digitalEmployees.madeDedicated'),
      );
      for (const channel of moved) {
        const applied = await changeRoutes(channel, (bindings) =>
          retargetRoutes(bindings, shared, copied),
        );
        if (!applied)
          toast.warning(t('asbot.digitalEmployees.savedNotApplied'));
      }
      setDedicatedOpen(false);
    } catch (error) {
      showFailure(error, t('asbot.digitalEmployees.makeDedicatedFailed'), t);
    } finally {
      setBusy(false);
      reload();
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
      reload();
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

  function openEditor(
    kind: 'bot' | 'processor' | 'workflow',
    uuid: string,
    itemId?: string,
  ) {
    if (saving || busy) return;
    const next = { kind, id: uuid, itemId };
    if (dirty) {
      transitionOrigin.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setTransitionFailed(false);
      setTransition(next);
    } else {
      setEditor(next);
    }
  }
  const openSettings = (uuid: string, bindingId?: string) =>
    openEditor('bot', uuid, bindingId);
  const openProcessorSettings = () => {
    if (processor) openEditor('processor', processor.ref.uuid);
  };
  function editorOrigin() {
    if (editor?.kind !== 'bot') return null;
    if (section === 'channels' && editor.id !== id)
      return { section, buttonId: channelSettingsButtonId(editor.id) } as const;
    if (section === 'triggers' && editor.itemId)
      return {
        section,
        buttonId: eventRuleButtonId(editor.id, editor.itemId),
      } as const;
    return null;
  }
  function closeEditor() {
    const origin = editorOrigin();
    if (origin) returningFromEditor.current = { ...origin, previousBots: bots };
    setEditor(null);
    reload();
  }

  const confirmTransition = transition && (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) setTransition(null);
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (
            transition === 'return' &&
            editorOrigin() &&
            !returnButton.current
          )
            return;
          const origin = transitionOrigin.current;
          const tab = document.querySelector<HTMLElement>(
            `[data-guide="${FORM_ID}-tab-${section}"]`,
          );
          const target =
            returnButton.current ??
            (origin?.isConnected &&
            origin !== document.body &&
            origin.getClientRects().length
              ? origin
              : tab);
          target?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('asbot.digitalEmployees.unsaved')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {transition === 'return'
              ? t('asbot.digitalEmployees.discardBotEdits')
              : t('asbot.digitalEmployees.saveToOpen', {
                  name: t(
                    transition.kind === 'bot'
                      ? 'asbot.digitalEmployees.openBot'
                      : transition.kind === 'processor'
                        ? 'asbot.digitalEmployees.openProcessor'
                        : 'workflows.starts.current',
                  ),
                })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {transition !== 'return' && transitionFailed && (
          <p role="alert" className="text-sm text-destructive">
            {t('asbot.digitalEmployees.saveFailed')}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>
            {t('asbot.digitalEmployees.keepEditing')}
          </AlertDialogCancel>
          {transition === 'return' ? (
            <Button
              variant="destructive"
              onClick={() => {
                setTransition(null);
                closeEditor();
              }}
            >
              {t('asbot.digitalEmployees.discardAndReturn')}
            </Button>
          ) : (
            <Button
              disabled={saving}
              aria-busy={saving}
              onClick={async () => {
                setTransitionFailed(false);
                if (await save()) {
                  setEditor(transition);
                  setTransition(null);
                } else {
                  setTransitionFailed(true);
                }
              }}
            >
              {saving && <Loader2 className="animate-spin" />}
              {t('asbot.digitalEmployees.saveAndContinue')}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  if (editor) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3">
        {confirmTransition}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          ref={returnButton}
          className="max-w-full self-start"
          onClick={() => {
            if (hasUnsavedForms()) {
              transitionOrigin.current = returnButton.current;
              setTransition('return');
              return;
            }
            closeEditor();
          }}
        >
          <ArrowLeft />
          <span className="truncate" title={bot.name}>
            {bot.name}
          </span>
        </Button>
        {editor.kind === 'processor' &&
          processor?.legacy &&
          workspace &&
          canView && (
            <PipelineMigration
              key={migrationWorkspaceKey(workspace)}
              workspace={workspace}
              onComplete={reload}
            />
          )}
        <div className="min-h-0 min-w-0 flex-1">
          {editor.kind === 'bot' ? (
            <BotDetailContent
              key={editor.id}
              id={editor.id}
              initialBindingId={editor.itemId}
              inEmployee
            />
          ) : editor.kind === 'workflow' ? (
            <WorkflowDetailContent
              key={editor.id}
              id={editor.id}
              employeeStart={editor.itemId ?? null}
            />
          ) : (
            <AgentDetailContent
              key={editor.id}
              pipelineRevision={String(processor?.legacy)}
              id={editor.id}
              onReturnToEmployee={closeEditor}
            />
          )}
        </div>
      </div>
    );
  }

  const runnerId = runnerIdOf(kind, processorDraft ?? {});
  const stage = processor?.schema?.stages.find(
    (item) => item.name === runnerId,
  );
  const otherTarget = unsupportedTarget(bot);
  // Copying or creating reloads the page, which would drop unsaved edits.
  const saveFirst = dirty ? (
    <span className="text-xs">{t('asbot.digitalEmployees.saveFirst')}</span>
  ) : null;
  const openProcessor = (
    <Button size="sm" variant="outline" onClick={openProcessorSettings}>
      {t('asbot.digitalEmployees.openProcessor')}
    </Button>
  );

  // Notices above the page, each shown only when it applies.
  const notices = [
    sharers.length > 0 && processor && (
      <Alert
        key="shared"
        className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
        data-testid="digital-employee-shared-banner"
      >
        <AlertTriangle />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-inherit">
          <span>
            {t('asbot.digitalEmployees.sharedBanner', {
              names: quoteNames(
                t,
                sharers.map((other) => other.name),
              ),
            })}
          </span>
          {canManage && (
            <span className="flex items-center gap-2">
              {saveFirst}
              <Button
                size="sm"
                variant="outline"
                disabled={busy || dirty}
                onClick={() =>
                  channels.length > 0
                    ? setDedicatedOpen(true)
                    : void makeDedicated([])
                }
              >
                {busy ? <Loader2 className="animate-spin" /> : <Copy />}
                {t('asbot.digitalEmployees.makeDedicated')}
              </Button>
            </span>
          )}
        </AlertDescription>
      </Alert>
    ),
    processor?.legacy && (
      <Alert key="chat">
        <Info />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('asbot.digitalEmployees.legacyChatBanner')}</span>
          {openProcessor}
        </AlertDescription>
      </Alert>
    ),
    !processor && otherTarget && (
      <Alert key="other-target" data-testid="digital-employee-other-target">
        <Info />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('asbot.digitalEmployees.otherTargetBanner')}</span>
          <Button size="sm" variant="outline" onClick={() => openSettings(id)}>
            {t('asbot.digitalEmployees.openBot')}
          </Button>
        </AlertDescription>
      </Alert>
    ),
    !processor && !otherTarget && (
      <Alert key="no-processor" data-testid="digital-employee-no-processor">
        <Info />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {t(
              missingProcessor
                ? 'asbot.digitalEmployees.missingProcessorBanner'
                : 'asbot.digitalEmployees.noProcessorBanner',
            )}
          </span>
          {canManage && (
            <span className="flex items-center gap-2">
              {saveFirst}
              <Button
                size="sm"
                variant="outline"
                disabled={busy || dirty}
                onClick={() => void createDedicated()}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Plus />}
                {t('asbot.digitalEmployees.createDedicated')}
              </Button>
            </span>
          )}
        </AlertDescription>
      </Alert>
    ),
    processor && !processor.legacy && !stage && (
      <Alert key="runner">
        <AlertTriangle />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('asbot.digitalEmployees.runnerUnavailable')}</span>
          {openProcessor}
        </AlertDescription>
      </Alert>
    ),
  ].filter(Boolean);

  const adapterNotice =
    adapters === null &&
    (adapterFailed || adapterAttempt > 0 ? (
      <LoadErrorState
        compact
        title={t('asbot.digitalEmployees.channelOptionsFailed')}
        busy={!adapterFailed}
        onRetry={() => {
          setAdapterFailed(false);
          setAdapterAttempt((attempt) => attempt + 1);
        }}
      />
    ) : (
      <p
        role="status"
        aria-busy="true"
        className="text-sm text-muted-foreground"
      >
        {t('asbot.digitalEmployees.loadingChannelOptions')}
      </p>
    ));
  const items = [
    {
      value: 'orchestration',
      label: t('asbot.digitalEmployees.tabOrchestration'),
      icon: <Sparkles />,
      content: (
        <Pane>
          <form
            id={FORM_ID}
            hidden
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          />
          {canManage && adapterNotice}
          <OrchestrationTab
            onOpenProcessor={openProcessorSettings}
            bot={bot}
            adapterSchema={adapterSchema}
            adapterDraft={adapterDraft}
            readAdapter={readAdapter}
            writeAdapter={writeAdapter}
            processor={processor}
            processorDraft={processorDraft}
            readRunner={readRunner}
            writeRunner={writeRunner}
            canManage={canManage}
          />
        </Pane>
      ),
    },
    {
      value: 'channels',
      label: t('asbot.digitalEmployees.tabChannels'),
      icon: <Cable />,
      content: (
        <Pane>
          {adapterNotice}
          <ChannelsTab
            bot={bot}
            bots={bots}
            processor={processor?.ref ?? null}
            adapters={adapters}
            canManage={canManage}
            onChanged={() => void reloadBots()}
            onOpenSettings={openSettings}
            onOpenConnection={() => setSection('connection')}
          />
        </Pane>
      ),
    },
    {
      value: 'triggers',
      label: t('asbot.digitalEmployees.tabTriggers'),
      icon: <Zap />,
      content: (
        <Pane>
          {canManage && processor?.ref.kind === 'agent' && adapterNotice}
          <TriggersTab
            onOpenWorkflow={(uuid, startId) =>
              openEditor('workflow', uuid, startId)
            }
            onOpenSettings={openSettings}
            bot={bot}
            bots={bots}
            processor={processor}
            adapters={adapters}
            canManage={canManage}
            onChanged={reloadBots}
          />
        </Pane>
      ),
    },
    ...(canView
      ? [
          {
            value: 'access',
            label: t('asbot.digitalEmployees.tabAccess'),
            icon: <Users />,
            content: (
              <Pane>
                <AccessTab
                  dirty={dirty}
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
              </Pane>
            ),
          },
        ]
      : []),
    {
      value: 'connection',
      label: t('asbot.digitalEmployees.tabConnection'),
      icon: <KeyRound />,
      content: (
        <Pane>
          {canManage && adapterNotice}
          <ConnectionTab
            onOpenSettings={() => openSettings(id)}
            bot={bot}
            fields={pickFields(adapterSchema, ACCESS_SETTINGS_FIELDS)}
            read={readAdapter}
            write={writeAdapter}
            processors={processors}
            canManage={canManage}
          />
        </Pane>
      ),
    },
  ];

  return (
    <>
      <div
        inert={saving || busy}
        aria-busy={saving || busy}
        className="h-full min-h-0 min-w-0 aria-busy:opacity-75"
      >
        <ProcessorDetailWorkbench
          configFirst
          hideDebug={section !== 'orchestration'}
          title={bot.name}
          titleIcon={
            <EmployeeAvatar
              botUuid={id}
              value={adapterDraft.workbench_avatar}
              size="sm"
            />
          }
          titleAction={
            canManage ? (
              <EntityTitleEditButton onClick={() => setBasicInfoOpen(true)} />
            ) : undefined
          }
          titleControls={
            <span className="flex items-center gap-2 pl-1 text-sm text-muted-foreground">
              <Switch
                checked={bot.enable ?? false}
                onCheckedChange={(checked) => void toggleEnable(checked)}
                disabled={!canManage || togglingEnable}
                aria-label={t('common.enable')}
              />
              <span role="status">
                {t(
                  bot.enable
                    ? 'asbot.digitalEmployees.enabled'
                    : 'asbot.digitalEmployees.disabled',
                )}
              </span>
            </span>
          }
          headerActions={
            canManage ? (
              <DigitalEmployeeMenu
                onOpenProcessor={openProcessorSettings}
                onOpenSettings={() => openSettings(id)}
                bot={bot}
                bots={bots}
                onChanged={reload}
                onDeleted={() => {
                  void refreshBots();
                  navigate('/home/digital-employees');
                }}
              />
            ) : undefined
          }
          banner={
            notices.length > 0 ? (
              <div className="space-y-2">{notices}</div>
            ) : undefined
          }
          saveLabel={t('common.save')}
          saveFormId={FORM_ID}
          canSave={
            canManage &&
            (dirty || section === 'orchestration' || section === 'connection')
          }
          isDirty={dirty}
          isSaving={saving || busy}
          configTitle={t('pipelines.configuration')}
          configTabs={{ value: section, onValueChange: setSection, items }}
          debugTitle={t('asbot.digitalEmployees.preview')}
          debugDescription={t('asbot.digitalEmployees.previewHint')}
          debugContent={
            <Preview
              processor={processor}
              canOperate={canOperate}
              starters={starterPromptsOf(adapterDraft)}
              processorDirty={processorDirty}
              save={save}
            />
          }
          unsavedLabel={t('asbot.digitalEmployees.unsaved')}
          monitoring={
            canView
              ? {
                  label: t('pipelines.monitoring.title'),
                  workbenchLabel: t('pipelines.monitoring.workbench'),
                  keepMounted: true,
                  content: (
                    <Monitoring
                      bot={bot}
                      channels={channels}
                      processor={processor}
                      onNavigateToMonitoring={() =>
                        navigate('/home/monitoring')
                      }
                    />
                  ),
                }
              : undefined
          }
        />
      </div>
      {confirmTransition}
      <EntityBasicInfoDialog
        open={basicInfoOpen}
        onOpenChange={setBasicInfoOpen}
        values={{ name: bot.name, description: bot.description ?? '' }}
        showEmoji={false}
        onSave={saveBasicInfo}
      />
      {dedicatedOpen && (
        <MakeDedicatedDialog
          open
          onOpenChange={setDedicatedOpen}
          channels={channels}
          busy={busy}
          onConfirm={(moved) => void makeDedicated(moved)}
        />
      )}
    </>
  );
}

/** The chat preview of an Agent, the Chat debugger, or why there is none. */
function Preview({
  processor,
  canOperate,
  starters,
  processorDirty,
  save,
}: {
  processor: LoadedProcessor | null;
  canOperate: boolean;
  starters: string[];
  processorDirty: boolean;
  save: () => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const message = (text: string) => (
    <p className="p-4 text-sm text-muted-foreground">{text}</p>
  );
  if (!processor || processor.legacy)
    return message(t('asbot.digitalEmployees.previewUnavailable'));
  if (!canOperate)
    return message(t('asbot.digitalEmployees.previewNoPermission'));
  if (processor.ref.kind === 'agent')
    return (
      <AgentDebugPanel
        key={processor.ref.uuid}
        variant="chat"
        agentId={processor.ref.uuid}
        availableEventTypes={['message.received']}
        supportedEventPatterns={['message.received']}
        platformTools={processor.platformTools}
        starterPrompts={starters}
        hasUnsavedChanges={processorDirty}
        beforeRun={async () => (processorDirty ? save() : true)}
      />
    );
  return (
    <DebugDialog
      key={processor.ref.uuid}
      open
      pipelineId={processor.ref.uuid}
      isEmbedded
      compact
      hasUnsavedChanges={processorDirty}
      beforeSend={async () => (processorDirty ? save() : true)}
    />
  );
}

/** Runs of its processor, and the sessions of each of its channels. */
function Monitoring({
  bot,
  channels,
  processor,
  onNavigateToMonitoring,
}: {
  bot: Bot;
  channels: Bot[];
  processor: LoadedProcessor | null;
  onNavigateToMonitoring: () => void;
}) {
  const { t } = useTranslation();
  const visible = useMonitoringVisible();
  const [tab, setTab] = useState('runs');
  const [sessionBot, setSessionBot] = useState(bot.uuid!);
  const sources = [bot, ...channels];
  // Both views stay mounted so switching keeps the selected run and session.
  return (
    <Tabs
      value={tab}
      onValueChange={setTab}
      className="flex h-full min-h-0 flex-col gap-4"
    >
      {/* Underlined: the page's own two views above are the filled tabs. */}
      <TabsList variant="line">
        <TabsTrigger value="runs">
          {t('asbot.digitalEmployees.tabRuns')}
        </TabsTrigger>
        <TabsTrigger value="sessions">
          {t('asbot.digitalEmployees.tabSessions')}
        </TabsTrigger>
      </TabsList>
      <TabsContent
        value="runs"
        forceMount
        className="mt-0 min-h-0 flex-1 data-[state=inactive]:hidden"
      >
        <MonitoringVisibleContext.Provider value={visible && tab === 'runs'}>
          {!processor ? (
            <EmptyState
              compact
              description={t('asbot.digitalEmployees.noProcessorRuns')}
            />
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
              onNavigateToMonitoring={onNavigateToMonitoring}
            />
          )}
        </MonitoringVisibleContext.Provider>
      </TabsContent>
      <TabsContent
        value="sessions"
        forceMount
        className="mt-0 flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden"
      >
        <MonitoringVisibleContext.Provider
          value={visible && tab === 'sessions'}
        >
          {channels.length > 0 && (
            <Select value={sessionBot} onValueChange={setSessionBot}>
              <SelectTrigger
                className="w-64 max-w-full"
                aria-label={t('asbot.digitalEmployees.sessionChannel')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sources.map((source) => (
                  <SelectItem key={source.uuid} value={source.uuid!}>
                    <BotOption
                      bot={
                        source.uuid === bot.uuid
                          ? {
                              name: t(
                                'asbot.digitalEmployees.workbenchChannel',
                              ),
                              adapter: source.adapter,
                            }
                          : source
                      }
                    />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="min-h-0 flex-1">
            <BotSessionMonitor key={sessionBot} botId={sessionBot} />
          </div>
        </MonitoringVisibleContext.Provider>
      </TabsContent>
    </Tabs>
  );
}
