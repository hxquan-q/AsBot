import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BookOpen,
  Copy,
  Cpu,
  ExternalLink,
  Gauge,
  Info,
  LayoutGrid,
  Loader2,
  Plus,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Bot, LLMModel } from '@/app/infra/entities/api';
import {
  DynamicFormItemType,
  type IDynamicFormItemSchema,
} from '@/app/infra/entities/form/dynamic';
import {
  RetrievalSettings,
  SubsetForm,
  groupRunnerFields,
} from '@/app/home/components/runner-layout/RunnerConfigLayout';
import {
  SettingGroup,
  SettingRow,
} from '@/app/home/components/setting-row/SettingRow';
import AgentDebugPanel from '@/app/home/agents/components/AgentDebugPanel';
import DebugDialog from '@/app/home/pipelines/components/debug-dialog/DebugDialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import EmployeeAvatar from './EmployeeAvatar';
import { useWideScreen } from './hooks';
import {
  DISPLAY_FIELDS,
  LIMIT_FIELDS,
  type LoadedProcessor,
  type Values,
  identityTemplate,
  pickFields,
  quoteNames,
  runnerIdOf,
  starterPromptsOf,
  withIdentity,
} from './model';

// Short titles leave the summaries room in the narrow middle column.
const ROW_TITLE = 'w-24 sm:w-28';

type RenderItem = NonNullable<Parameters<typeof SubsetForm>[0]['renderItem']>;

/** A single system message is edited as one large text box. */
const renderPrompt: RenderItem = ({ config, field }) => {
  if (config.type !== DynamicFormItemType.PROMPT_EDITOR) return undefined;
  const value = field.value as Values[] | undefined;
  if (!Array.isArray(value) || value.length !== 1) return undefined;
  if (value[0]?.role !== 'system') return undefined;
  return (
    <Textarea
      data-testid="digital-employee-prompt"
      value={String(value[0].content ?? '')}
      onChange={(event) =>
        field.onChange([{ ...value[0], content: event.target.value }])
      }
      className="min-h-[45vh] resize-y text-sm leading-relaxed"
    />
  );
};

export interface OrchestrationProps {
  bot: Bot;
  adapterSchema: IDynamicFormItemSchema[];
  adapterDraft: Values;
  readAdapter: () => Values;
  writeAdapter: (next: Values) => void;
  processor: LoadedProcessor | null;
  /** A processor the routes name that no longer exists. */
  missingProcessor: boolean;
  processorDraft: Values | null;
  readRunner: () => Values;
  writeRunner: (next: Values) => void;
  /** Other bots routed to the same processor. */
  sharers: Bot[];
  processorDirty: boolean;
  save: () => Promise<boolean>;
  canManage: boolean;
  canOperate: boolean;
  busy: boolean;
  onMakeDedicated: () => void;
  onCreateDedicated: () => void;
  /** Unsaved edits on the page, which copying or creating would drop. */
  dirty: boolean;
  /** The kind of processor its messages go to when this page cannot edit it. */
  unsupportedTarget: string | null;
  /** Below the wide layout the preview is a sheet opened from the tabs row. */
  previewOpen: boolean;
  onPreviewOpenChange: (open: boolean) => void;
}

/**
 * The digital employee's settings, laid out as the reference agent builder:
 * who it is on the left, what it can use in the middle, and a preview on the
 * right. One Save on the page writes the processor and the bot together.
 */
