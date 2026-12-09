import LoadErrorState from '@/components/LoadErrorState';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ExternalLink, Loader2 } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Adapter, Bot } from '@/app/infra/entities/api';
import { getAdapterDocUrl } from '@/app/infra/entities/adapter-docs';
import { SYSTEM_FIELD_PREFIX } from '@/app/infra/entities/form/dynamic';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { showBotError } from '@/app/home/bots/bot-error';
import AdapterGallery from '@/app/home/bots/components/bot-form/AdapterGallery';
import ConnectionModePicker from '@/app/home/bots/components/bot-form/ConnectionModePicker';
import {
  type ConnectionMode,
  adapterEntity,
  adapterFormItems,
  adapterSystemContext,
  applyConnectionMode,
  connectionModeControllers,
  detectConnectionMode,
  getSupportedConnectionModes,
} from '@/app/home/bots/components/bot-form/adapter-connection';
import { NEW_BOT_COMMAND_SETTINGS } from '@/app/home/bots/components/bot-form/command-processors';
import DynamicFormComponent from '@/app/home/components/dynamic-form/DynamicFormComponent';
import { getDefaultValues } from '@/app/home/components/dynamic-form/DynamicFormItemConfig';
import ProactiveNotice from '@/app/home/components/proactive/ProactiveNotice';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createdBotUuid, isApplyFailure } from './actions';
import {
  BIZSYSTEM_ADAPTER,
  type ProcessorRef,
  type Values,
  errorMessage,
  withMessageRoutes,
} from './model';

/** Fields that only show something once the bot exists. */
const SETUP_TYPES = new Set(['webhook-url', 'embed-code', 'qr-code-login']);

interface Created {
  uuid: string;
  webhookUrl: string;
  extraWebhookUrl: string;
}

/**
 * Connects the digital employee to another platform in three steps: pick
 * the platform, name the bot and enter its credentials (the bot is created
 * switched off, its messages routed to this digital employee), then finish
 * the platform's setup and switch it on.
 */
