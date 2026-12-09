import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  Cpu,
  Settings,
  Gauge,
  LayoutGrid,
  ScrollText,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { Bot } from '@/app/infra/entities/api';
import {
  DynamicFormItemType,
  type IDynamicFormItemSchema,
} from '@/app/infra/entities/form/dynamic';
import {
  PrimaryBlock,
  RetrievalSettings,
  SubsetForm,
  groupRunnerFields,
} from '@/app/home/components/runner-layout/RunnerConfigLayout';
import {
  SettingGroup,
  SettingRow,
} from '@/app/home/components/setting-row/SettingRow';
import { EMPLOYEE_AVATAR_ANCHOR } from '@/lib/employee-avatar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  DISPLAY_FIELDS,
  LIMIT_FIELDS,
  type LoadedProcessor,
  type Values,
  identityTemplate,
  pickFields,
  runnerIdOf,
  starterPromptsOf,
  withIdentity,
} from './model';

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
      className="min-h-64 resize-y text-sm leading-relaxed"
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
  processorDraft: Values | null;
  readRunner: () => Values;
  writeRunner: (next: Values) => void;
  canManage: boolean;
  onOpenProcessor: () => void;
}

/**
 * The digital employee's settings in the blocks of the processor page: the
 * model, the persona and the knowledge it answers from, then rows for its
 * tools and how the workbench shows and limits it.
 */
export default function OrchestrationTab({
  bot,
  adapterSchema,
  adapterDraft,
  readAdapter,
  writeAdapter,
  processor,
  processorDraft,
  readRunner,
  writeRunner,
  canManage,
  onOpenProcessor,
}: OrchestrationProps) {
  const { t } = useTranslation();
  const ck = (key: string) => `pipelines.chatConfig.${key}`;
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
  // Only the fields are read-only without manage rights: rows still expand.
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
      {/* Without an editable runner the page banner says why. */}
      {editable && (
        <>
          {groups.model.length > 0 && (
            <PrimaryBlock icon={Cpu}>{runnerForm(groups.model)}</PrimaryBlock>
          )}
          {groups.prompt.length > 0 && (
            <PrimaryBlock
              icon={ScrollText}
              title={t('asbot.digitalEmployees.persona')}
              hint={t('asbot.digitalEmployees.personaHint')}
              action={
                canManage ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={insertIdentity}
                  >
                    <Sparkles />
                    {t('asbot.digitalEmployees.insertIdentity')}
                  </Button>
                ) : undefined
              }
            >
              {runnerForm(groups.prompt, renderPrompt)}
            </PrimaryBlock>
          )}
          {groups.knowledge.length > 0 && (
            <PrimaryBlock icon={BookOpen}>
              {runnerForm(groups.knowledge)}
              {groups.retrieval.length > 0 && (
                <RetrievalSettings label={t(ck('retrieval'))}>
                  {runnerForm(groups.retrieval)}
                </RetrievalSettings>
              )}
            </PrimaryBlock>
          )}
        </>
      )}

      <SettingGroup title={t('asbot.digitalEmployees.toolsAndWorkbench')}>
        {processor && (
          <SettingRow
            id="tools"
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
              <dl className="grid grid-cols-1 gap-2 @md:grid-cols-3">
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenProcessor}
            >
              <Settings />
              {t('asbot.digitalEmployees.manageTools')}
            </Button>
          </SettingRow>
        )}
        {/* The bot's settings are masked for members without manage rights. */}
        {!canManage ? (
          <p
            className="px-4 py-3 text-sm text-muted-foreground"
            data-testid="digital-employee-masked"
          >
            {t('asbot.digitalEmployees.needsManage')}
          </p>
        ) : (
          adapterSchema.length > 0 && (
            <>
              <SettingRow
                id="workbench"
                defaultOpen={
                  window.location.hash === '#' + EMPLOYEE_AVATAR_ANCHOR
                }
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
            </>
          )
        )}
      </SettingGroup>

      {processor && (
        <p className="text-xs text-muted-foreground">
          {t('asbot.digitalEmployees.moreSettings')}{' '}
          <button
            type="button"
            onClick={onOpenProcessor}
            className="text-primary hover:underline"
          >
            {t('asbot.digitalEmployees.openProcessor')}
          </button>
        </p>
      )}
    </>
  );
}
