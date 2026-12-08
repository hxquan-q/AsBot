import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { detectConnectionMode } from '@/app/home/bots/components/bot-form/adapter-connection';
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
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import AddChannelDialog from './AddChannelDialog';
import AttachBotDialog from './AttachBotDialog';
import { changeRoutes, setBotEnabled } from './actions';
import {
  type ProcessorRef,
  type Values,
  adapterConfigOf,
  channelBots,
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
function missingSetting(bot: Bot, adapter: Adapter | undefined) {
  // Members without manage rights do not get the settings.
  if (!adapter || !bot.adapter_config) return false;
  const values = adapterConfigOf(bot);
  return adapter.spec.config.some((item) => {
    if (!item.required || DISPLAY_TYPES.has(item.type)) return false;
    if (item.name.startsWith(SYSTEM_FIELD_PREFIX)) return false;
    const condition = item.show_if;
    if (condition) {
      const value =
        values[condition.field] ??
        adapter.spec.config.find((other) => other.name === condition.field)
          ?.default;
      const shown =
        condition.operator === 'eq'
          ? value === condition.value
          : condition.operator === 'neq'
            ? value !== condition.value
            : Array.isArray(condition.value) && condition.value.includes(value);
      if (!shown) return false;
    }
    const value = values[item.name];
    return (
      value === undefined ||
      value === null ||
      value === '' ||
      (Array.isArray(value) && value.length === 0)
    );
  });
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
  onChanged,
  onOpenConnection,
}: {
  bot: Bot;
  bots: Bot[];
  processor: ProcessorRef | null;
  adapters: Adapter[];
  canManage: boolean;
  /** Reloads the bots after a channel changed. */
  onChanged: () => void;
  /** Opens the business system settings of the digital employee. */
  onOpenConnection: () => void;
}) {
  const { t } = useTranslation();
  const channels = channelBots(bots, bot);
  const [addOpen, setAddOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{
    kind: 'detach' | 'delete';
    channel: Bot;
  } | null>(null);

  const adapterOf = (name: string) =>
    adapters.find((adapter) => adapter.name === name);

  async function run(channel: Bot, action: () => Promise<boolean>) {
    setPending(channel.uuid!);
    try {
      const applied = await action();
      if (!applied) toast.warning(t('asbot.digitalEmployees.savedNotApplied'));
      else toast.success(t('asbot.digitalEmployees.saved'));
    } catch (error) {
      showBotError(error, t('asbot.digitalEmployees.saveFailed'), t);
    } finally {
      setPending(null);
      onChanged();
    }
  }

  async function confirmAction() {
    if (!confirm || !processor) return;
    const { kind, channel } = confirm;
    setConfirm(null);
    if (kind === 'detach') {
      await run(channel, () =>
        changeRoutes(channel.uuid!, (bindings) =>
          withoutRoutesTo(bindings, processor.uuid),
        ),
      );
      return;
    }
    setPending(channel.uuid!);
    try {
      await httpClient.deleteBot(channel.uuid!);
      toast.success(t('bots.deleteSuccess'));
    } catch (error) {
      showBotError(error, t('bots.deleteError'), t);
    } finally {
      setPending(null);
      onChanged();
    }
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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">
              {t('asbot.digitalEmployees.channelsTitle')}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t('asbot.digitalEmployees.channelsHint')}
            </p>
          </div>
          {canManage && (
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!processor}
                onClick={() => setAttachOpen(true)}
              >
                <Link2 />
                {t('asbot.digitalEmployees.attachBot')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!processor}
                onClick={() => setAddOpen(true)}
              >
                <Plus />
                {t('asbot.digitalEmployees.addChannel')}
              </Button>
            </div>
          )}
        </div>
        <ul
          className="divide-y overflow-hidden rounded-lg border bg-card"
          aria-label={t('asbot.digitalEmployees.channelsTitle')}
        >
          <ChannelRow
            bot={bot}
            adapter={adapterOf(bot.adapter)}
            name={t('asbot.digitalEmployees.workbenchChannel')}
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
          {channels.map((channel) => (
            <ChannelRow
              key={channel.uuid}
              bot={channel}
              adapter={adapterOf(channel.adapter)}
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
                      void run(channel, () =>
                        setBotEnabled(channel.uuid!, checked),
                      )
                    }
                  />
                  <Button type="button" variant="ghost" size="sm" asChild>
                    <Link
                      to={`/home/bots?id=${encodeURIComponent(channel.uuid!)}`}
                    >
                      <Settings />
                      {t('asbot.digitalEmployees.channelSettings')}
                    </Link>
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
                          aria-label={t('asbot.digitalEmployees.channelMore', {
                            name: channel.name,
                          })}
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
                          onSelect={() =>
                            setConfirm({ kind: 'detach', channel })
                          }
                        >
                          <Unlink />
                          {t('asbot.digitalEmployees.detachChannel')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() =>
                            setConfirm({ kind: 'delete', channel })
                          }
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
        {!processor ? (
          <p className="text-sm text-muted-foreground">
            {t('asbot.digitalEmployees.channelsNeedProcessor')}
          </p>
        ) : (
          channels.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.noChannels')}
            </p>
          )
        )}
      </section>

      {processor && addOpen && (
        <AddChannelDialog
          open
          onOpenChange={setAddOpen}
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
          employee={bot}
          bots={bots}
          processor={processor}
          onChanged={onChanged}
        />
      )}
      <AlertDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm &&
                t(
                  confirm.kind === 'detach'
                    ? 'asbot.digitalEmployees.detachTitle'
                    : 'asbot.digitalEmployees.deleteChannelTitle',
                  { name: confirm.channel.name },
                )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm &&
                t(
                  confirm.kind === 'detach'
                    ? 'asbot.digitalEmployees.detachDescription'
                    : 'asbot.digitalEmployees.deleteChannelDescription',
                )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className={
                confirm?.kind === 'delete'
                  ? 'bg-destructive text-white hover:bg-destructive/90'
                  : undefined
              }
              onClick={(event) => {
                event.preventDefault();
                void confirmAction();
              }}
            >
              {confirm &&
                t(
                  confirm.kind === 'detach'
                    ? 'asbot.digitalEmployees.detachChannel'
                    : 'asbot.digitalEmployees.deleteChannel',
                )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ChannelRow({
  bot,
  adapter,
  name,
  anchor = false,
  actions,
}: {
  bot: Bot;
  adapter: Adapter | undefined;
  name: string;
  /** The business system, which every digital employee has. */
  anchor?: boolean;
  actions: ReactNode;
}) {
  const { t } = useTranslation();
  const unfinished = !anchor && missingSetting(bot, adapter);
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
      <div className="ml-auto flex items-center gap-1">{actions}</div>
    </li>
  );
}
