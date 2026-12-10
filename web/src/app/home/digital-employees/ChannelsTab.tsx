import { type ReactNode, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClearableInput } from '@/components/ui/clearable-input';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Info,
  Link2,
  Loader2,
  MoreHorizontal,
  Plus,
  Settings,
  Trash2,
  Unlink,
} from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Adapter, Bot } from '@/app/infra/entities/api';
import { SYSTEM_FIELD_PREFIX } from '@/app/infra/entities/form/dynamic';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { showBotError } from '@/app/home/bots/bot-error';
import {
  detectConnectionMode,
  fieldShown,
} from '@/app/home/bots/components/bot-form/adapter-connection';
import type { ScheduledTask } from '@/app/infra/entities/schedule';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import AddChannelDialog from './AddChannelDialog';
import AttachBotDialog from './AttachBotDialog';
import { SectionHeader } from '@/app/home/components/setting-row/SettingRow';
import { changeRoutes, isApplyFailure } from './actions';
import { useEmployeeSchedules } from './hooks';
import {
  type ProcessorRef,
  type Values,
  adapterConfigOf,
  channelBots,
  errorMessage,
  quoteNames,
  scheduleUses,
  servesOthers,
  withoutRoutesTo,
} from './model';

/** Field types that show something rather than hold a setting. */
const DISPLAY_TYPES = new Set([
  'webhook-url',
  'embed-code',
  'qr-code-login',
  'download-link',
]);

/** A required setting of the platform that is still empty. */
function missingSettings(bot: Bot, adapter: Adapter | undefined) {
  // Members without manage rights do not get the settings.
  if (!adapter || !bot.adapter_config) return [];
  const values = adapterConfigOf(bot);
  return adapter.spec.config.filter((item) => {
    if (!item.required || DISPLAY_TYPES.has(item.type)) return false;
    if (item.name.startsWith(SYSTEM_FIELD_PREFIX)) return false;
    if (!fieldShown(adapter.spec.config, values, item)) return false;
    const value = values[item.name] ?? item.default;
    return (
      value === undefined ||
      value === null ||
      value === '' ||
      (Array.isArray(value) && value.length === 0)
    );
  });
}

export function channelSettingsButtonId(uuid: string) {
  return `employee-channel-settings-${encodeURIComponent(uuid)}`;
}

/**
 * Where people reach the digital employee: the business system first, then
 * other platforms' bots whose messages go to it.
 */
