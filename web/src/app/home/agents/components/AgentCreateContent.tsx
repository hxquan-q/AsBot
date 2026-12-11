import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { presetGraph } from '@/app/home/workflows/lib/presets';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Blocks,
  Bot,
  Workflow,
  Waypoints,
  Puzzle,
  SquareTerminal,
  Loader2,
} from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import { AgentKind } from '@/app/infra/entities/api';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import EmojiPicker from '@/components/ui/emoji-picker';
import ProcessorTypeDiagram from './ProcessorTypeDiagram';
import RunnerSelect from './RunnerSelect';
import type { GetAgentMetadataResponseData } from '@/app/infra/entities/api';
import { getDefaultValues } from '@/app/home/components/dynamic-form/DynamicFormItemConfig';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { useWorkspaceQuotaStatus } from '@/app/home/components/workspace-quota/useWorkspaceQuotaStatus';
import LoadErrorState from '@/components/LoadErrorState';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import BetaBadge from '@/app/home/components/beta/BetaBadge';

import {
  CREATE_RUNNER_SCOPE,
  runnerInstallErrorMessage,
  readPendingRunnerInstall,
  resumePendingRunnerInstall,
} from '../runner-marketplace';

/** The icon a new processor of this kind starts with. */
function defaultEmoji(kind: AgentKind) {
  switch (kind) {
    case 'pipeline':
      return '⚙️';
    case 'command_processor':
      return '⌨️';
    case 'event_processor':
      return '🧩';
    case 'workflow':
      return '🧭';
    default:
      return '🤖';
  }
}

