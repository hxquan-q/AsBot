import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Info, Loader2, Plus, Trash2 } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  Adapter,
  PluginProcessorBinding,
  Bot,
  EventBinding,
} from '@/app/infra/entities/api';
import type { ScheduledTask } from '@/app/infra/entities/schedule';
import { showBotError } from '@/app/home/bots/bot-error';
import { routeConditionSummary } from '@/app/home/bots/components/bot-form/message-policy';
import { BEHAVIOR_PRESETS } from '@/app/home/components/event-patterns/behavior-presets';
import EventSelectOptionContent from '@/app/home/components/event-patterns/EventSelectOptionContent';
import {
  eventPatternCovers,
  eventPatternLabel,
} from '@/app/home/components/event-patterns/event-pattern-groups';
import { ChannelOption } from '@/app/home/components/entity-select/EntityOptions';
import ScheduleEditor from '@/app/home/schedules/ScheduleEditor';
import ScheduleRow from '@/app/home/schedules/ScheduleRow';
import ScheduleSheet from '@/app/home/schedules/ScheduleSheet';
import { useScheduleOperations } from '@/app/home/schedules/useScheduleOperations';
import {
  matchesScheduleSearch,
  type ScheduleDraft,
} from '@/app/home/schedules/helpers';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ClearableInput } from '@/components/ui/clearable-input';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { SectionHeader } from '@/app/home/components/setting-row/SettingRow';
import { saveRoutes } from './actions';
import WorkflowListeners, {
  isListener,
} from '../bots/components/bot-form/WorkflowListeners';
import {
  type LoadedProcessor,
  MESSAGE_EVENT,
  channelBots,
  isDigitalEmployee,
  sendsMessagesTo,
  eventTriggers,
  isEmployeeSchedule,
  linkedWorkflowIds,
  triggerBots,
} from './model';

export function eventRuleButtonId(channelId: string, bindingId: string) {
  return `event-rule-${encodeURIComponent(channelId)}:${encodeURIComponent(bindingId)}`;
}

/**
 * What makes the digital employee work without being asked: schedules that
 * run it or have one of its channels act, and its channels' events other
 * than messages.
 */