export default function ChannelsTab({
  bot,
  bots,
  processor,
  adapters,
  canManage,
  onOpenSettings,
  onChanged,
  onOpenConnection,
}: {
  bot: Bot;
  bots: Bot[];
  processor: ProcessorRef | null;
  adapters: Adapter[] | null;
  canManage: boolean;
  onOpenSettings: (uuid: string) => void;
  /** Reloads the bots after a channel changed. */
  onChanged: () => void;
  /** Opens the business system settings of the digital employee. */
  onOpenConnection: () => void;
}) {
  const { t } = useTranslation();
  const channels = channelBots(bots, bot);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const attachTrigger = useRef<HTMLButtonElement>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [detaching, setDetaching] = useState<Bot | null>(null);
  const [deleting, setDeleting] = useState<Bot | null>(null);

  const adapterOf = (name: string) =>
    adapters?.find((adapter) => adapter.name === name);

  const [params, setParams] = useSearchParams();
  const query = params.get('channelSearch') ?? '';
  const needle = query.trim().toLowerCase();
  const matches = (name: string, channel: Bot) => {
    if (!needle) return true;
    const adapter = adapterOf(channel.adapter);
    return [
      name,
      channel.adapter,
      adapter && extractI18nObject(adapter.label),
    ].some((value) => value?.toLowerCase().includes(needle));
  };
  const workbenchName = t('asbot.digitalEmployees.workbenchChannel');
  const showWorkbench = matches(workbenchName, bot);
  const shownChannels = channels.filter((channel) =>
    matches(channel.name, channel),
  );
  async function run(channel: Bot, action: () => Promise<boolean | void>) {
    setPending(channel.uuid!);
    try {
      const applied = await action();
      if (applied === false)
        toast.warning(t('asbot.digitalEmployees.savedNotApplied'));
      else toast.success(t('asbot.digitalEmployees.saved'));
    } catch (error) {
      if (isApplyFailure(error)) {
        toast.warning(t('bots.applyFailed'), {
          description: errorMessage(error),
        });
      } else {
        showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
      }
    } finally {
      setPending(null);
      onChanged();
    }
  }

  async function detach() {
    if (!detaching || !processor) return;
    const channel = detaching;
    setDetaching(null);
    await run(channel, () =>
      changeRoutes(channel.uuid!, (bindings) =>
        withoutRoutesTo(bindings, processor.uuid),
      ),
    );
  }

  return (
    <>
      <Alert>
        <Info />
        <AlertDescription>
          {t('asbot.digitalEmployees.channelsAccessNotice')}
        </AlertDescription>
      </Alert>

      <section className="space-y-3">
        <SectionHeader
          title={t('asbot.digitalEmployees.channelsTitle')}
          hint={t('asbot.digitalEmployees.channelsHint')}
          action={
            canManage ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!processor}
                  ref={attachTrigger}
                  onClick={() => setAttachOpen(true)}
                >
                  <Link2 />
                  {t('asbot.digitalEmployees.attachBot')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!processor || adapters === null}
                  ref={addTrigger}
                  onClick={() => setAddOpen(true)}
                >
                  <Plus />
                  {t('asbot.digitalEmployees.addChannel')}
                </Button>
              </div>
            ) : undefined
          }
        />
        {(channels.length > 0 || query) && (
          <ClearableInput
            id="employee-channel-search"
            type="search"
            value={query}
            placeholder={t('asbot.digitalEmployees.searchExistingChannels')}
            aria-label={t('asbot.digitalEmployees.searchExistingChannels')}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setParams(
                (previous) => {
                  const next = new URLSearchParams(previous);
                  if (value) next.set('channelSearch', value);
                  else next.delete('channelSearch');
                  return next;
                },
                { replace: true, preventScrollReset: true, flushSync: true },
              );
            }}
          />
        )}
        {showWorkbench || shownChannels.length > 0 ? (
          <ul
            className="divide-y overflow-hidden rounded-lg border bg-card"
            aria-label={t('asbot.digitalEmployees.channelsTitle')}
          >
            {showWorkbench && (
              <ChannelRow
                bot={bot}
                adapter={adapterOf(bot.adapter)}
                name={workbenchName}
                anchor
                actions={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onOpenConnection}
                  >
                    <Settings />
                    {t('asbot.digitalEmployees.channelSettings')}
                  </Button>
                }
              />
            )}
            {shownChannels.map((channel) => (
              <ChannelRow
                key={channel.uuid}
                bot={channel}
                adapter={adapterOf(channel.adapter)}
                unverified={
                  adapters === null && Boolean(channel.adapter_config)
                }
                name={channel.name}
                actions={
                  <>
                    <Switch
                      checked={channel.enable ?? false}
                      disabled={!canManage || pending !== null}
                      aria-label={t('asbot.digitalEmployees.enableChannel', {
                        name: channel.name,
                      })}
                      onCheckedChange={(checked) =>
                        void run(channel, async () => {
                          await httpClient.updateBot(channel.uuid!, {
                            enable: checked,
                          });
                        })
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      id={channelSettingsButtonId(channel.uuid!)}
                      onClick={() => onOpenSettings(channel.uuid!)}
                    >
                      <Settings />
                      {t('asbot.digitalEmployees.channelSettings')}
                    </Button>
                    {canManage && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            disabled={pending !== null}
                            aria-label={t(
                              'asbot.digitalEmployees.channelMore',
                              {
                                name: channel.name,
                              },
                            )}
                          >
                            {pending === channel.uuid ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <MoreHorizontal />
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => setDetaching(channel)}
                          >
                            <Unlink />
                            {t('asbot.digitalEmployees.detachChannel')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setDeleting(channel)}
                          >
                            <Trash2 />
                            {t('asbot.digitalEmployees.deleteChannel')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </>
                }
              />
            ))}
          </ul>
        ) : (
          <p role="status" className="py-3 text-sm text-muted-foreground">
            {t('sidebar.searchEmpty')}
          </p>
        )}
        {!processor ? (
          <p className="text-sm text-muted-foreground">
            {t('asbot.digitalEmployees.channelsNeedProcessor')}
          </p>
        ) : (
          !needle &&
          channels.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.noChannels')}
            </p>
          )
        )}
      </section>

      {processor && adapters && addOpen && (
        <AddChannelDialog
          open
          onOpenChange={setAddOpen}
          returnFocus={() => addTrigger.current?.focus()}
          employee={bot}
          processor={processor}
          adapters={adapters}
          onChanged={onChanged}
        />
      )}
      {processor && attachOpen && (
        <AttachBotDialog
          open
          onOpenChange={setAttachOpen}
          onAddChannel={() => addTrigger.current?.click()}
          returnFocus={() => attachTrigger.current?.focus()}
          adapters={adapters}
          employee={bot}
          bots={bots}
          processor={processor}
          onChanged={onChanged}
        />
      )}
      <AlertDialog
        open={!!detaching}
        onOpenChange={(open) => !open && setDetaching(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {detaching &&
                t('asbot.digitalEmployees.detachTitle', {
                  name: detaching.name,
                })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('asbot.digitalEmployees.detachDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void detach();
              }}
            >
              {t('asbot.digitalEmployees.detachChannel')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {processor && deleting && (
        <DeleteChannelDialog
          channel={deleting}
          processor={processor}
          onClose={() => setDeleting(null)}
          onDeleted={onChanged}
        />
      )}
    </>
  );
}

/**
 * Deletes one channel's bot with the schedules that act or deliver through
 * it. A channel that also works for something else (another route target, a
 * plugin subscription, a schedule running another processor) is not deleted
 * here: it can only be moved out.
 */
function DeleteChannelDialog({
  channel,
  processor,
  onClose,
  onDeleted,
}: {
  channel: Bot;
  processor: ProcessorRef;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState(false);
  const { tasks, failed, reload } = useEmployeeSchedules(true);
  // Routes and plugins are known at once; schedules only once they are read.
  const busy = servesOthers(channel, processor.uuid, tasks ?? []);
  const doomed = (tasks ?? []).filter((task) =>
    scheduleUses(task).bots.includes(channel.uuid!),
  );

  async function confirm() {
    setDeleting(true);
    try {
      const failedTasks: ScheduledTask[] = [];
      for (const task of doomed) {
        try {
          await httpClient.deleteSchedule(task.uuid);
        } catch {
          failedTasks.push(task);
        }
      }
      // A schedule left behind would point at a deleted bot: keep the bot.
      if (failedTasks.length > 0) {
        toast.warning(t('asbot.digitalEmployees.schedulesNotDeleted'), {
          description: quoteNames(
            t,
            failedTasks.map((task) => task.name),
          ),
        });
      } else {
        await httpClient.deleteBot(channel.uuid!);
        toast.success(t('bots.deleteSuccess'));
      }
      onClose();
    } catch (error) {
      showBotError(error, t('bots.deleteError'), t);
    } finally {
      setDeleting(false);
      onDeleted();
    }
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !deleting) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('asbot.digitalEmployees.deleteChannelTitle', {
              name: channel.name,
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              busy
                ? 'asbot.digitalEmployees.deleteChannelBusy'
                : 'asbot.digitalEmployees.deleteChannelDescription',
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed ? (
          <div className="flex items-center gap-3 text-sm text-destructive">
            {t('asbot.digitalEmployees.deleteSchedulesUnchecked')}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void reload()}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          !busy &&
          doomed.length > 0 && (
            <div className="space-y-1 text-sm" data-testid="delete-schedules">
              <p>{t('asbot.digitalEmployees.deleteSchedules')}</p>
              <ul className="ml-6 list-disc text-muted-foreground">
                {doomed.map((task) => (
                  <li key={task.uuid}>{task.name}</li>
                ))}
              </ul>
            </div>
          )
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>
            {t('common.cancel')}
          </AlertDialogCancel>
          {!busy && (
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              // Deleting waits until it is known which schedules it would break.
              disabled={deleting || tasks === null}
              onClick={(event) => {
                event.preventDefault();
                void confirm();
              }}
            >
              {deleting && <Loader2 className="animate-spin" />}
              {t('asbot.digitalEmployees.deleteChannel')}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ChannelRow({
  bot,
  adapter,
  name,
  anchor = false,
  unverified = false,
  actions,
}: {
  bot: Bot;
  adapter: Adapter | undefined;
  name: string;
  /** The business system, which every digital employee has. */
  anchor?: boolean;
  unverified?: boolean;
  actions: ReactNode;
}) {
  const { t } = useTranslation();
  const missing = anchor ? [] : missingSettings(bot, adapter);
  const unfinished = missing.length > 0;
  const mode =
    adapter && bot.adapter_config
      ? detectConnectionMode(
          adapter.spec.config,
          adapterConfigOf(bot) as Values,
        )
      : null;
  const details = [
    adapter ? extractI18nObject(adapter.label) : bot.adapter,
    mode === 'webhook'
      ? t('bots.connectionWebhook')
      : mode === 'persistent'
        ? t('bots.connectionPersistent')
        : null,
  ].filter(Boolean);
  const status = unfinished ? 'warning' : bot.enable ? 'enabled' : 'disabled';
  return (
    <li
      data-testid="channel-row"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
    >
      <img
        src={httpClient.getAdapterIconURL(bot.adapter)}
        alt=""
        className="size-9 shrink-0 rounded-md border bg-background object-contain p-1"
      />
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium" title={name}>
            {name}
          </span>
          {anchor && (
            <Badge variant="secondary" className="font-normal">
              {t('asbot.digitalEmployees.defaultChannel')}
            </Badge>
          )}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {details.join(' · ')}
        </p>
        {unverified && (
          <p className="text-xs text-muted-foreground">
            {t('asbot.digitalEmployees.channelFieldsUnchecked')}
          </p>
        )}
        {unfinished && (
          <p className="mt-1 break-words text-xs text-muted-foreground">
            {t('asbot.digitalEmployees.channelMissingFields', {
              fields: missing
                .map((item) => extractI18nObject(item.label) || item.name)
                .join(t('asbot.digitalEmployees.fieldSeparator')),
            })}
          </p>
        )}
      </div>
      <Badge status={status} className="rounded-full font-normal">
        {t(
          unfinished
            ? 'asbot.digitalEmployees.channelUnfinished'
            : bot.enable
              ? 'asbot.digitalEmployees.enabled'
              : 'asbot.digitalEmployees.disabled',
        )}
      </Badge>
      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
        {actions}
      </div>
    </li>
  );
}
