import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { backendClient } from '@/app/infra/http';
import type { ScheduleEditorLimits } from './ScheduleEditor';
import {
  ChannelOption,
  ProcessorOption,
} from '@/app/home/components/entity-select/EntityOptions';
import { formatDateTime, sessionTarget, type ScheduleDraft } from './helpers';
import { ACTION_ICONS, Choice, Field } from './parts';
import ProactiveNotice from '@/app/home/components/proactive/ProactiveNotice';

const KINDS = ['conversation', 'bot_message', 'agent'] as const;

type Set = <K extends keyof ScheduleDraft>(
  key: K,
  value: ScheduleDraft[K],
) => void;

/** Chats this bot talked in recently, to pick a target without typing IDs. */
function RecentChats({
  botUuid,
  onPick,
}: {
  botUuid: string;
  onPick: (target: { target_type: string; target_id: string }) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<
    Array<{ type: string; id: string; label: string; last: string }>
  >([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || !botUuid) return;
    let cancelled = false;
    backendClient
      .getBotSessions(botUuid, { limit: 50, offset: 0 })
      .then(({ sessions: rows }) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const items = [];
        for (const row of rows) {
          const target = sessionTarget(row.session_id);
          if (!target) continue;
          const key = `${target.target_type}_${target.target_id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          items.push({
            type: target.target_type,
            id: target.target_id,
            label:
              target.target_type === 'person' && row.user_name
                ? row.user_name
                : target.target_id,
            last: row.last_activity,
          });
        }
        setSessions(items);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [botUuid, open, attempt]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setStatus('loading');
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          disabled={!botUuid}
          title={t('schedules.recentChats')}
        >
          <History className="size-4" />
          <span className="hidden sm:inline">{t('schedules.recentChats')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        {status === 'failed' ? (
          <div className="flex items-center justify-between gap-2 p-3 text-sm">
            <span role="alert">
              {t('adminNav.list.sourceUnavailable', {
                source: t('schedules.recentChats'),
              })}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setStatus('loading');
                setAttempt((value) => value + 1);
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <Command>
            <CommandInput
              autoFocus={attempt > 0}
              aria-label={t('common.search')}
              placeholder={t('common.search')}
            />
            <CommandList className="max-h-72">
              {status === 'loading' ? (
                <div
                  role="status"
                  aria-label={t('common.loading')}
                  className="flex justify-center p-4"
                >
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <>
                  <CommandEmpty>
                    {t(
                      sessions.length
                        ? 'sidebar.searchEmpty'
                        : 'schedules.noRecentChats',
                    )}
                  </CommandEmpty>
                  <CommandGroup>
                    {sessions.map((item) => (
                      <CommandItem
                        key={`${item.type}_${item.id}`}
                        value={`${item.type}_${item.id} ${item.label}`}
                        onSelect={() => {
                          onPick({
                            target_type: item.type,
                            target_id: item.id,
                          });
                          setOpen(false);
                        }}
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate">
                            {item.type === 'group'
                              ? t('schedules.targetGroup')
                              : t('schedules.targetPerson')}{' '}
                            · {item.label}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {item.label !== item.id && `${item.id} · `}
                            {formatDateTime(item.last)}
                          </span>
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}

const loadAgents = async () => (await backendClient.getAgents()).agents ?? [];
const loadBots = async () => (await backendClient.getBots()).bots ?? [];

function useScheduleOptions<T>(load: () => Promise<T[]>) {
  const [items, setItems] = useState<T[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    load()
      .then((rows) => {
        if (active) {
          setItems(rows);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (active) setStatus('failed');
      });
    return () => {
      active = false;
    };
  }, [load, attempt]);

  function retry() {
    setStatus('loading');
    setAttempt((n) => n + 1);
  }
  return { items, status, retry };
}

/** "What to do" for schedules created on this page. */
export default function ActionFields({
  draft,
  set,
  limits,
}: {
  draft: ScheduleDraft;
  set: Set;
  limits?: ScheduleEditorLimits;
}) {
  const { t } = useTranslation();
  const agentCatalog = useScheduleOptions(loadAgents);
  const botCatalog = useScheduleOptions(loadBots);
  const agents = limits?.agents
    ? agentCatalog.items.filter(limits.agents)
    : agentCatalog.items;
  const bots = limits?.bots
    ? botCatalog.items.filter(limits.bots)
    : botCatalog.items;
  const kinds = limits?.actionTypes ?? KINDS;
  function catalogNotice(
    label: string,
    catalog: Pick<typeof botCatalog, 'status' | 'retry'>,
  ) {
    if (catalog.status === 'loading')
      return (
        <p role="status" className="text-sm text-muted-foreground">
          {t('common.loading')}
        </p>
      );
    return (
      <div className="flex items-center gap-2 text-sm">
        <span role="alert">
          {t('adminNav.list.sourceUnavailable', { source: label })}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={catalog.retry}
        >
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  const inChat = draft.action_type !== 'agent';
  function changeTargetScope(field: 'bot_uuid' | 'target_type', value: string) {
    if (value === draft[field]) return;
    set(field, value);
    set('target_id', '');
  }
  const agentOptions = agents
    .filter(
      (agent) => agent.kind === 'agent' || agent.kind === 'event_processor',
    )
    .map((agent) => ({
      value: agent.uuid || '',
      label: (
        <ProcessorOption
          kind={agent.kind}
          emoji={agent.emoji}
          name={agent.name}
        />
      ),
    }));
  const agentPicker = (
    <Field label={t('schedules.agent')}>
      {agentCatalog.status !== 'ready' ? (
        catalogNotice(t('schedules.agent'), agentCatalog)
      ) : (
        <Choice
          label={t('schedules.agent')}
          value={draft.agent_uuid}
          onChange={(value) => set('agent_uuid', value)}
          placeholder={t('schedules.selectAgent')}
          options={agentOptions}
        />
      )}
    </Field>
  );

  return (
    <>
      <div
        role="radiogroup"
        aria-label={t('schedules.action')}
        className={cn(
          'grid gap-2',
          kinds.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
        )}
      >
        {kinds.map((type) => {
          const Icon = ACTION_ICONS[type];
          const active = draft.action_type === type;
          return (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => set('action_type', type)}
              className={cn(
                'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                active
                  ? 'border-primary bg-primary/5 ring-1 ring-primary'
                  : 'hover:bg-muted/50',
              )}
            >
              <Icon
                className={cn(
                  'mt-0.5 size-4 shrink-0',
                  active ? 'text-primary' : 'text-muted-foreground',
                )}
              />
              <span>
                <span className="block text-sm font-medium">
                  {t(`schedules.kinds.${type}.title`)}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t(`schedules.kinds.${type}.hint`)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {inChat && (
        <div className="grid gap-4 rounded-lg border bg-muted/20 p-4">
          <Field label={t('schedules.bot')}>
            {botCatalog.status !== 'ready' ? (
              catalogNotice(t('schedules.bot'), botCatalog)
            ) : bots.length ? (
              <Choice
                label={t('schedules.bot')}
                value={draft.bot_uuid}
                onChange={(value) => changeTargetScope('bot_uuid', value)}
                placeholder={t('schedules.selectBot')}
                options={bots.map((bot) => ({
                  value: bot.uuid || '',
                  label: <ChannelOption channel={bot} />,
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('schedules.noBots')}
              </p>
            )}
          </Field>
          <ProactiveNotice
            adapter={bots.find((bot) => bot.uuid === draft.bot_uuid)?.adapter}
            className="-mt-2"
          />
          <Field
            label={
              draft.action_type === 'conversation'
                ? t('schedules.inChat')
                : t('schedules.sendTo')
            }
            hint={t('schedules.targetHint')}
          >
            <div className="flex gap-2">
              <Choice
                className="w-24 shrink-0"
                label={t('schedules.targetType')}
                value={draft.target_type}
                onChange={(value) => changeTargetScope('target_type', value)}
                options={[
                  { value: 'group', label: t('schedules.targetGroup') },
                  { value: 'person', label: t('schedules.targetPerson') },
                ]}
              />
              <Input
                aria-label={t('schedules.targetId')}
                value={draft.target_id}
                placeholder={t('schedules.targetIdPlaceholder')}
                onChange={(event) => set('target_id', event.target.value)}
              />
              <RecentChats
                key={draft.bot_uuid}
                botUuid={draft.bot_uuid}
                onPick={(target) => {
                  set('target_type', target.target_type);
                  set('target_id', target.target_id);
                }}
              />
            </div>
          </Field>
        </div>
      )}

      {draft.action_type === 'conversation' && (
        <>
          <Field
            label={t('schedules.handledBy')}
            hint={
              draft.processor_mode === 'route'
                ? t('schedules.handledByRouteHint')
                : undefined
            }
          >
            <Choice
              label={t('schedules.handledBy')}
              value={draft.processor_mode}
              onChange={(value) =>
                set('processor_mode', value as ScheduleDraft['processor_mode'])
              }
              options={[
                { value: 'route', label: t('schedules.handledByRoute') },
                { value: 'agent', label: t('schedules.handledByAgent') },
              ]}
            />
          </Field>
          {draft.processor_mode === 'agent' && agentPicker}
        </>
      )}
      {draft.action_type === 'agent' && agentPicker}

      {draft.action_type === 'bot_message' ? (
        <Field label={t('schedules.message')} htmlFor="schedule-message">
          <Textarea
            id="schedule-message"
            rows={4}
            value={draft.message}
            placeholder={t('schedules.messagePlaceholder')}
            onChange={(event) => set('message', event.target.value)}
          />
        </Field>
      ) : (
        <Field
          label={t('schedules.prompt')}
          htmlFor="schedule-prompt"
          hint={
            draft.action_type === 'conversation'
              ? t('schedules.instructionHint')
              : t('schedules.backgroundHint')
          }
        >
          <Textarea
            id="schedule-prompt"
            rows={4}
            value={draft.prompt_template}
            placeholder={
              draft.action_type === 'conversation'
                ? t('schedules.instructionPlaceholder')
                : t('schedules.promptPlaceholder')
            }
            onChange={(event) => set('prompt_template', event.target.value)}
          />
        </Field>
      )}

      {draft.action_type === 'conversation' && (
        <label className="flex items-center justify-between gap-4 rounded-lg border p-3">
          <span>
            <span className="block text-sm font-medium">
              {t('schedules.allowSkip')}
            </span>
            <span className="block text-xs text-muted-foreground">
              {t('schedules.allowSkipHint')}
            </span>
          </span>
          <Switch
            checked={draft.allow_skip}
            onCheckedChange={(value) => set('allow_skip', value)}
            aria-label={t('schedules.allowSkip')}
          />
        </label>
      )}
    </>
  );
}
