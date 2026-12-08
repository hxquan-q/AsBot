import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  CircleHelp,
  Eraser,
  LoaderCircle,
  Play,
  SendHorizontal,
  Square,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { AgentPlatformTool } from '@/app/infra/entities/api';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  eventGroupLabel,
  eventPatternDescription,
  eventPatternLabel,
  groupEventPatterns,
} from '@/app/home/components/event-patterns/event-pattern-groups';
import EventSelectOptionContent from '@/app/home/components/event-patterns/EventSelectOptionContent';
import PluginProcessorTrace from './PluginProcessorTrace';
import AgentExecutionTrace from './AgentExecutionTrace';
import AgentEventDataEditor from './AgentEventDataEditor';
import {
  createDebugEventData,
  debugEventInputText,
  invalidDebugEventField,
  parseDebugEventData,
  processorDebugEventTypes,
} from './debug-event-data';
import { executionSteps, type DebugExecutionEvent } from './debug-execution';

interface AgentDebugPanelProps {
  agentId: string;
  processor?: boolean;
  availableEventTypes: string[];
  platformTools?: AgentPlatformTool[];
  supportedEventPatterns?: string[];
  beforeRun?: () => Promise<boolean>;
  onRunFinished?: () => void;
  hasUnsavedChanges?: boolean;
  onOpenRunnerConfig?: () => void;
  /**
   * `events` edits any event and its data; `chat` is a plain conversation
   * that sends each typed message as a private `message.received`.
   */
  variant?: 'events' | 'chat';
  /** Chat variant: suggested first messages, sent when clicked. */
  starterPrompts?: string[];
}

interface DebugEntry {
  id: string;
  direction: 'input' | 'output' | 'error';
  eventType: string;
  text: string;
  errorCode?: string;
  detail?: string;
  events?: DebugExecutionEvent[];
  finished?: boolean;
}

function createDebugSessionId(agentId: string) {
  const nonce = globalThis.crypto?.randomUUID?.() ?? String(Date.now());
  return `webui:${agentId}:${nonce}`;
}