export default function AddChannelDialog({
  open,
  onOpenChange,
  returnFocus,
  employee,
  processor,
  adapters,
  onChanged,
}: {
  open: boolean;
  returnFocus: () => void;
  onOpenChange: (open: boolean) => void;
  employee: Bot;
  processor: ProcessorRef;
  adapters: Adapter[];
  onChanged: () => void;
}) {
  const { t, i18n } = useTranslation();
  const choices = useMemo(
    () => adapters.filter((adapter) => adapter.name !== BIZSYSTEM_ADAPTER),
    [adapters],
  );
  const entities = useMemo(() => choices.map(adapterEntity), [choices]);
  const descriptions = useMemo(
    () =>
      Object.fromEntries(
        choices.map((adapter) => [
          adapter.name,
          extractI18nObject(adapter.description),
        ]),
      ),
    [choices],
  );

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [adapterName, setAdapterName] = useState('');
  const adapter = choices.find((item) => item.name === adapterName);
  const config = useMemo(() => adapter?.spec.config ?? [], [adapter]);
  const items = useMemo(() => adapterFormItems(config), [config]);
  const modes = useMemo(() => getSupportedConnectionModes(config), [config]);
  const [mode, setMode] = useState<ConnectionMode | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState(false);
  // The form's values are kept in a ref as it reports them; the state only
  // feeds the form when the connection mode changes them.
  const [values, setValues] = useState<Values>({});
  const valuesRef = useRef<Values>({});
  const validateRef = useRef<(() => Promise<boolean>) | null>(null);
  const [busy, setBusy] = useState(false);
  const [createdId, setCreatedId] = useState('');
  const [finishAttempt, setFinishAttempt] = useState(0);
  const [finishFailed, setFinishFailed] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  // Step 3 shows every setting once enabling found the setup unfinished.
  const [showAll, setShowAll] = useState(false);

  const nameId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const stepBody = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (step === 2) nameInput.current?.focus();
    else if (step === 3) progress.current?.focus();
    else if (adapterName)
      stepBody.current
        ?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
        ?.focus();
  }, [step, adapterName]);

  const reportValues = useCallback((next: object) => {
    valuesRef.current = next as Values;
  }, []);
  const keepValidate = useCallback((validate: () => Promise<boolean>) => {
    validateRef.current = validate;
  }, []);

  const label = adapter ? extractI18nObject(adapter.label) : '';
  const docUrl = getAdapterDocUrl(adapter?.spec.help_links, i18n.language);
  const controllers = connectionModeControllers(config);
  const setupNames = items
    .filter((item) => SETUP_TYPES.has(item.type))
    .map((item) => item.name);
  // Step 2 asks for the settings; step 3 shows only what needs the bot.
  const settingsHidden = [...controllers, ...setupNames];
  const finishHidden = [
    ...controllers,
    ...items
      .filter(
        (item) =>
          !SETUP_TYPES.has(item.type) ||
          item.name.startsWith(SYSTEM_FIELD_PREFIX),
      )
      .map((item) => item.name),
  ];
  // A login button fills credentials the settings step would ask for.
  const loginFillsSettings = items.some(
    (item) => item.type === 'qr-code-login',
  );

  function choose(next: string) {
    const chosen = choices.find((item) => item.name === next);
    if (!chosen) return;
    if (next === adapterName) {
      setStep(2);
      return;
    }
    validateRef.current = null;
    const defaults = getDefaultValues(chosen.spec.config) as Values;
    const supported = getSupportedConnectionModes(chosen.spec.config);
    const nextMode =
      supported.length === 1
        ? supported[0]
        : supported.length > 1
          ? detectConnectionMode(chosen.spec.config, defaults)
          : null;
    const start = nextMode
      ? applyConnectionMode(chosen.spec.config, defaults, nextMode)
      : defaults;
    setAdapterName(next);
    setMode(nextMode);
    setValues(start);
    valuesRef.current = start;
    setName(
      t('asbot.digitalEmployees.channelDefaultName', {
        employee: employee.name,
        platform: extractI18nObject(chosen.label),
      }),
    );
    setNameError(false);
    setStep(2);
  }

  function changeMode(next: ConnectionMode) {
    const changed = applyConnectionMode(config, valuesRef.current, next);
    setMode(next);
    setValues(changed);
    valuesRef.current = changed;
  }

  function showFinish(uuid: string) {
    validateRef.current = null;
    setValues(valuesRef.current);
    setCreatedId(uuid);
    setStep(3);
    onChanged();
  }

  useEffect(() => {
    if (!createdId) return;
    const controller = new AbortController();
    httpClient.getBot(createdId, { signal: controller.signal }).then(
      ({ bot }) => {
        if (controller.signal.aborted) return;
        const runtime = (bot.adapter_runtime_values ?? {}) as Values;
        setCreated({
          uuid: createdId,
          webhookUrl: String(runtime.webhook_full_url ?? ''),
          extraWebhookUrl: String(runtime.extra_webhook_full_url ?? ''),
        });
      },
      () => {
        if (!controller.signal.aborted) setFinishFailed(true);
      },
    );
    return () => controller.abort();
  }, [createdId, finishAttempt]);

  async function create() {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError(true);
      nameInput.current?.focus();
      return;
    }
    setBusy(true);
    try {
      if (
        !loginFillsSettings &&
        validateRef.current &&
        !(await validateRef.current())
      )
        return;
      // Explicit routes, so the backend does not bind the default Chat.
      const { uuid } = await httpClient.createBot({
        name: trimmed,
        description: '',
        adapter: adapterName,
        adapter_config: valuesRef.current,
        enable: false,
        event_bindings: withMessageRoutes(
          t,
          [],
          processor.uuid,
          processor.kind,
        ),
        plugin_processors: [],
        command_settings: NEW_BOT_COMMAND_SETTINGS,
      });
      showFinish(uuid);
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.addChannelFailed'), t);
      // A bot that was saved but not started exists all the same.
      const uuid = createdBotUuid(error);
      if (uuid) showFinish(uuid);
    } finally {
      setBusy(false);
    }
  }

  async function enable() {
    if (!created) return;
    if (validateRef.current && !(await validateRef.current())) {
      // The settings left empty, such as those a login was to fill, are
      // shown here so the setup can be finished without leaving.
      setShowAll(true);
      toast.error(t('asbot.digitalEmployees.channelSettingsIncomplete'));
      return;
    }
    setBusy(true);
    try {
      await httpClient.updateBot(created.uuid, {
        adapter_config: valuesRef.current,
        enable: true,
      });
      toast.success(t('asbot.digitalEmployees.channelEnabled'));
    } catch (error) {
      if (!isApplyFailure(error)) {
        showBotError(error, t('bots.setBotEnableError'), t);
        setShowAll(true);
        setBusy(false);
        return;
      }
      toast.warning(t('asbot.digitalEmployees.savedNotApplied'), {
        description: errorMessage(error),
      });
    }
    setBusy(false);
    onChanged();
    onOpenChange(false);
  }

  const stepTitle = t(`asbot.digitalEmployees.addChannelStep${step}`);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
        className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-3xl"
      >
        <DialogHeader className="shrink-0 pr-5">
          <DialogTitle>{t('asbot.digitalEmployees.addChannel')}</DialogTitle>
          <DialogDescription ref={progress} tabIndex={-1}>
            {t('asbot.digitalEmployees.addChannelProgress', {
              step,
              title: stepTitle,
            })}
          </DialogDescription>
        </DialogHeader>

        <div
          ref={stepBody}
          className="-mx-6 min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-1"
        >
          {step !== 3 && (
            <div hidden={step !== 1}>
              <AdapterGallery
                adapters={entities}
                descriptions={descriptions}
                value={adapterName}
                onSelect={choose}
                heading={false}
              />
            </div>
          )}

          {step > 1 && adapter && (
            <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3">
              <img
                src={httpClient.getAdapterIconURL(adapter.name)}
                alt=""
                className="size-10 shrink-0 rounded-md border bg-background object-contain p-1"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-sm font-medium">{label}</span>
                  {docUrl && (
                    <a
                      href={docUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      {t('bots.viewAdapterDocs')}
                      <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {descriptions[adapter.name]}
                </p>
                <ProactiveNotice adapter={adapter.name} />
              </div>
            </div>
          )}

          {step !== 3 && adapter && (
            <fieldset
              disabled={busy}
              hidden={step !== 2}
              className="min-w-0 space-y-5"
            >
              <div className="space-y-2">
                <Label htmlFor={nameId}>
                  {t('asbot.digitalEmployees.channelName')}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id={nameId}
                  ref={nameInput}
                  aria-required="true"
                  aria-describedby={nameError ? `${nameId}-error` : undefined}
                  value={name}
                  maxLength={100}
                  aria-invalid={nameError}
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameError(false);
                  }}
                />
                {nameError && (
                  <p
                    id={`${nameId}-error`}
                    className="text-xs text-destructive"
                  >
                    {t('asbot.digitalEmployees.nameRequired')}
                  </p>
                )}
              </div>
              {modes.length > 1 && (
                <ConnectionModePicker
                  value={mode}
                  supported={modes}
                  onChange={changeMode}
                />
              )}
              {items.length > 0 && (
                <DynamicFormComponent
                  key={`settings:${adapter.name}`}
                  itemConfigList={items}
                  hiddenItemNames={settingsHidden}
                  initialValues={values}
                  onSubmit={reportValues}
                  onValidate={keepValidate}
                  systemContext={adapterSystemContext({
                    webhookUrl: '',
                    extraWebhookUrl: '',
                    title: values.title,
                  })}
                />
              )}
              <p className="text-xs text-muted-foreground">
                {t('asbot.digitalEmployees.addChannelCreatesDisabled')}
              </p>
            </fieldset>
          )}

          {step === 3 &&
            !created &&
            (finishFailed || finishAttempt > 0 ? (
              <LoadErrorState
                compact
                title={t('asbot.digitalEmployees.channelSetupLoadFailed')}
                busy={!finishFailed}
                onRetry={() => {
                  progress.current?.focus();
                  setFinishFailed(false);
                  setFinishAttempt((attempt) => attempt + 1);
                }}
              />
            ) : (
              <p
                role="status"
                aria-busy="true"
                className="text-sm text-muted-foreground"
              >
                {t('common.loading')}
              </p>
            ))}
          {step === 3 && adapter && created && (
            <>
              <p className="text-sm">
                {t('asbot.digitalEmployees.addChannelFinishHint')}
              </p>
              <DynamicFormComponent
                key={`finish:${created.uuid}`}
                itemConfigList={items}
                hiddenItemNames={showAll ? controllers : finishHidden}
                initialValues={values}
                onSubmit={reportValues}
                onValidate={keepValidate}
                systemContext={adapterSystemContext({
                  botUuid: created.uuid,
                  webhookUrl: created.webhookUrl,
                  extraWebhookUrl: created.extraWebhookUrl,
                  title: values.title,
                })}
              />
            </>
          )}
        </div>

        <DialogFooter className="shrink-0">
          {step === 2 && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setStep(1)}
              >
                {t('asbot.digitalEmployees.previousStep')}
              </Button>
              <Button
                type="button"
                disabled={busy}
                onClick={() => void create()}
              >
                {busy && <Loader2 className="animate-spin" />}
                {t('asbot.digitalEmployees.createChannel')}
              </Button>
            </>
          )}
          {step === 3 && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                {t('asbot.digitalEmployees.enableLater')}
              </Button>
              <Button
                type="button"
                disabled={busy || !created}
                onClick={() => void enable()}
              >
                {busy && <Loader2 className="animate-spin" />}
                {t('asbot.digitalEmployees.enableChannelNow')}
              </Button>
            </>
          )}
          {step === 1 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
