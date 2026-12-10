import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
  Adapter,
  Agent,
  Bot,
  EventBinding,
  WorkflowSummary,
} from '@/app/infra/entities/api';
import { showBotError } from '@/app/home/bots/bot-error';
import {
  BotOption,
  ProcessorOption,
  type ProcessorKind,
} from '@/app/home/components/entity-select/EntityOptions';
import { PageSearch } from '@/components/page/page-controls';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { saveRoutes } from './actions';
import {
  type ProcessorRef,
  isDigitalEmployee,
  movedMessageRoutes,
  primaryProcessor,
  quoteNames,
  routeMessagesTo,
  sendsMessagesTo,
} from './model';

function messageDestinations(bot: Bot | undefined) {
  const destinations = new Map<string, EventBinding>();
  for (const binding of movedMessageRoutes(bot?.event_bindings ?? [])) {
    destinations.set(`${binding.target_type}:${binding.target_uuid}`, binding);
  }
  return destinations;
}

/**
 * Makes a bot the workspace already has a channel of the digital employee:
 * its message routes are pointed here, keeping their ids and policies; its
 * other routes stay as they are.
 */
export default function AttachBotDialog({
  open,
  onOpenChange,
  returnFocus,
  onAddChannel,
  employee,
  adapters,
  bots,
  processor,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: () => void;
  onAddChannel: () => void;
  employee: Bot;
  adapters: Adapter[] | null;
  bots: Bot[];
  processor: ProcessorRef;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [updatedBots, setUpdatedBots] = useState<Record<string, Bot>>({});
  const [reviewId, setReviewId] = useState('');
  const openAddAfterClose = useRef(false);
  const [saving, setSaving] = useState(false);
  // Names of the processors and workflows its messages may go to now.
  const [processors, setProcessors] = useState<Agent[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  useEffect(() => {
    httpClient
      .getAgents()
      .then((response) => setProcessors(response.agents))
      .catch(() => setProcessors([]));
    httpClient
      .getWorkflows()
      .then((response) => setWorkflows(response.workflows))
      .catch(() => setWorkflows([]));
  }, []);

  const candidates = bots
    .map((bot) => updatedBots[bot.uuid!] ?? bot)
    .filter(
      (bot) => !isDigitalEmployee(bot) && !sendsMessagesTo(bot, processor),
    );
  const platformNames = new Map(
    adapters?.map((adapter) => [
      adapter.name,
      extractI18nObject(adapter.label),
    ]),
  );
  const platformName = (bot: Bot) =>
    platformNames.get(bot.adapter) || bot.adapter;
  function matches(bot: Bot, search: string) {
    const term = search.trim().toLocaleLowerCase();
    return [bot.name, bot.adapter, platformName(bot)].some((value) =>
      value.toLocaleLowerCase().includes(term),
    );
  }
  const visible = candidates.filter((bot) => matches(bot, query));
  const chosen = visible.find((bot) => bot.uuid === selected);
  // Where the message routes that move here lead now, one entry per target.
  const current = messageDestinations(chosen);
  const targets = [...current.values()].map((binding) => {
    const owners = bots.filter((bot) => {
      if (bot.uuid === employee.uuid || !isDigitalEmployee(bot)) return false;
      const owner = primaryProcessor(bot);
      return (
        owner?.kind === binding.target_type &&
        owner.uuid === binding.target_uuid
      );
    });
    const named =
      binding.target_type === 'workflow'
        ? workflows.find((item) => item.uuid === binding.target_uuid)
        : processors.find((item) => item.uuid === binding.target_uuid);
    return { binding, owners, named };
  });

  async function attach() {
    if (!chosen) return;
    setSaving(true);
    try {
      const latest = await httpClient.getBot(chosen.uuid!).then(
        ({ bot }) => bot,
        (error: unknown) => {
          if (
            error &&
            typeof error === 'object' &&
            'httpStatus' in error &&
            error.httpStatus === 404
          )
            return null;
          throw error;
        },
      );
      if (
        !latest ||
        isDigitalEmployee(latest) ||
        sendsMessagesTo(latest, processor)
      ) {
        toast.info(t('asbot.digitalEmployees.channelNoLongerAvailable'));
        onChanged();
        onOpenChange(false);
        return;
      }
      const destinations = messageDestinations(latest);
      if (
        latest.name !== chosen.name ||
        latest.adapter !== chosen.adapter ||
        Boolean(latest.enable) !== Boolean(chosen.enable) ||
        destinations.size !== current.size ||
        [...destinations.keys()].some((key) => !current.has(key))
      ) {
        setUpdatedBots((previous) => ({ ...previous, [chosen.uuid!]: latest }));
        setReviewId(chosen.uuid!);
        // Keep a renamed channel visible while the administrator reviews it.
        if (!matches(latest, query)) setQuery('');
        return;
      }
      const applied = await saveRoutes(
        chosen.uuid!,
        routeMessagesTo(t, latest.event_bindings ?? [], processor),
      );
      if (applied) toast.success(t('asbot.digitalEmployees.channelAttached'));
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
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (openAddAfterClose.current) onAddChannel();
          else returnFocus();
        }}
        className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-lg"
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{t('asbot.digitalEmployees.attachBot')}</DialogTitle>
          <DialogDescription className="max-h-[16dvh] overflow-y-auto break-words">
            {chosen
              ? t('asbot.digitalEmployees.attachSelectionDescription', {
                  channel: chosen.name,
                  employee: employee.name,
                })
              : t('asbot.digitalEmployees.attachBotDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="contents [@media(max-height:500px)]:block [@media(max-height:500px)]:min-h-0 [@media(max-height:500px)]:space-y-3 [@media(max-height:500px)]:overflow-y-auto">
          {candidates.length > 0 && (
            <fieldset disabled={saving} className="min-w-0 shrink-0">
              <PageSearch
                label={t('asbot.digitalEmployees.searchExistingChannels')}
                value={query}
                onChange={(next) => {
                  setQuery(next);
                  if (chosen && !matches(chosen, next)) setSelected('');
                }}
              />
            </fieldset>
          )}
          <div className="-mx-6 min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-1">
            {candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('asbot.digitalEmployees.noBotsToAttach')}
              </p>
            ) : visible.length === 0 ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t('sidebar.searchEmpty')}
              </p>
            ) : (
              <RadioGroup
                disabled={saving}
                value={selected}
                onValueChange={(uuid) => {
                  setSelected(uuid);
                  setReviewId('');
                }}
                className="gap-2"
                aria-label={t('asbot.digitalEmployees.attachBot')}
              >
                {visible.map((bot) => (
                  <Label
                    key={bot.uuid}
                    htmlFor={`attach-${bot.uuid}`}
                    className="flex cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2.5 font-normal has-[[data-state=checked]]:border-primary/60 has-[[data-state=checked]]:bg-primary/5"
                  >
                    <RadioGroupItem
                      id={`attach-${bot.uuid}`}
                      value={bot.uuid!}
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <BotOption bot={bot} />
                      <span className="block truncate pl-6 text-xs text-muted-foreground">
                        {platformName(bot)}
                      </span>
                    </span>
                    {!bot.enable && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {t('asbot.digitalEmployees.disabled')}
                      </span>
                    )}
                  </Label>
                ))}
              </RadioGroup>
            )}
          </div>
          {chosen && reviewId === chosen.uuid && (
            <p role="status" className="text-sm font-medium text-foreground">
              {t('asbot.digitalEmployees.channelPreviewChanged')}
            </p>
          )}
          {targets.length > 0 && (
            <Alert
              className="max-h-[24dvh] [@media(max-height:500px)]:max-h-none shrink-0 overflow-y-auto border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
              data-testid="attach-moves-from"
            >
              <AlertTriangle />
              <AlertDescription className="text-inherit">
                <p>{t('asbot.digitalEmployees.attachMovesFrom')}</p>
                <ul className="mt-1 space-y-1">
                  {targets.map(({ binding, owners, named }) => (
                    <li key={`${binding.target_type}:${binding.target_uuid}`}>
                      {owners.length > 0 ? (
                        t('asbot.digitalEmployees.attachTargetEmployee', {
                          names: quoteNames(
                            t,
                            owners.map((bot) => bot.name),
                          ),
                        })
                      ) : (
                        <ProcessorOption
                          kind={binding.target_type as ProcessorKind}
                          emoji={named?.emoji}
                          name={named?.name || binding.target_uuid}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter className="shrink-0 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          {candidates.length === 0 ? (
            <Button
              type="button"
              disabled={adapters === null}
              onClick={() => {
                openAddAfterClose.current = true;
                onOpenChange(false);
              }}
            >
              {t('asbot.digitalEmployees.addChannel')}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={!chosen || saving}
              onClick={() => void attach()}
            >
              {saving && <Loader2 className="animate-spin" />}
              {t('asbot.digitalEmployees.attachSubmit')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