function matchesEventPattern(pattern: string, eventType: string) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replaceAll('*', '.*')}$`).test(eventType);
}

export default function AgentDebugPanel({
  agentId,
  processor = false,
  availableEventTypes,
  platformTools = [],
  supportedEventPatterns = ['*'],
  beforeRun,
  onRunFinished,
  hasUnsavedChanges = false,
  onOpenRunnerConfig,
  variant = 'events',
  starterPrompts = [],
}: AgentDebugPanelProps) {
  const { t } = useTranslation();
  const toolLabels = Object.fromEntries(
    platformTools.map((tool) => [tool.name, extractI18nObject(tool.label)]),
  );
  const [preset, setPreset] = useState('message.received');
  const [customEventType, setCustomEventType] = useState('custom.event');
  const newEventData = useCallback(
    (type: string) =>
      JSON.stringify(
        createDebugEventData(
          type,
          {
            user: t('agents.debugData.sampleUser'),
            message: t('agents.debugData.sampleMessage'),
            feedback: t('agents.debugData.sampleFeedback'),
          },
          processor,
        ),
        null,
        2,
      ),
    [t, processor],
  );
  const [eventDataText, setEventDataText] = useState(() =>
    newEventData('message.received'),
  );
  const [mockOptionsText, setMockOptionsText] = useState('{}');
  const [running, setRunning] = useState(false);
  const [entries, setEntries] = useState<DebugEntry[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const transcriptRef = useRef<HTMLDivElement>(null);
  const sessionIdRef = useRef(createDebugSessionId(agentId));
  const requestRef = useRef<AbortController | null>(null);
  // Set by Stop while unsaved changes are still being saved before a run.
  const stoppedBeforeRunRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => requestRef.current?.abort(), [agentId]);

  function stop() {
    if (requestRef.current) requestRef.current.abort('user');
    else stoppedBeforeRunRef.current = true;
  }

  useLayoutEffect(() => {
    const transcript = transcriptRef.current;
    if (transcript) {
      transcript.scrollTop = transcript.scrollHeight;
    }
  }, [entries]);

  const eventType = preset === 'custom' ? customEventType.trim() : preset;
  const eventDataValid = parseDebugEventData(eventDataText) !== null;
  const availableEvents = useMemo(() => {
    const concretePatterns = supportedEventPatterns.filter(
      (pattern) => pattern !== '*' && !pattern.endsWith('.*'),
    );
    return Array.from(
      new Set([
        ...(processor ? processorDebugEventTypes : availableEventTypes),
        ...concretePatterns,
      ]),
    )
      .filter((candidate) =>
        supportedEventPatterns.some((pattern) =>
          matchesEventPattern(pattern, candidate),
        ),
      )
      .sort();
  }, [availableEventTypes, supportedEventPatterns, processor]);
  const eventGroups = useMemo(
    () => groupEventPatterns(availableEvents),
    [availableEvents],
  );
  const supportsCustomEvent =
    !processor &&
    supportedEventPatterns.some(
      (pattern) => pattern === '*' || pattern.endsWith('.*'),
    );

  const selectPreset = useCallback(
    (value: string) => {
      setPreset(value);
      setEventDataText(newEventData(value));
    },
    [newEventData],
  );

  useEffect(() => {
    if (
      availableEvents.includes(preset) ||
      (preset === 'custom' && supportsCustomEvent)
    ) {
      return;
    }
    selectPreset(availableEvents[0] ?? 'custom');
  }, [availableEvents, preset, supportsCustomEvent, selectPreset]);

  async function runDebugEvent() {
    if (!eventType) {
      toast.error(t('agents.debugEventTypeRequired'));
      return;
    }
    if (
      !supportedEventPatterns.some((pattern) =>
        matchesEventPattern(pattern, eventType),
      )
    ) {
      toast.error(t('agents.debugUnsupportedEvent'));
      return;
    }

    const eventData = parseDebugEventData(eventDataText);
    if (!eventData) {
      toast.error(t('agents.debugInvalidPayload'));
      return;
    }
    const invalidField = invalidDebugEventField(
      eventType,
      eventData,
      processor,
    );
    if (invalidField) {
      toast.error(
        t('agents.debugData.invalidField', {
          field: t(`agents.debugData.${invalidField.label}`),
        }),
      );
      return;
    }
    const inputText = debugEventInputText(eventType, eventData, processor);
    let mockOptions: Record<string, unknown>;
    try {
      const parsed = JSON.parse(mockOptionsText || '{}');
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
        throw new Error('Mock options must be an object');
      mockOptions = parsed;
    } catch {
      toast.error(t('agents.debugInvalidMock'));
      return;
    }
    await execute(eventType, inputText, eventData, mockOptions);
  }

  /** The chat variant sends a typed message as a private `message.received`. */
  async function sendChatMessage(raw: string) {
    const text = raw.trim();
    if (!text || running) return;
    // Typing goes on in the composer, also after a starter or Send click.
    composerRef.current?.focus();
    const eventData = createDebugEventData('message.received', {
      user: t('agents.debugData.sampleUser'),
      message: text,
      feedback: '',
    });
    await execute('message.received', text, eventData, {}, () =>
      setChatDraft(''),
    );
  }

  /** Starts a new conversation with an empty transcript. */
  function clearConversation() {
    sessionIdRef.current = createDebugSessionId(agentId);
    setEntries([]);
  }

  async function execute(
    eventType: string,
    inputText: string,
    eventData: Record<string, unknown>,
    mockOptions: Record<string, unknown>,
    onStarted?: () => void,
  ) {
    stoppedBeforeRunRef.current = false;
    setRunning(true);
    if (hasUnsavedChanges && beforeRun && !(await beforeRun())) {
      setRunning(false);
      return;
    }
    if (stoppedBeforeRunRef.current) {
      setRunning(false);
      return;
    }
    onStarted?.();

    const requestId = globalThis.crypto?.randomUUID?.() ?? String(Date.now());
    const controller = new AbortController();
    requestRef.current = controller;
    const outputId = `execution:${requestId}`;
    setEntries((current) => [
      ...current,
      {
        id: `input:${requestId}`,
        direction: 'input',
        eventType,
        text: inputText.trim() || JSON.stringify(eventData, null, 2),
      },
    ]);
    try {
      const result = await httpClient.streamDebugAgent(
        agentId,
        {
          event_type: eventType,
          text: inputText.trim(),
          data: eventData,
          mock: mockOptions,
          conversation_id: sessionIdRef.current,
        },
        (event) => {
          if (controller.signal.aborted) return;
          setEntries((current) => {
            const existing = current.find((entry) => entry.id === outputId);
            if (existing)
              return current.map((entry) =>
                entry.id === outputId
                  ? { ...entry, events: [...(entry.events ?? []), event] }
                  : entry,
              );
            return [
              ...current,
              {
                id: outputId,
                direction: 'output',
                eventType,
                text: '',
                events: [event],
              },
            ];
          });
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setEntries((current) =>
        current.some((entry) => entry.id === outputId)
          ? current.map((entry) =>
              entry.id === outputId
                ? {
                    ...entry,
                    finished: true,
                    text:
                      processor ||
                      executionSteps(entry.events ?? []).some(
                        (step) =>
                          step.kind === 'tool' || step.text || step.reasoning,
                      )
                        ? ''
                        : result.final_text || t('agents.debugNoTextOutput'),
                  }
                : entry,
            )
          : [
              ...current,
              {
                id: outputId,
                direction: 'output',
                eventType,
                text: result.final_text || t('agents.debugNoTextOutput'),
              },
            ],
      );
    } catch (error) {
      if (controller.signal.aborted) {
        if (controller.signal.reason === 'user') {
          setEntries((current) => [
            ...current.map((entry) =>
              entry.id === outputId ? { ...entry, finished: true } : entry,
            ),
            {
              id: `cancel:${requestId}`,
              direction: 'error',
              eventType,
              text: t('agents.debugCancelled'),
            },
          ]);
        }
        return;
      }
      const errorCode =
        typeof error === 'object' && error && 'code' in error
          ? String((error as { code?: string }).code || '')
          : '';
      const message =
        typeof error === 'object' && error && 'msg' in error
          ? String((error as { msg?: string }).msg || '')
          : t('agents.debugRunFailed');
      const isConfigError = errorCode.endsWith('.config_invalid');
      const isExecutionError = errorCode === 'runner_execution_failed';
      const isTimeout = errorCode === 'runner.timeout';
      const friendlyMessage = isConfigError
        ? t('agents.debugRunnerConfigInvalidDescription', {
            message:
              message === 'api-key is required'
                ? t('agents.debugApiKeyRequired')
                : message,
          })
        : isExecutionError
          ? t('agents.debugRunnerExecutionFailedDescription')
          : isTimeout
            ? t('agents.debugRunnerTimeoutDescription')
            : message || t('agents.debugRunFailed');
      setEntries((current) => [
        ...current.map((entry) =>
          entry.id === outputId ? { ...entry, finished: true } : entry,
        ),
        {
          id: `error:${requestId}`,
          direction: 'error',
          eventType,
          text: friendlyMessage,
          errorCode,
          detail:
            isExecutionError || isTimeout
              ? message || t('agents.debugRunFailed')
              : undefined,
        },
      ]);
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setRunning(false);
        onRunFinished?.();
      }
    }
  }

  // Outputs without any text or steps yet are not shown.
  const visibleEntries = entries.filter(
    (entry) =>
      entry.direction !== 'output' ||
      entry.text ||
      processor ||
      executionSteps(entry.events ?? []).some(
        (step) => step.kind === 'tool' || step.text || step.reasoning,
      ),
  );

  const entryBody = (entry: DebugEntry) => (
    <>
      {entry.events &&
        (processor ? (
          <PluginProcessorTrace events={entry.events} toolLabels={toolLabels} />
        ) : (
          <AgentExecutionTrace
            events={entry.events}
            finished={entry.finished}
            toolLabels={toolLabels}
          />
        ))}
      {entry.text && (
        <pre className="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-sans text-sm leading-relaxed">
          {entry.text}
        </pre>
      )}
      {entry.detail && (
        <Collapsible className="mt-3">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm">
              {t('agents.debugErrorDetails')}
              <ChevronDown className="size-3.5" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-md bg-muted p-2 font-mono text-xs text-muted-foreground">
              {entry.detail}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
      {(entry.errorCode?.endsWith('.config_invalid') ||
        entry.errorCode === 'runner_execution_failed' ||
        entry.errorCode === 'runner.timeout') &&
        onOpenRunnerConfig && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={onOpenRunnerConfig}
          >
            {t('agents.debugReviewRunnerConfig')}
          </Button>
        )}
    </>
  );

  if (variant === 'chat') {
    const lastVisible = visibleEntries[visibleEntries.length - 1];
    return (
      <div className="flex h-full min-h-0 min-w-0 flex-col">
        <div
          ref={transcriptRef}
          className="min-h-0 flex-1 overflow-y-auto p-4"
          data-testid="chat-preview-transcript"
        >
          {entries.length === 0 ? (
            <div className="flex flex-col gap-3 py-4">
              <p className="text-center text-sm text-muted-foreground">
                {t('asbot.chatPreview.empty')}
              </p>
              {starterPrompts.length > 0 && (
                <ul
                  className="flex flex-col gap-2"
                  aria-label={t('asbot.chatPreview.starters')}
                >
                  {starterPrompts.map((prompt, index) => (
                    <li key={index}>
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => void sendChatMessage(prompt)}
                        className="w-full rounded-lg border bg-background px-3 py-2 text-left text-sm transition-colors hover:bg-muted disabled:opacity-50"
                      >
                        {prompt}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleEntries.map((entry) =>
                entry.direction === 'input' ? (
                  <div key={entry.id} className="flex justify-end">
                    <p
                      className="max-w-[85%] whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground"
                      data-testid="chat-preview-message"
                    >
                      {entry.text}
                    </p>
                  </div>
                ) : (
                  <div
                    key={entry.id}
                    className={cn(
                      'min-w-0 rounded-2xl rounded-bl-sm border px-3 py-2',
                      entry.direction === 'error'
                        ? 'border-destructive/40 bg-destructive/5 text-destructive'
                        : 'bg-muted/40',
                    )}
                    data-testid="chat-preview-reply"
                  >
                    {entryBody(entry)}
                  </div>
                ),
              )}
              {running && lastVisible?.direction !== 'output' && (
                <LoaderCircle
                  className="size-4 animate-spin text-muted-foreground"
                  aria-label={t('asbot.chatPreview.thinking')}
                />
              )}
            </div>
          )}
        </div>
        <form
          className="shrink-0 border-t p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void sendChatMessage(chatDraft);
          }}
        >
          <div className="flex items-end gap-2 rounded-lg border bg-background p-1.5 focus-within:ring-2 focus-within:ring-ring/40">
            {entries.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                disabled={running}
                onClick={clearConversation}
                aria-label={t('asbot.chatPreview.clear')}
                title={t('asbot.chatPreview.clear')}
              >
                <Eraser className="size-4" />
              </Button>
            )}
            <Textarea
              ref={composerRef}
              value={chatDraft}
              rows={1}
              // Read-only rather than disabled while running, so it keeps focus.
              readOnly={running}
              aria-disabled={running}
              onChange={(event) => setChatDraft(event.target.value)}
              onKeyDown={(event) => {
                // Enter sends; Shift+Enter and IME composition keep typing.
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.keyCode !== 229
                ) {
                  event.preventDefault();
                  void sendChatMessage(chatDraft);
                }
              }}
              placeholder={t('asbot.chatPreview.placeholder')}
              aria-label={t('asbot.chatPreview.message')}
              className="field-sizing-content max-h-40 min-h-8 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            {running ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 shrink-0"
                onClick={stop}
                aria-label={t('asbot.chatPreview.stop')}
                title={t('asbot.chatPreview.stop')}
              >
                <Square className="size-3.5 fill-current" />
              </Button>
            ) : (
              <Button
                type="submit"
                size="icon"
                className="size-8 shrink-0"
                disabled={!chatDraft.trim()}
                aria-label={t('asbot.chatPreview.send')}
                title={t('asbot.chatPreview.send')}
              >
                <SendHorizontal className="size-4" />
              </Button>
            )}
          </div>
        </form>
      </div>
    );
  }

  return (
    <div
      data-guide={processor ? undefined : 'agent-event-debug'}
      className="flex h-full min-h-0 min-w-0 flex-col"
    >
      <div ref={transcriptRef} className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mb-3">
          <p className="text-sm font-medium">{t('agents.debugTranscript')}</p>
          <p className="text-xs text-muted-foreground">
            {t(
              processor
                ? 'agents.eventProcessor.debugDescription'
                : 'agents.debugTranscriptDescription',
            )}
          </p>
        </div>
        {entries.length === 0 ? (
          !processor && (
            <Alert className="my-4 bg-muted/20">
              <CircleHelp className="size-4" />
              <AlertTitle>{t('agents.debugEmptyTitle')}</AlertTitle>
              <AlertDescription>
                {t('agents.debugEmptyTranscript')}
              </AlertDescription>
            </Alert>
          )
        ) : (
          <div className="space-y-3">
            {visibleEntries.map((entry) => (
              <Alert
                key={entry.id}
                variant={
                  entry.direction === 'error' ? 'destructive' : 'default'
                }
                className={
                  entry.direction === 'output'
                    ? 'border-primary/20 bg-primary/5'
                    : entry.direction === 'input'
                      ? 'bg-muted/40'
                      : undefined
                }
              >
                {entry.direction === 'error' && <AlertCircle />}
                <div className="col-start-2 min-w-0">
                  <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="max-w-full overflow-hidden text-ellipsis"
                    >
                      {entry.eventType}
                    </Badge>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {entry.direction === 'output'
                        ? t(
                            processor
                              ? 'agents.eventProcessor.debugOutput'
                              : 'agents.debugAgentOutput',
                          )
                        : entry.direction === 'error'
                          ? t('common.error')
                          : t('agents.debugTestInput')}
                    </span>
                  </div>
                  {entryBody(entry)}
                </div>
              </Alert>
            ))}
          </div>
        )}
      </div>

      <div className="flex max-h-[60%] min-h-0 shrink-0 flex-col border-t">
        <div className="min-h-0 space-y-3 overflow-y-auto p-3">
          {supportedEventPatterns.length === 0 ? (
            <Alert className="bg-amber-500/5 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="size-4" />
              <AlertTitle>{t('agents.debugNoEventsTitle')}</AlertTitle>
              <AlertDescription>
                {t('agents.debugNoEventsDescription')}
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label>{t('agents.debugEventType')}</Label>
                <Select value={preset} onValueChange={selectPreset}>
                  <SelectTrigger
                    className="w-full"
                    aria-label={t('agents.debugEventType')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)]">
                    {eventGroups.map((group) => (
                      <SelectGroup key={group.namespace}>
                        <SelectLabel>
                          {eventGroupLabel(group.namespace, t)}
                        </SelectLabel>
                        {group.patterns.map((event) => (
                          <SelectItem
                            key={event}
                            value={event}
                            description={eventPatternDescription(event, t)}
                            className="py-2"
                          >
                            <EventSelectOptionContent
                              event={event}
                              label={eventPatternLabel(event, t)}
                            />
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                    {supportsCustomEvent && (
                      <SelectGroup>
                        <SelectLabel>
                          {t('agents.debugCustomEvent')}
                        </SelectLabel>
                        <SelectItem
                          value="custom"
                          description={t('bots.eventDescriptions.custom')}
                          className="py-2"
                        >
                          <EventSelectOptionContent
                            event="custom.event"
                            label={t('agents.debugCustomEvent')}
                          />
                        </SelectItem>
                      </SelectGroup>
                    )}
                  </SelectContent>
                </Select>
              </div>

              {preset === 'custom' && (
                <div className="space-y-1.5">
                  <Label htmlFor="agent-debug-custom-event">
                    {t('agents.debugCustomEventType')}
                  </Label>
                  <Input
                    id="agent-debug-custom-event"
                    value={customEventType}
                    onChange={(event) => setCustomEventType(event.target.value)}
                    placeholder="custom.event"
                  />
                </div>
              )}

              <AgentEventDataEditor
                key={eventType}
                eventType={eventType}
                processor={processor}
                custom={preset === 'custom'}
                value={eventDataText}
                onChange={setEventDataText}
              />

              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="group"
                  >
                    <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
                    {t('agents.debugMockOptions')}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <p className="my-2 text-xs text-muted-foreground">
                    {t('agents.debugMockOptionsHelp')}
                  </p>
                  <Textarea
                    aria-label={t('agents.debugMockOptions')}
                    value={mockOptionsText}
                    onChange={(event) => setMockOptionsText(event.target.value)}
                    className="min-h-24 font-mono text-xs"
                    spellCheck={false}
                  />
                </CollapsibleContent>
              </Collapsible>
            </>
          )}
        </div>
        {supportedEventPatterns.length > 0 && (
          <div className="shrink-0 px-3 pb-3">
            <Button
              type="button"
              className="w-full"
              disabled={!running && !eventDataValid}
              onClick={() => (running ? stop() : runDebugEvent())}
            >
              {running ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Play className="size-4" />
              )}
              {running
                ? t('agents.debugStop')
                : hasUnsavedChanges
                  ? t('agents.debugSaveAndRun')
                  : t('agents.debugRun')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