export default function AgentCreateContent({
  onCreated,
  allowedKinds,
  initialKind,
  embedded = false,
}: {
  onCreated: (agentId: string) => void;
  allowedKinds?: AgentKind[];
  /** The kind chosen when the form opens, when the link that opened it asks for one. */
  initialKind?: AgentKind;
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const quotas = useWorkspaceQuotaStatus();
  const [kind, setKind] = useState<AgentKind>(() => {
    if (initialKind && (!allowedKinds || allowedKinds.includes(initialKind)))
      return initialKind;
    return allowedKinds?.includes('pipeline') || !allowedKinds
      ? 'pipeline'
      : allowedKinds[0];
  });
  const { refreshProcessorSource } = useSidebarData();
  const quotaSource = kind === 'workflow' ? 'workflows' : 'pipelines';
  const selectedQuota = quotas[quotaSource];
  const [metadata, setMetadata] = useState<GetAgentMetadataResponseData>();
  const [runner, setRunner] = useState('');
  const [metadataAttempt, setMetadataAttempt] = useState(0);
  const [metadataFailed, setMetadataFailed] = useState(false);
  useEffect(() => {
    let current = true;
    httpClient.getAgentMetadata().then(
      (result) => {
        if (current) setMetadata(result);
      },
      () => {
        if (current) setMetadataFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [metadataAttempt]);
  const metadataReady = Boolean(metadata);
  const [recoveryAttempt, setRecoveryAttempt] = useState(0);
  const [recoveryError, setRecoveryError] = useState('');
  useEffect(() => {
    const pending = readPendingRunnerInstall(CREATE_RUNNER_SCOPE);
    if (!metadataReady || !pending || pending.registrationDelayed) return;
    const controller = new AbortController();
    void resumePendingRunnerInstall(
      CREATE_RUNNER_SCOPE,
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted || !result) return;
        // Restore the available options without changing the new form's selection.
        setMetadata(
          (previous) =>
            previous && { ...previous, runner_config: result.configTab },
        );
        toast.success(
          t('agents.runnerInstallSuccess', {
            runner: extractI18nObject(result.runner.label),
          }),
        );
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        const message = runnerInstallErrorMessage(error, t);
        const pending = readPendingRunnerInstall(CREATE_RUNNER_SCOPE);
        if (pending?.registrationDelayed) return;
        if (pending) setRecoveryError(message);
        else toast.error(message);
      });
    return () => controller.abort();
  }, [metadataReady, recoveryAttempt, t]);
  const requiresRunner = kind !== 'workflow';
  const runnerOptions =
    kind === 'command_processor'
      ? (metadata?.command_processors ?? []).map((item) => ({
          name: item.id,
          label: {
            en_US: item.plugin_id,
            zh_Hans: item.plugin_id,
          },
        }))
      : kind === 'event_processor'
        ? (metadata?.event_processors ?? []).map((item) => ({
            name: item.id,
            label: { en_US: item.id, zh_Hans: item.id, ...item.label },
          }))
        : (metadata?.runner_config?.stages
            .find((stage) => stage.name === 'runner')
            ?.config.find((item) => item.name === 'id')?.options ?? []);
  const selectorLabel = t(
    kind === 'command_processor'
      ? 'agents.commandProcessor.selectPlugin'
      : kind === 'event_processor'
        ? 'agents.selectProcessorPlugin'
        : 'agents.selectAgentRunner',
  );
  const formSchema = z.object({
    name: z.string().min(1, { message: t('agents.nameRequired') }),
    emoji: z.string().optional(),
  });
  type FormValues = z.infer<typeof formSchema>;
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      emoji: defaultEmoji(kind),
    },
  });

  function selectRunner(value: string, name?: string) {
    setRunner(value);
    if (!form.getValues('name').trim()) {
      const option = runnerOptions.find((item) => item.name === value);
      const displayName =
        name || (option ? extractI18nObject(option.label) : '');
      if (displayName) {
        form.setValue('name', displayName, {
          shouldDirty: true,
          shouldValidate: true,
        });
      }
    }
  }

  function handleKindChange(nextKind: AgentKind) {
    const previousDefaultEmoji = defaultEmoji(kind);
    const nextDefaultEmoji = defaultEmoji(nextKind);
    if (kind !== nextKind) {
      setRunner('');
    }
    setKind(nextKind);
    const currentEmoji = form.getValues('emoji');
    if (!currentEmoji || currentEmoji === previousDefaultEmoji) {
      form.setValue('emoji', nextDefaultEmoji);
    }
  }

  async function handleSubmit(values: FormValues) {
    if (selectedQuota.disabled || (requiresRunner && !metadata)) return;
    if (kind === 'workflow') {
      try {
        const result = await httpClient.createWorkflow({
          name: values.name,
          emoji: values.emoji,
          // Starts empty; the editor offers templates on first open.
          graph: presetGraph('blank', t),
        });
        onCreated(result.workflow.uuid);
        navigate(`/home/workflows?id=${result.workflow.uuid}`);
      } catch (error) {
        toast.error(String(error));
      }
      return;
    }
    if (!runner) {
      toast.error(selectorLabel);
      return;
    }
    const runnerStage = metadata?.runner_config?.stages.find(
      (stage) => stage.name === runner,
    );
    const parameters = runnerStage ? getDefaultValues(runnerStage.config) : {};

    const defaultWorkspaceOps = runner.startsWith('plugin:') ? [] : undefined;

    const config: Record<string, unknown> = {
      runner: { id: runner },
      runner_config: { [runner]: parameters },
      ...(defaultWorkspaceOps !== undefined
        ? { allowed_workspace_operations: defaultWorkspaceOps }
        : {}),
    };
    try {
      if (kind === 'pipeline') {
        const { uuid } = await httpClient.createAgent({
          kind,
          name: values.name,
          description: '',
          emoji: values.emoji,
          runner_id: runner,
        });
        toast.success(t('agents.createSuccess'));
        onCreated(uuid);
      } else {
        const response = await httpClient.createAgent({
          kind,
          name: values.name,
          description: '',
          emoji: values.emoji,
          component_ref: runner,
          ...(kind === 'command_processor'
            ? {}
            : kind === 'event_processor'
              ? defaultWorkspaceOps !== undefined
                ? {
                    config: {
                      allowed_workspace_operations: defaultWorkspaceOps,
                    },
                  }
                : {}
              : { config }),
        });
        toast.success(t('agents.createSuccess'));
        onCreated(response.uuid);
      }
    } catch (error) {
      toast.error(
        t('agents.createError') +
          String((error as { msg?: string }).msg ?? error),
      );
    }
  }
  const typeOptions = [
    {
      kind: 'pipeline' as const,
      icon: Workflow,
      title: t('agents.pipelineType'),
      description: t('agents.pipelineTypeDescription'),
      bestFor: t('agents.diagram.pipeline.bestFor'),
    },
    {
      kind: 'agent' as const,
      icon: Bot,
      title: t('agents.agentType'),
      description: t('agents.agentTypeDescription'),
      bestFor: t('agents.diagram.agent.bestFor'),
    },
    {
      kind: 'workflow' as const,
      icon: Waypoints,
      title: t('workflows.title'),
      description: t('workflows.description'),
      bestFor: t('workflows.bestFor'),
    },
  ].filter((option) => !allowedKinds || allowedKinds.includes(option.kind));
  const pluginOptions = [
    {
      kind: 'event_processor' as const,
      icon: Puzzle,
      title: t('agents.eventProcessor.type'),
      description: t('agents.eventProcessor.description'),
      bestFor: t('agents.diagram.eventProcessor.bestFor'),
    },
    // Command settings are created from a plugin's row on the bot's Plugins
    // tab, so command processors are only offered when a caller asks for them.
    ...(allowedKinds?.includes('command_processor')
      ? [
          {
            kind: 'command_processor' as const,
            icon: SquareTerminal,
            title: t('agents.commandProcessor.type'),
            description: t('agents.commandProcessor.description'),
            bestFor: t('agents.diagram.commandProcessor.bestFor'),
          },
        ]
      : []),
  ].filter((option) => !allowedKinds || allowedKinds.includes(option.kind));
  const selectedPlugin = pluginOptions.find((option) => option.kind === kind);
  const optionClass =
    'h-auto w-full items-start justify-start gap-3 rounded-lg border px-4 py-3.5 text-left whitespace-normal shadow-none hover:bg-muted/40 data-[state=on]:border-primary/50 data-[state=on]:bg-primary/5 data-[state=on]:text-foreground data-[state=on]:shadow-none';
  function renderOption(option: (typeof typeOptions)[number]) {
    const Icon = option.icon;
    return (
      <ToggleGroupItem
        key={option.kind}
        value={option.kind}
        data-processor-kind={option.kind}
        aria-label={`${option.title} ${option.description}`}
        className={optionClass}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-background text-primary shadow-xs">
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 space-y-1">
          <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            {option.title}
            {option.kind === 'workflow' && <BetaBadge />}
          </span>
          <span className="block text-sm font-normal leading-relaxed text-muted-foreground">
            {option.description}
          </span>
          {kind === option.kind && (
            <span className="block text-xs font-normal leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground/80">
                {t('agents.diagram.bestFor')}
              </span>
              {option.bestFor}
            </span>
          )}
        </span>
      </ToggleGroupItem>
    );
  }
  // Plugin-provided kinds stay compact until chosen; details appear for the selection only.
  function renderPluginGroup() {
    return (
      <div
        className={`w-full rounded-lg border px-4 py-3.5 transition-colors ${
          selectedPlugin
            ? 'border-primary/50 bg-primary/5'
            : 'hover:bg-muted/40'
        }`}
      >
        <Button
          type="button"
          variant="ghost"
          className="h-auto w-full items-start justify-start gap-3 whitespace-normal p-0 text-left font-normal hover:bg-transparent hover:text-foreground dark:hover:bg-transparent"
          data-processor-kind={
            pluginOptions.length === 1 ? pluginOptions[0].kind : undefined
          }
          aria-pressed={
            pluginOptions.length === 1 ? Boolean(selectedPlugin) : undefined
          }
          onClick={() => {
            if (!selectedPlugin && pluginOptions[0])
              handleKindChange(pluginOptions[0].kind);
          }}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-background text-primary shadow-xs">
            <Blocks className="size-4" />
          </span>
          <span className="min-w-0 space-y-1">
            <span className="block text-sm font-medium">
              {t('agents.fromPlugin')}
            </span>
            <span className="block text-sm leading-relaxed text-muted-foreground">
              {t('agents.fromPluginDescription')}
            </span>
          </span>
        </Button>
        {/* A single plugin kind needs no second choice. */}
        {pluginOptions.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-2 pl-12">
            {pluginOptions.map((option) => {
              const Icon = option.icon;
              return (
                <ToggleGroupItem
                  key={option.kind}
                  value={option.kind}
                  data-processor-kind={option.kind}
                  aria-label={`${option.title} ${option.description}`}
                  className="h-8 flex-none gap-1.5 rounded-md border bg-background px-3 text-sm font-normal shadow-none data-[state=on]:border-primary data-[state=on]:bg-background data-[state=on]:text-primary"
                >
                  <Icon className="size-4" />
                  {option.title}
                </ToggleGroupItem>
              );
            })}
          </div>
        )}
        {selectedPlugin && (
          <div className="mt-3 space-y-1 pl-12">
            <p className="text-sm leading-relaxed text-muted-foreground">
              {selectedPlugin.description}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground/80">
                {t('agents.diagram.bestFor')}
              </span>
              {selectedPlugin.bestFor}
            </p>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <div
        className={
          embedded
            ? 'order-last flex justify-end border-t pt-4 shrink-0'
            : 'flex items-center justify-between pb-4 shrink-0'
        }
      >
        {!embedded && (
          <h1 className="text-xl font-semibold">
            {t('agents.eventProcessor.createPageTitle')}
          </h1>
        )}
        <Button
          type="submit"
          form="agent-create-form"
          disabled={
            form.formState.isSubmitting ||
            selectedQuota.disabled ||
            (requiresRunner && (!metadata || !runner))
          }
        >
          {form.formState.isSubmitting && (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          )}
          {form.formState.isSubmitting
            ? t('common.loading')
            : t('common.submit')}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {selectedQuota.reached && (
          <p role="status" className="pb-3 text-sm text-muted-foreground">
            {t('limitation.createDisabledTooltip', {
              resource: t(
                kind === 'workflow' ? 'workflows.title' : 'agents.title',
              ),
              max: selectedQuota.max,
            })}
          </p>
        )}
        {selectedQuota.failed && (
          <LoadErrorState
            compact
            title={t('limitation.quotaCheckFailed')}
            onRetry={() => refreshProcessorSource(quotaSource)}
          />
        )}
        <div className="mx-auto max-w-6xl pb-6">
          <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(340px,0.78fr)_minmax(0,1.22fr)]">
            <div className="space-y-5">
              <section
                aria-labelledby="processor-kind-heading"
                className="space-y-3"
              >
                <div>
                  <h2
                    id="processor-kind-heading"
                    className="text-base font-semibold"
                  >
                    {t('agents.chooseType')}
                  </h2>
                  {!embedded && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t('agents.chooseTypeDescription')}
                    </p>
                  )}
                </div>

                <ToggleGroup
                  type="single"
                  value={kind}
                  onValueChange={(value) => {
                    if (value) handleKindChange(value as AgentKind);
                  }}
                  variant="outline"
                  spacing={3}
                  className="flex w-full flex-col items-stretch gap-3"
                >
                  {typeOptions.map(renderOption)}
                  {pluginOptions.length > 0 && renderPluginGroup()}
                </ToggleGroup>
              </section>

              <Card>
                <CardHeader>
                  <CardTitle>{t('agents.basicInfo')}</CardTitle>
                  <CardDescription>
                    {kind === 'workflow'
                      ? t('workflows.createBasicInfo')
                      : t('agents.createBasicInfoDescription')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Form {...form}>
                    <form
                      id="agent-create-form"
                      onSubmit={form.handleSubmit(handleSubmit)}
                      className="space-y-4"
                    >
                      <div
                        className={kind === 'workflow' ? 'hidden' : 'space-y-2'}
                      >
                        <p className="text-sm font-medium">{selectorLabel}</p>
                        {recoveryError &&
                          (kind === 'agent' || kind === 'pipeline') && (
                            <LoadErrorState
                              compact
                              title={t('mcp.getTaskFailed')}
                              description={recoveryError}
                              onRetry={() => {
                                setRecoveryError('');
                                setRecoveryAttempt((attempt) => attempt + 1);
                              }}
                            />
                          )}
                        {!metadata &&
                          (metadataFailed || metadataAttempt > 0) && (
                            <LoadErrorState
                              compact
                              title={t('agents.runnerSetupLoadFailed')}
                              busy={!metadataFailed}
                              onRetry={() => {
                                setMetadataFailed(false);
                                setMetadataAttempt((previous) => previous + 1);
                              }}
                            />
                          )}
                        {kind === 'command_processor' ? (
                          <RunnerSelect
                            key="command"
                            usage="command"
                            options={runnerOptions}
                            label={selectorLabel}
                            value={runner}
                            onValueChange={selectRunner}
                            disabled={!metadata || form.formState.isSubmitting}
                            installScope="processor-create-command"
                            onCommandProcessorInstalled={(component) => {
                              setMetadata((previous) =>
                                previous
                                  ? {
                                      ...previous,
                                      command_processors: [
                                        ...(
                                          previous.command_processors ?? []
                                        ).filter(
                                          (item) => item.id !== component.id,
                                        ),
                                        component,
                                      ],
                                    }
                                  : previous,
                              );
                              selectRunner(component.id, component.plugin_id);
                            }}
                          />
                        ) : (
                          <RunnerSelect
                            key={kind}
                            usage={
                              kind === 'event_processor' ? 'event' : 'agent'
                            }
                            options={runnerOptions}
                            label={selectorLabel}
                            value={runner}
                            onValueChange={selectRunner}
                            disabled={!metadata || form.formState.isSubmitting}
                            installScope={
                              kind === 'event_processor'
                                ? 'processor-create-event'
                                : CREATE_RUNNER_SCOPE
                            }
                            onInstallObservationFailed={
                              kind === 'agent' || kind === 'pipeline'
                                ? setRecoveryError
                                : undefined
                            }
                            onRegistrationAvailable={(installed) =>
                              setMetadata(
                                (previous) =>
                                  previous && {
                                    ...previous,
                                    runner_config: installed.configTab,
                                  },
                              )
                            }
                            onInstalled={(installed) => {
                              setMetadata((previous) =>
                                previous
                                  ? {
                                      ...previous,
                                      runner_config: installed.configTab,
                                    }
                                  : previous,
                              );
                              selectRunner(
                                installed.runner.name,
                                extractI18nObject(installed.runner.label),
                              );
                            }}
                            onEventProcessorInstalled={(component) => {
                              setMetadata((previous) =>
                                previous
                                  ? {
                                      ...previous,
                                      event_processors: [
                                        ...(
                                          previous.event_processors ?? []
                                        ).filter(
                                          (item) => item.id !== component.id,
                                        ),
                                        component,
                                      ],
                                    }
                                  : previous,
                              );
                              selectRunner(
                                component.id,
                                extractI18nObject({
                                  en_US: component.id,
                                  zh_Hans: component.id,
                                  ...component.label,
                                }),
                              );
                            }}
                          />
                        )}
                      </div>
                      <div className="flex gap-4 items-start">
                        <FormField
                          control={form.control}
                          name="name"
                          render={({ field }) => (
                            <FormItem className="flex-1">
                              <FormLabel>
                                {t('common.name')}
                                <span className="text-destructive">*</span>
                              </FormLabel>
                              <FormControl>
                                <Input {...field} value={field.value ?? ''} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="emoji"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t('common.icon')}</FormLabel>
                              <FormControl>
                                <EmojiPicker
                                  value={field.value}
                                  onChange={field.onChange}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </form>
                  </Form>
                </CardContent>
              </Card>
            </div>

            <Card
              className={
                embedded
                  ? 'min-h-[360px] overflow-hidden py-0 dark:border-white/16 lg:min-h-[480px]'
                  : 'min-h-[600px] overflow-hidden py-0 dark:border-white/16 lg:min-h-[680px]'
              }
            >
              <CardContent className="flex h-full items-center p-0">
                <ProcessorTypeDiagram kind={kind} />
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