export default function TriggersTab({
  bot,
  bots,
  processor,
  adapters,
  onOpenWorkflow,
  canManage,
  onChanged,
  onOpenSettings,
}: {
  bot: Bot;
  bots: Bot[];
  processor: LoadedProcessor | null;
  adapters: Adapter[] | null;
  onOpenWorkflow: (uuid: string, startId?: string) => void;
  canManage: boolean;
  /** Reloads the bots after an event trigger changed. */
  onChanged: () => void;
  onOpenSettings: (uuid: string, bindingId?: string) => void;
}) {
  const channels = channelBots(bots, bot);
  const sources = [
    bots.find((item) => item.uuid === bot.uuid) ?? bot,
    ...channels,
  ];
  const ids = linkedWorkflowIds(sources);
  const [params, setParams] = useSearchParams();
  const selected = params.get('listenerChannel') ?? bot.uuid;
  const [saving, setSaving] = useState(false);
  const source = sources.find((item) => item.uuid === selected);
  function selectSource(uuid: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (uuid === bot.uuid) next.delete('listenerChannel');
        else next.set('listenerChannel', uuid);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }
  const { t } = useTranslation();
  async function saveListeners(next: PluginProcessorBinding[]) {
    if (!canManage || saving || !source) return;
    setSaving(true);
    try {
      await httpClient.updateBot(source.uuid!, {
        plugin_processors: next,
        expected_plugin_processors: source.plugin_processors ?? [],
      });
      toast.success(t('asbot.digitalEmployees.saved'));
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
    } finally {
      await onChanged();
      setSaving(false);
    }
  }
  return (
    <>
      <SchedulesSection
        bot={bot}
        processor={processor}
        channels={channels}
        canManage={canManage}
        workflowIds={ids}
        onOpenWorkflow={onOpenWorkflow}
      />
      <section
        aria-label={t('workflows.listeners.title')}
        className="space-y-3"
        data-testid="employee-workflow-listeners"
      >
        <SectionHeader
          title={t('workflows.listeners.title')}
          hint={t('workflows.listeners.description')}
        />
        {(sources.length > 1 || !source) && (
          <Select
            value={source?.uuid ?? ''}
            onValueChange={selectSource}
            disabled={saving}
          >
            <SelectTrigger
              className="w-full whitespace-normal text-start data-[size=default]:h-auto min-h-9 sm:max-w-sm [&_[data-slot=select-value]]:min-w-0"
              aria-label={t('asbot.digitalEmployees.triggerChannel')}
            >
              <SelectValue
                placeholder={t('asbot.digitalEmployees.selectListenerChannel')}
              />
            </SelectTrigger>
            <SelectContent>
              {sources.map((item) => (
                <SelectItem key={item.uuid} value={item.uuid!}>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                    <ChannelOption channel={item} />
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t('asbot.digitalEmployees.workflowSubscriptionsCount', {
                        count: (item.plugin_processors ?? []).filter(isListener)
                          .length,
                      })}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {sources.length === 1 && source?.enable === false && (
          <div className="text-sm">
            <ChannelOption channel={source} />
          </div>
        )}
        {source && (
          <fieldset className="min-w-0" disabled={saving} aria-busy={saving}>
            <WorkflowListeners
              channelId={source.uuid}
              value={source.plugin_processors ?? []}
              onChange={(next) => void saveListeners(next)}
              onEdit={onOpenWorkflow}
              readOnly={!canManage}
              routed={Array.from(
                new Set(
                  (source.event_bindings ?? []).flatMap((binding) =>
                    binding.target_type === 'workflow' && binding.target_uuid
                      ? [binding.target_uuid]
                      : [],
                  ),
                ),
              )}
            />
          </fieldset>
        )}
      </section>
      <EventsSection
        botId={bot.uuid!}
        processor={processor}
        bots={bots}
        channels={channels}
        adapters={adapters}
        canManage={canManage}
        onOpenSettings={onOpenSettings}
        onChanged={onChanged}
      />
    </>
  );
}

function useListSearch(key: 'scheduleSearch' | 'eventSearch') {
  const [params, setParams] = useSearchParams();
  const [usedSearch, setUsedSearch] = useState(false);
  const query = params.get(key) ?? '';
  function setQuery(value: string) {
    setUsedSearch(true);
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true, preventScrollReset: true, flushSync: true },
    );
  }
  return { query, setQuery, usedSearch };
}

function SchedulesSection({
  workflowIds,
  onOpenWorkflow,
  bot,
  processor,
  channels,
  canManage,
}: {
  bot: Bot;
  processor: LoadedProcessor | null;
  channels: Bot[];
  workflowIds: Set<string>;
  onOpenWorkflow: (uuid: string, startId?: string) => void;
  canManage: boolean;
}) {
  const { t } = useTranslation();

  const [tasks, setTasks] = useState<ScheduledTask[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const latestLoad = useRef(0);
  const section = useRef<HTMLElement>(null);
  const sheetOpener = useRef<HTMLButtonElement>(null);
  const createTrigger = useRef<HTMLButtonElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetTab, setSheetTab] = useState<'overview' | 'runs'>('overview');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduledTask | null>(null);

  const load = useCallback(async () => {
    const request = ++latestLoad.current;
    try {
      const response = await httpClient.getSchedules();
      if (request !== latestLoad.current) return;
      setTasks(response.schedules ?? []);
      setLoadFailed(false);
    } catch {
      if (request === latestLoad.current) setLoadFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const edit = useCallback(
    (task: ScheduledTask) => {
      // A workflow's start step owns its schedule and action.
      if (task.owner_type === 'workflow' && task.owner_ref) {
        const start =
          (task.action_spec as { start_step_id?: string }).start_step_id ??
          task.owner_key;
        if (start) onOpenWorkflow(task.owner_ref, start);
        else toast.error(t('workflows.loadError'));

        return;
      }
      setEditing(task);
      setEditorOpen(true);
    },
    [onOpenWorkflow, t],
  );
  const showRuns = useCallback(
    (task: ScheduledTask, opener: HTMLButtonElement | null) => {
      sheetOpener.current = opener;
      setSheetTab('runs');
      setOpenId(task.uuid);
    },
    [],
  );
  const { operations, version, bump, dialog } = useScheduleOperations({
    load,
    edit,
    runs: showRuns,
    onRemoved: (task) => {
      if (openId === task.uuid) setOpenId(null);
    },
  });

  const agentUuid =
    processor?.ref.kind === 'agent' && !processor.legacy
      ? processor.ref.uuid
      : null;
  const channelUuids = channels.map((channel) => channel.uuid!);
  const related = (tasks ?? []).filter(
    (task) =>
      task.status !== 'archived' &&
      isEmployeeSchedule(
        task,
        processor?.ref.uuid ?? null,
        [bot.uuid!, ...channelUuids],
        workflowIds,
      ),
  );
  const { query, setQuery, usedSearch } = useListSearch('scheduleSearch');
  const needle = query.trim().toLowerCase();
  const visible = related.filter((task) => matchesScheduleSearch(task, needle));
  const openTask = related.find((task) => task.uuid === openId) ?? null;

  // A Chat cannot run on its own, only answer in a chat; the business
  // system cannot be written to first, so it is never a delivery target.
  const actionTypes: ScheduleDraft['action_type'][] = agentUuid
    ? ['agent', 'conversation']
    : ['conversation'];
  const canCreate = canManage && (agentUuid !== null || channels.length > 0);
  // A new task runs the Agent and keeps the result, or answers in a channel.
  const initialDraft: Partial<ScheduleDraft> = {
    name: t('asbot.digitalEmployees.scheduleName', { name: bot.name }),
    processor_mode: 'route',
    bot_uuid:
      (channels.find((channel) => channel.enable !== false) ?? channels[0])
        ?.uuid ?? '',
    ...(agentUuid
      ? { action_type: 'agent', agent_uuid: agentUuid }
      : { action_type: 'conversation' }),
  };

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={t('asbot.digitalEmployees.schedulesTitle')}
      className="space-y-3"
    >
      <SectionHeader
        title={t('asbot.digitalEmployees.schedulesTitle')}
        hint={t('asbot.digitalEmployees.schedulesHint')}
        action={
          canManage ? (
            <Button
              type="button"
              size="sm"
              disabled={!canCreate}
              ref={createTrigger}
              onClick={() => {
                setEditing(null);
                setEditorOpen(true);
              }}
            >
              <Plus />
              {t('asbot.digitalEmployees.addSchedule')}
            </Button>
          ) : undefined
        }
      />
      {processor?.ref.kind === 'pipeline' && (
        <Alert>
          <Info />
          <AlertDescription>
            {t(
              channels.length
                ? 'asbot.digitalEmployees.schedulesChatOnlyChannels'
                : 'asbot.digitalEmployees.schedulesChatNeedsChannel',
            )}
          </AlertDescription>
        </Alert>
      )}
      {!loadFailed &&
        tasks &&
        (related.length > 1 || query !== '' || usedSearch) && (
          <ClearableInput
            type="search"
            value={query}
            aria-label={t('schedules.searchPlaceholder')}
            placeholder={t('schedules.searchPlaceholder')}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        )}
      {loadFailed ? (
        <div
          role="alert"
          className="flex items-center gap-3 text-sm text-muted-foreground"
        >
          {t('schedules.loadFailed')}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              section.current?.focus({ preventScroll: true });
              setTasks(null);
              setLoadFailed(false);
              void load();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : tasks === null ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          {t('common.loading')}
        </p>
      ) : visible.length === 0 ? (
        <p
          role="status"
          className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground"
        >
          {t(
            related.length
              ? 'schedules.empty'
              : 'asbot.digitalEmployees.noSchedules',
          )}
        </p>
      ) : (
        <ul
          className="divide-y overflow-hidden rounded-lg border bg-card"
          aria-label={t('asbot.digitalEmployees.schedulesTitle')}
        >
          {visible.map((task) => (
            <ScheduleRow
              key={task.uuid}
              task={task}
              canManage={canManage}
              operations={operations}
              onOpen={(item, opener) => {
                sheetOpener.current = opener;
                setSheetTab('overview');
                setOpenId(item.uuid);
              }}
            />
          ))}
        </ul>
      )}

      <ScheduleSheet
        returnFocusRef={sheetOpener}
        task={openTask}
        onOpenWorkflow={edit}
        open={!!openTask}
        onOpenChange={(open) => !open && setOpenId(null)}
        tab={sheetTab}
        onTabChange={setSheetTab}
        canManage={canManage}
        operations={operations}
        version={version}
      />
      <ScheduleEditor
        returnFocusRef={editing ? undefined : createTrigger}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        task={editing}
        initialDraft={initialDraft}
        limits={{
          actionTypes,
          bots: (item) => channelUuids.includes(item.uuid ?? ''),
          agents: (item) => item.uuid === agentUuid,
        }}
        onSaved={() => {
          void load();
          bump();
        }}
      />
      {dialog}
    </section>
  );
}

function EventsSection({
  processor,
  botId,
  bots,
  channels,
  adapters,
  canManage,
  onChanged,
  onOpenSettings,
}: {
  botId: string;
  processor: LoadedProcessor | null;
  bots: Bot[];
  channels: Bot[];
  adapters: Adapter[] | null;
  canManage: boolean;
  onChanged: () => void;
  onOpenSettings: (uuid: string, bindingId?: string) => void;
}) {
  const { t } = useTranslation();
  const addTrigger = useRef<HTMLButtonElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [pending, setPending] = useState<EventBinding | null>(null);
  const { query, setQuery, usedSearch } = useListSearch('eventSearch');
  const needle = query.trim().toLowerCase();
  // Only an Agent takes events other than messages.
  const agent = processor?.ref.kind === 'agent' ? processor : null;
  // Also triggers on a bot whose messages went to another employee since.
  const rows = agent
    ? triggerBots(bots, agent.ref).flatMap((channel) =>
        eventTriggers(channel, agent.ref).map((binding) => ({
          channel,
          binding,
          label: eventPatternLabel(binding.event_pattern, t),
          note: binding.description?.trim(),
          conditions: binding.filters?.length
            ? routeConditionSummary(binding, t)
            : '',
        })),
      )
    : [];
  const visible = rows.filter(({ channel, binding, label, note, conditions }) =>
    [channel.name, binding.event_pattern, label, note, conditions].some(
      (value) => value?.toLowerCase().includes(needle),
    ),
  );

  async function change(
    channel: Bot,
    binding: EventBinding,
    enabled: boolean | null,
  ) {
    if (!agent || !binding.id) return;
    setPending(binding);
    try {
      const { bot: latest } = await httpClient.getBot(channel.uuid!);
      const current = eventTriggers(latest, agent.ref).find(
        (item) => item.id === binding.id,
      );
      if (
        isDigitalEmployee(latest) ||
        !current ||
        current.event_pattern !== binding.event_pattern
      ) {
        toast.info(t('asbot.digitalEmployees.triggerOptionsChanged'));
        return;
      }
      const bindings = latest.event_bindings ?? [];
      const applied = await saveRoutes(
        channel.uuid!,
        enabled === null
          ? bindings.filter((item) => item !== current)
          : bindings.map((item) =>
              item === current ? { ...item, enabled } : item,
            ),
      );
      if (applied)
        toast.success(
          t(
            enabled !== null
              ? 'asbot.digitalEmployees.saved'
              : 'asbot.digitalEmployees.triggerRemoved',
          ),
        );
      else toast.warning(t('asbot.digitalEmployees.savedNotApplied'));
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
    } finally {
      setPending(null);
      onChanged();
    }
  }

  return (
    <section
      aria-label={t('asbot.digitalEmployees.eventsTitle')}
      className="space-y-3"
    >
      <SectionHeader
        title={t('asbot.digitalEmployees.eventsTitle')}
        hint={t('asbot.digitalEmployees.eventsHint')}
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenSettings(botId)}
            >
              {t(
                canManage
                  ? 'asbot.digitalEmployees.editRoutes'
                  : 'asbot.digitalEmployees.viewRoutes',
              )}
            </Button>
            {canManage && agent && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={channels.length === 0 || adapters === null}
                ref={addTrigger}
                onClick={() => setAddOpen(true)}
              >
                <Plus />
                {t('asbot.digitalEmployees.addEventTrigger')}
              </Button>
            )}
          </div>
        }
      />
      {agent && (rows.length > 1 || query !== '' || usedSearch) && (
        <ClearableInput
          type="search"
          value={query}
          aria-label={t('asbot.digitalEmployees.searchEvents')}
          placeholder={t('asbot.digitalEmployees.searchEvents')}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      )}
      {!agent ? (
        <Alert>
          <Info />
          <AlertDescription>
            {t(
              processor
                ? 'asbot.digitalEmployees.eventsNeedAgent'
                : 'asbot.digitalEmployees.channelsNeedProcessor',
            )}
          </AlertDescription>
        </Alert>
      ) : visible.length === 0 ? (
        <p
          role="status"
          className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground"
        >
          {t(
            rows.length
              ? 'sidebar.searchEmpty'
              : channels.length === 0
                ? 'asbot.digitalEmployees.eventsNeedChannel'
                : 'asbot.digitalEmployees.noEventTriggers',
          )}
        </p>
      ) : (
        <ul
          className="divide-y overflow-hidden rounded-lg border bg-card"
          aria-label={t('asbot.digitalEmployees.eventsTitle')}
        >
          {visible.map(({ channel, binding, label, note, conditions }) => {
            const actionName = [label, channel.name, note, conditions]
              .filter(Boolean)
              .join(' · ');
            return (
              <li
                key={`${channel.uuid}:${binding.id}`}
                data-testid="event-trigger-row"
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
              >
                <div className="min-w-0 flex-1 basis-48 space-y-0.5">
                  <div className="text-sm font-medium">
                    <EventSelectOptionContent
                      event={binding.event_pattern}
                      label={label}
                    />
                  </div>
                  {note && (
                    <p className="text-sm [overflow-wrap:anywhere]">{note}</p>
                  )}
                  {conditions && (
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {conditions}
                    </p>
                  )}
                  <div className="text-xs text-muted-foreground">
                    <ChannelOption channel={channel} />
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    id={
                      binding.id && eventRuleButtonId(channel.uuid!, binding.id)
                    }
                    aria-label={
                      canManage
                        ? t('asbot.digitalEmployees.editEventTrigger', {
                            name: actionName,
                          })
                        : [t('bots.viewDetails'), actionName].join(' · ')
                    }
                    onClick={() => onOpenSettings(channel.uuid!, binding.id)}
                  >
                    {t(canManage ? 'common.edit' : 'bots.viewDetails')}
                  </Button>
                  <Switch
                    checked={binding.enabled !== false}
                    disabled={!canManage || !binding.id || pending !== null}
                    aria-label={t('asbot.digitalEmployees.enableTrigger', {
                      name: actionName,
                    })}
                    onCheckedChange={(checked) =>
                      void change(channel, binding, checked)
                    }
                  />
                  {canManage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      disabled={!binding.id || pending !== null}
                      aria-label={t('asbot.digitalEmployees.removeTrigger', {
                        name: actionName,
                      })}
                      onClick={() => void change(channel, binding, null)}
                    >
                      {pending === binding ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <Trash2 />
                      )}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {agent && adapters && addOpen && (
        <AddEventTriggerDialog
          open
          onOpenChange={setAddOpen}
          returnFocus={() => addTrigger.current?.focus()}
          agent={agent}
          channels={channels}
          adapters={adapters}
          onChanged={onChanged}
        />
      )}
    </section>
  );
}

function AddEventTriggerDialog({
  open,
  onOpenChange,
  returnFocus,
  agent,
  channels,
  adapters,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: () => void;
  agent: LoadedProcessor;
  channels: Bot[];
  adapters: Adapter[];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const channelId = useId(),
    eventId = useId();
  const supported = agent.agent.supported_event_patterns ??
    agent.agent.capability?.supported_event_patterns ?? ['*'];
  function availableEvents(channel: Bot) {
    const bound = new Set(
      eventTriggers(channel, agent.ref).map((binding) => binding.event_pattern),
    );
    // Concrete events the platform sends besides messages, that the Agent
    // takes and the channel does not hand to it yet.
    return (
      adapters.find((item) => item.name === channel.adapter)?.spec
        .supported_events ?? []
    ).filter(
      (item) =>
        item !== MESSAGE_EVENT &&
        item !== '*' &&
        !item.endsWith('.*') &&
        !bound.has(item) &&
        supported.some((pattern) => eventPatternCovers(pattern, item)),
    );
  }
  const choices = channels.map((channel) => ({
    channel,
    events: availableEvents(channel),
  }));
  const [channelUuid, setChannelUuid] = useState(
    () =>
      (
        choices.find(
          ({ channel, events }) => channel.enable !== false && events.length,
        ) ??
        choices.find(({ events }) => events.length) ??
        choices[0]
      )?.channel.uuid ?? '',
  );
  const [event, setEvent] = useState('');
  const [saving, setSaving] = useState(false);
  const choice = choices.find((item) => item.channel.uuid === channelUuid);
  const channel = choice?.channel,
    events = choice?.events ?? [];
  const canAdd = !!channel && events.includes(event);
  const preset = BEHAVIOR_PRESETS.find((item) => item.eventType === event);

  async function add() {
    if (!channel || !canAdd || saving) return;
    setSaving(true);
    try {
      const { bot: latest } = await httpClient.getBot(channel.uuid!);
      if (
        isDigitalEmployee(latest) ||
        !sendsMessagesTo(latest, agent.ref) ||
        latest.adapter !== channel.adapter ||
        !availableEvents(latest).includes(event)
      ) {
        toast.info(t('asbot.digitalEmployees.triggerOptionsChanged'));
        onChanged();
        onOpenChange(false);
        return;
      }
      const applied = await saveRoutes(channel.uuid!, [
        ...(latest.event_bindings ?? []),
        {
          event_pattern: event,
          target_type: 'agent',
          target_uuid: agent.ref.uuid,
          filters: [],
          priority: 0,
          enabled: true,
        },
      ]);
      if (applied) toast.success(t('asbot.digitalEmployees.triggerAdded'));
      else toast.warning(t('asbot.digitalEmployees.savedNotApplied'));
      onChanged();
      onOpenChange(false);
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnFocus();
        }}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>
            {t('asbot.digitalEmployees.addEventTrigger')}
          </DialogTitle>
          <DialogDescription>
            {t('asbot.digitalEmployees.addEventTriggerDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={channelId}>
              {t('asbot.digitalEmployees.triggerChannel')}
            </Label>
            <Select
              disabled={saving}
              value={channelUuid}
              onValueChange={(value) => {
                setChannelUuid(value);
                setEvent('');
              }}
            >
              <SelectTrigger
                id={channelId}
                className="w-full"
                aria-label={t('asbot.digitalEmployees.triggerChannel')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {choices.map(({ channel: item, events: options }) => (
                  <SelectItem
                    key={item.uuid}
                    value={item.uuid!}
                    description={
                      options.length
                        ? undefined
                        : t('asbot.digitalEmployees.noEventsToAdd')
                    }
                  >
                    <ChannelOption channel={item} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={events.length ? eventId : undefined}>
              {t('asbot.digitalEmployees.triggerEvent')}
            </Label>
            {events.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('asbot.digitalEmployees.noEventsToAdd')}
              </p>
            ) : (
              <Select
                disabled={saving}
                value={canAdd ? event : ''}
                onValueChange={setEvent}
              >
                <SelectTrigger
                  id={eventId}
                  className="w-full"
                  aria-label={t('asbot.digitalEmployees.triggerEvent')}
                >
                  <SelectValue
                    placeholder={t('asbot.digitalEmployees.chooseEvent')}
                  />
                </SelectTrigger>
                <SelectContent>
                  {events.map((item) => (
                    <SelectItem key={item} value={item}>
                      <EventSelectOptionContent
                        event={item}
                        label={eventPatternLabel(item, t)}
                      />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {canAdd && preset && (
              <p className="text-xs text-muted-foreground">
                {t(preset.descriptionKey)}
              </p>
            )}
          </div>
          <Alert>
            <Info />
            <AlertDescription>
              {t('asbot.digitalEmployees.eventsPersonaHint')}
            </AlertDescription>
          </Alert>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!canAdd || saving}
            onClick={() => void add()}
          >
            {saving && <Loader2 className="animate-spin" />}
            {t('asbot.digitalEmployees.addEventTriggerSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