export default function OrchestrationTab(props: OrchestrationProps) {
  const { t } = useTranslation();
  const wide = useWideScreen();
  const {
    bot,
    processor,
    processorDraft,
    readRunner,
    writeRunner,
    sharers,
    canManage,
    busy,
    previewOpen,
    onPreviewOpenChange,
  } = props;

  const kind = processor?.ref.kind ?? 'agent';
  const runnerId = processorDraft ? runnerIdOf(kind, processorDraft) : '';
  const stage = processor?.schema?.stages.find(
    (item) => item.name === runnerId,
  );
  const groups = useMemo(() => groupRunnerFields(stage?.config ?? []), [stage]);
  const systemContext = useMemo(
    () =>
      kind === 'pipeline'
        ? { prompt_library_kind: 'messaging', pipeline_id: processor?.ref.uuid }
        : { prompt_library_kind: 'agent' },
    [kind, processor?.ref.uuid],
  );
  const editable = Boolean(processor && stage && !processor.legacy);
  // Only the fields are read-only without manage rights: sections still
  // expand, and the preview follows its own permission.
  const runnerForm = (items: IDynamicFormItemSchema[], render?: RenderItem) => (
    <fieldset className="contents" disabled={!canManage}>
      <SubsetForm
        key={`${runnerId}:${items.map((item) => item.name).join(',')}`}
        items={items}
        read={readRunner}
        write={writeRunner}
        systemContext={systemContext}
        renderItem={render}
      />
    </fieldset>
  );
  // Copying or creating reloads the page, which would drop unsaved edits.
  const saveFirst = props.dirty ? (
    <span className="text-xs">{t('asbot.digitalEmployees.saveFirst')}</span>
  ) : null;
  const processorLink = processor
    ? `/home/agents?id=${encodeURIComponent(processor.ref.uuid)}`
    : '';

  function insertIdentity() {
    const promptField = groups.prompt[0]?.name;
    if (!promptField) return;
    const current = readRunner();
    writeRunner({
      ...current,
      [promptField]: withIdentity(
        current[promptField] ??
          groups.prompt[0]?.default ?? [{ role: 'system', content: '' }],
        identityTemplate(t, bot.name),
      ),
    });
  }

  const banners = (
    <>
      {sharers.length > 0 && processor && (
        <Alert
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
                  disabled={busy || props.dirty}
                  onClick={props.onMakeDedicated}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <Copy />}
                  {t('asbot.digitalEmployees.makeDedicated')}
                </Button>
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}
      {processor?.ref.kind === 'pipeline' && (
        <Alert>
          <Info />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {t(
                processor.legacy
                  ? 'asbot.digitalEmployees.legacyChatBanner'
                  : 'asbot.digitalEmployees.chatBanner',
              )}
            </span>
            <Button size="sm" variant="outline" asChild>
              <Link to={processorLink}>
                <ExternalLink />
                {t('asbot.digitalEmployees.openProcessor')}
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {!processor && props.unsupportedTarget && (
        <Alert data-testid="digital-employee-other-target">
          <Info />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{t('asbot.digitalEmployees.otherTargetBanner')}</span>
            <Button size="sm" variant="outline" asChild>
              <Link to={`/home/bots?id=${encodeURIComponent(bot.uuid!)}`}>
                <ExternalLink />
                {t('asbot.digitalEmployees.openBot')}
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {!processor && !props.unsupportedTarget && (
        <Alert data-testid="digital-employee-no-processor">
          <Info />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {t(
                props.missingProcessor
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
                  disabled={busy || props.dirty}
                  onClick={props.onCreateDedicated}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <Plus />}
                  {t('asbot.digitalEmployees.createDedicated')}
                </Button>
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}
      {processor && !processor.legacy && !stage && (
        <Alert>
          <AlertTriangle />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{t('asbot.digitalEmployees.runnerUnavailable')}</span>
            <Button size="sm" variant="outline" asChild>
              <Link to={processorLink}>
                <ExternalLink />
                {t('asbot.digitalEmployees.openProcessor')}
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </>
  );

  const preview = <PreviewPanel {...props} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {banners}
      <div
        className={cn(
          'grid min-h-0 flex-1 gap-4',
          // One row the height of the page; each column scrolls itself.
          wide
            ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(340px,0.85fr)] grid-rows-[minmax(0,1fr)]'
            : 'lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)]',
        )}
      >
        <section
          aria-label={t('asbot.digitalEmployees.persona')}
          className="flex min-h-0 flex-col gap-3 rounded-lg border bg-card p-4 lg:overflow-y-auto"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {t('asbot.digitalEmployees.persona')}
            </h2>
            {editable && canManage && groups.prompt.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={insertIdentity}
              >
                <Sparkles />
                {t('asbot.digitalEmployees.insertIdentity')}
              </Button>
            )}
          </div>
          {editable && groups.prompt.length > 0 ? (
            runnerForm(groups.prompt, renderPrompt)
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.noPromptField')}
            </p>
          )}
        </section>

        <section
          aria-label={t('asbot.digitalEmployees.capabilities')}
          className="flex min-h-0 flex-col gap-4 lg:overflow-y-auto"
        >
          <Capabilities
            {...props}
            groups={groups}
            editable={editable}
            runnerForm={runnerForm}
            processorLink={processorLink}
          />
        </section>

        {wide && (
          <section
            aria-label={t('asbot.digitalEmployees.preview')}
            className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card"
          >
            {preview}
          </section>
        )}
      </div>
      {!wide && (
        <Sheet open={previewOpen} onOpenChange={onPreviewOpenChange}>
          <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
            <SheetHeader className="sr-only">
              <SheetTitle>{t('asbot.digitalEmployees.preview')}</SheetTitle>
              <SheetDescription>
                {t('asbot.digitalEmployees.previewHint')}
              </SheetDescription>
            </SheetHeader>
            {previewOpen && preview}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

function Capabilities({
  bot,
  adapterSchema,
  adapterDraft,
  readAdapter,
  writeAdapter,
  processor,
  processorDraft,
  canManage,
  groups,
  editable,
  runnerForm,
  processorLink,
}: OrchestrationProps & {
  groups: ReturnType<typeof groupRunnerFields>;
  editable: boolean;
  runnerForm: (items: IDynamicFormItemSchema[]) => ReactNode;
  processorLink: string;
}) {
  const { t } = useTranslation();
  const ck = (key: string) => `pipelines.chatConfig.${key}`;
  const runnerValues = (() => {
    if (!processorDraft || !processor) return {} as Values;
    const runnerId = runnerIdOf(processor.ref.kind, processorDraft);
    const holder =
      processor.ref.kind === 'pipeline'
        ? ((processorDraft.ai as Values | undefined) ?? {})
        : processorDraft;
    return (
      ((holder.runner_config as Values | undefined)?.[runnerId] as
        Values | undefined) ?? {}
    );
  })();

  const modelField = groups.model[0];
  const [llmModels, setLlmModels] = useState<LLMModel[] | null>(null);
  useEffect(() => {
    if (!modelField) return;
    let cancelled = false;
    httpClient
      .getProviderLLMModels()
      .then((response) => {
        if (!cancelled) setLlmModels(response.models);
      })
      .catch(() => {
        // The summary then only says that a model is chosen.
      });
    return () => {
      cancelled = true;
    };
  }, [modelField]);
  const model = modelField ? runnerValues[modelField.name] : undefined;
  // A model selector stores a uuid; one with fallbacks stores both.
  const primaryModel =
    typeof model === 'string'
      ? model
      : String((model as Values | undefined)?.primary ?? '');
  const fallbackModels = (model as Values | undefined)?.fallbacks;
  const fallbackCount = Array.isArray(fallbackModels)
    ? fallbackModels.length
    : 0;
  const primaryName = llmModels?.find(
    (item) => item.uuid === primaryModel,
  )?.name;
  const modelSummary = !primaryModel
    ? t('asbot.digitalEmployees.modelMissing')
    : !primaryName
      ? t('asbot.digitalEmployees.modelChosen')
      : fallbackCount
        ? t('asbot.digitalEmployees.modelWithFallbacks', {
            model: primaryName,
            count: fallbackCount,
          })
        : primaryName;
  const knowledgeField = groups.knowledge[0];
  const knowledge = knowledgeField ? runnerValues[knowledgeField.name] : [];
  const knowledgeCount = Array.isArray(knowledge)
    ? knowledge.length
    : knowledge
      ? 1
      : 0;

  const count = (value: unknown) =>
    Array.isArray(value) && value.length
      ? t(ck('countItems'), { count: value.length })
      : t(ck('none'));
  const config = (processorDraft ?? {}) as Values;
  const toolStats =
    processor?.ref.kind === 'agent'
      ? [
          {
            label: t('agents.layout.platformTools'),
            value: count(config.allowed_platform_tools),
          },
          {
            label: t('agents.layout.hostTools'),
            value: Array.isArray(config.allowed_tools)
              ? count(config.allowed_tools)
              : t(ck('all')),
          },
          {
            label: t(ck('operations')),
            value: count(config.allowed_workspace_operations),
          },
        ]
      : [];

  const category = String(adapterDraft.workbench_category ?? '').trim();
  const starters = starterPromptsOf(adapterDraft);
  const monthly = Number(adapterDraft.workbench_monthly_tokens ?? 0);
  const adapterContext = { bot_uuid: bot.uuid };

  return (
    <>
      {editable && (
        <SettingGroup title={t('asbot.digitalEmployees.skills')}>
          {groups.model.length > 0 && (
            <SettingRow
              id="model"
              titleClassName={ROW_TITLE}
              icon={Cpu}
              title={t('asbot.digitalEmployees.model')}
              summary={modelSummary}
              warning={!primaryModel}
              defaultOpen
            >
              {runnerForm(groups.model)}
            </SettingRow>
          )}
          {groups.knowledge.length > 0 && (
            <SettingRow
              id="knowledge"
              titleClassName={ROW_TITLE}
              icon={BookOpen}
              title={t('asbot.digitalEmployees.knowledge')}
              summary={
                knowledgeCount
                  ? t('asbot.digitalEmployees.knowledgeCount', {
                      count: knowledgeCount,
                    })
                  : t('asbot.digitalEmployees.knowledgeNone')
              }
            >
              {runnerForm(groups.knowledge)}
              {groups.retrieval.length > 0 && (
                <RetrievalSettings label={t(ck('retrieval'))}>
                  {runnerForm(groups.retrieval)}
                </RetrievalSettings>
              )}
            </SettingRow>
          )}
          <SettingRow
            id="tools"
            titleClassName={ROW_TITLE}
            icon={Wrench}
            title={t('asbot.digitalEmployees.tools')}
            summary={
              toolStats.length
                ? toolStats
                    .map((stat) => `${stat.label} ${stat.value}`)
                    .join(' · ')
                : t('asbot.digitalEmployees.toolsInAdvanced')
            }
          >
            {toolStats.length > 0 && (
              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {toolStats.map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-md bg-muted/40 px-3 py-2"
                  >
                    <dt className="text-xs text-muted-foreground">
                      {stat.label}
                    </dt>
                    <dd className="text-sm font-medium">{stat.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link to={`${processorLink}&tab=config`}>
                <ExternalLink />
                {t('asbot.digitalEmployees.manageTools')}
              </Link>
            </Button>
          </SettingRow>
        </SettingGroup>
      )}

      {/* The bot's settings are masked for members without manage rights. */}
      {!canManage && (
        <SettingGroup title={t('asbot.digitalEmployees.experience')}>
          <p
            className="px-4 py-3 text-sm text-muted-foreground"
            data-testid="digital-employee-masked"
          >
            {t('asbot.digitalEmployees.needsManage')}
          </p>
        </SettingGroup>
      )}
      {canManage && adapterSchema.length > 0 && (
        <SettingGroup title={t('asbot.digitalEmployees.experience')}>
          <SettingRow
            id="workbench"
            titleClassName={ROW_TITLE}
            icon={LayoutGrid}
            title={t('asbot.digitalEmployees.workbench')}
            summary={[
              category || t('asbot.digitalEmployees.uncategorized'),
              t('asbot.digitalEmployees.starterCount', {
                count: starters.length,
              }),
            ].join(' · ')}
          >
            <SubsetForm
              items={pickFields(adapterSchema, DISPLAY_FIELDS)}
              read={readAdapter}
              write={writeAdapter}
              systemContext={adapterContext}
            />
          </SettingRow>
          <SettingRow
            id="limits"
            titleClassName={ROW_TITLE}
            icon={Gauge}
            title={t('asbot.digitalEmployees.limits')}
            summary={
              monthly > 0
                ? t('asbot.digitalEmployees.monthlyTokens', {
                    tokens: monthly.toLocaleString(),
                  })
                : t('asbot.digitalEmployees.noLimit')
            }
          >
            <SubsetForm
              items={pickFields(adapterSchema, LIMIT_FIELDS)}
              read={readAdapter}
              write={writeAdapter}
              systemContext={adapterContext}
            />
          </SettingRow>
        </SettingGroup>
      )}

      {processor && (
        <p className="text-xs text-muted-foreground">
          {t('asbot.digitalEmployees.moreSettings')}{' '}
          <Link to={processorLink} className="text-primary hover:underline">
            {t('asbot.digitalEmployees.openProcessor')}
          </Link>
        </p>
      )}
    </>
  );
}

function PreviewPanel({
  bot,
  adapterDraft,
  processor,
  processorDirty,
  save,
  canOperate,
}: OrchestrationProps) {
  const { t } = useTranslation();
  const starters = starterPromptsOf(adapterDraft);
  // An Agent preview is a chat whose starters are sent when clicked; the
  // Chat debugger cannot take a message from outside, so they only show.
  const chat =
    processor?.ref.kind === 'agent' && !processor.legacy && canOperate;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b p-4">
        <h2 className="text-sm font-semibold">
          {t('asbot.digitalEmployees.preview')}
        </h2>
        <div className="flex items-center gap-3">
          <EmployeeAvatar
            botUuid={bot.uuid!}
            value={adapterDraft.workbench_avatar}
            size="sm"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{bot.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {bot.description || t('asbot.digitalEmployees.previewHint')}
            </p>
          </div>
        </div>
        {!chat && starters.length > 0 && (
          <ul
            className="flex flex-wrap gap-1.5"
            aria-label={t('asbot.digitalEmployees.starters')}
          >
            {starters.map((prompt, index) => (
              <li
                key={index}
                className="max-w-full truncate rounded-full border bg-background px-2.5 py-1 text-xs text-muted-foreground"
                title={prompt}
              >
                {prompt}
              </li>
            ))}
          </ul>
        )}
      </div>
      {chat && processor ? (
        <div className="flex min-h-0 flex-1 flex-col">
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
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!processor || processor.legacy ? (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.previewUnavailable')}
            </p>
          ) : !canOperate ? (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.previewNoPermission')}
            </p>
          ) : (
            <DebugDialog
              key={processor.ref.uuid}
              open
              pipelineId={processor.ref.uuid}
              isEmbedded
              compact
              hasUnsavedChanges={processorDirty}
              beforeSend={async () => (processorDirty ? save() : true)}
            />
          )}
        </div>
      )}
    </div>
  );
}
