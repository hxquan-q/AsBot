import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Bot as BotIcon,
  Copy,
  Loader2,
  MoreHorizontal,
  Trash2,
  Workflow,
} from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Bot } from '@/app/infra/entities/api';
import type { ScheduledTask } from '@/app/infra/entities/schedule';
import { BotOption } from '@/app/home/components/entity-select/EntityOptions';
import { showBotError } from '@/app/home/bots/bot-error';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  copyDigitalEmployee,
  createdBotUuid,
  deleteDigitalEmployee,
  showFailure,
} from './actions';
import { useEmployeeSchedules } from './hooks';
import {
  channelBots,
  detailRoute,
  errorMessage,
  primaryProcessor,
  quoteNames,
  referencesProcessorId,
  scheduleUses,
  servesOthers,
  sharingBots,
} from './model';

/**
 * The more menu of a digital employee's page: copy, delete, or open its bot
 * or processor in the advanced pages.
 */
export default function DigitalEmployeeMenu({
  bot,
  bots,
  onChanged,
  onDeleted,
  onOpenSettings,
  onOpenProcessor,
}: {
  bot: Bot;
  /** Every bot of the workspace, for its channels and shared settings. */
  bots: Bot[];
  onChanged: () => void;
  onDeleted: () => void;
  onOpenSettings: () => void;
  onOpenProcessor: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const processor = primaryProcessor(bot);
  const uuid = bot.uuid!;

  async function copy() {
    setBusy(true);
    try {
      const copied = await copyDigitalEmployee(uuid, t);
      toast.success(t('asbot.digitalEmployees.copied'));
      navigate(detailRoute(copied));
    } catch (error) {
      showFailure(error, t('asbot.digitalEmployees.copyFailed'), t);
      const created = createdBotUuid(error);
      if (created) navigate(detailRoute(created));
      else onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            disabled={busy}
            aria-label={t('asbot.digitalEmployees.more')}
            title={t('asbot.digitalEmployees.more')}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <MoreHorizontal className="size-4" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={() => void copy()}>
            <Copy />
            {t('asbot.digitalEmployees.copy')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onOpenSettings}>
            <BotIcon />
            {t('asbot.digitalEmployees.openBot')}
          </DropdownMenuItem>
          {processor && (
            <DropdownMenuItem onSelect={onOpenProcessor}>
              <Workflow />
              {t('asbot.digitalEmployees.openProcessor')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setDeleteOpen(true)}
          >
            <Trash2 />
            {t('common.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteDigitalEmployeeDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        bot={bot}
        bots={bots}
        onDeleted={onDeleted}
      />
    </>
  );
}

function DeleteDigitalEmployeeDialog({
  open,
  onOpenChange,
  bot,
  bots,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bot: Bot;
  bots: Bot[];
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const processor = primaryProcessor(bot);
  const sharers = sharingBots(bots, bot);
  const channels = channelBots(bots, bot);
  const [withChannels, setWithChannels] = useState(true);
  const [withProcessor, setWithProcessor] = useState(true);
  const [deleting, setDeleting] = useState(false);
  // Schedules that would fail once what they use is deleted.
  const {
    tasks,
    failed: tasksFailed,
    reload: loadTasks,
  } = useEmployeeSchedules(open);

  // With shared settings a channel may answer for another digital employee
  // as well, so no channel is deleted with it then. Otherwise a channel goes
  // only when it works for nothing else; the rest are kept.
  const removable =
    processor && sharers.length === 0 && tasks !== null
      ? channels.filter((channel) => !servesOthers(channel, processor, tasks))
      : [];
  const busyChannels =
    sharers.length === 0 && tasks !== null
      ? channels.filter((channel) => !removable.includes(channel))
      : [];
  const offerChannels = removable.length > 0;
  // Bots besides its channels that still send something to the processor.
  const otherUsers = processor
    ? bots.filter(
        (other) =>
          other.uuid !== bot.uuid &&
          !channels.includes(other) &&
          referencesProcessorId(other, processor.uuid),
      )
    : [];
  // Only an Agent no other bot uses may go with it, and only when its
  // channels go too: the backend refuses to delete a processor still routed
  // to. A Chat is never deleted here: it can be the workspace default or a
  // schedule's target, which the backend does not check before deleting it.
  const offerProcessor =
    processor?.kind === 'agent' &&
    otherUsers.length === 0 &&
    (channels.length === 0 ||
      (removable.length === channels.length && withChannels));
  const deletedChannels =
    offerChannels && withChannels
      ? removable.map((channel) => channel.uuid!)
      : [];
  const deletedProcessor =
    processor && offerProcessor && withProcessor ? processor.uuid : null;
  const doomed = (tasks ?? []).filter((task) => {
    const uses = scheduleUses(task);
    return (
      (deletedProcessor !== null &&
        uses.processors.some(
          (target) =>
            target.kind === 'agent' && target.uuid === deletedProcessor,
        )) ||
      uses.bots.some((uuid) => deletedChannels.includes(uuid))
    );
  });

  async function confirm() {
    setDeleting(true);
    try {
      const failed: ScheduledTask[] = [];
      for (const task of doomed) {
        try {
          await httpClient.deleteSchedule(task.uuid);
        } catch {
          failed.push(task);
        }
      }
      // What a remaining schedule still uses is kept, and so is the Agent
      // while a kept channel routes to it.
      const stillUsed = failed.map(scheduleUses);
      const keptChannels = deletedChannels.filter((uuid) =>
        stillUsed.some((uses) => uses.bots.includes(uuid)),
      );
      const keepProcessor =
        keptChannels.length > 0 ||
        stillUsed.some(
          (uses) =>
            deletedProcessor !== null &&
            uses.processors.some(
              (target) =>
                target.kind === 'agent' && target.uuid === deletedProcessor,
            ),
        );
      const result = await deleteDigitalEmployee(
        bot.uuid!,
        deletedChannels.filter((uuid) => !keptChannels.includes(uuid)),
        keepProcessor ? null : deletedProcessor,
      );
      if (failed.length > 0) {
        toast.warning(t('asbot.digitalEmployees.schedulesNotDeleted'), {
          description: quoteNames(
            t,
            failed.map((task) => task.name),
          ),
        });
      } else if (result) {
        toast.warning(t('asbot.digitalEmployees.deletedKeptProcessor'), {
          description: errorMessage(result.processorError),
        });
      } else {
        toast.success(t('bots.deleteSuccess'));
      }
      onOpenChange(false);
      onDeleted();
    } catch (error) {
      showBotError(error, t('bots.deleteError'), t);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!deleting) onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {t('asbot.digitalEmployees.deleteTitle', { name: bot.name })}
          </DialogTitle>
          <DialogDescription>
            {t('asbot.digitalEmployees.deleteDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto [overflow-wrap:anywhere]">
          {offerChannels && (
            <div className="space-y-2">
              <CheckOption
                id="delete-channels"
                checked={withChannels}
                onChange={setWithChannels}
                title={t('asbot.digitalEmployees.deleteChannels', {
                  count: removable.length,
                })}
                hint={t('asbot.digitalEmployees.deleteChannelsHint')}
              />
              <ul className="ml-6 space-y-1 text-sm">
                {removable.map((channel) => (
                  <li key={channel.uuid}>
                    <BotOption bot={channel} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {busyChannels.length > 0 && (
            <p
              className="text-sm text-muted-foreground"
              data-testid="delete-keeps-busy-channels"
            >
              {t('asbot.digitalEmployees.deleteKeepsBusyChannels', {
                names: quoteNames(
                  t,
                  busyChannels.map((channel) => channel.name),
                ),
              })}
            </p>
          )}
          {channels.length > 0 && sharers.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.deleteKeepsSharedChannels', {
                count: channels.length,
              })}
            </p>
          )}
          {processor &&
            (sharers.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('asbot.digitalEmployees.deleteKeepsShared', {
                  names: quoteNames(
                    t,
                    sharers.map((other) => other.name),
                  ),
                })}
              </p>
            ) : processor.kind !== 'agent' ? (
              <p className="text-sm text-muted-foreground">
                {t('asbot.digitalEmployees.deleteKeepsChat')}
              </p>
            ) : offerProcessor ? (
              <CheckOption
                id="delete-processor"
                checked={withProcessor}
                onChange={setWithProcessor}
                title={t('asbot.digitalEmployees.deleteProcessor')}
                hint={t('asbot.digitalEmployees.deleteProcessorHint')}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('asbot.digitalEmployees.deleteKeepsUsed')}
              </p>
            ))}
          {tasksFailed ? (
            <div className="flex items-center gap-3 text-sm text-destructive">
              {t('asbot.digitalEmployees.deleteSchedulesUnchecked')}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadTasks()}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : (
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
        </div>
        <DialogFooter className="shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={deleting}
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            // Deleting waits until it is known which schedules it would break.
            disabled={deleting || tasks === null}
            onClick={() => void confirm()}
          >
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
            {t('common.confirmDelete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A checkbox with a title and a line of explanation. */
export function CheckOption({
  id,
  checked,
  onChange,
  title,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
      />
      <Label htmlFor={id} className="flex-col items-start gap-0.5 font-normal">
        <span className="text-sm font-medium">{title}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </Label>
    </div>
  );
}
