import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Bot as BotIcon,
  Copy,
  Loader2,
  MoreHorizontal,
  Power,
  PowerOff,
  Trash2,
  Workflow,
} from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Bot } from '@/app/infra/entities/api';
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
import {
  detailRoute,
  errorMessage,
  primaryProcessor,
  quoteNames,
  sharingBots,
} from './model';

/**
 * The more menu of a digital employee, on its card and on its page: switch it
 * on or off, copy, delete, or open its bot or processor in the advanced pages.
 */
export default function DigitalEmployeeMenu({
  bot,
  bots,
  withToggle = false,
  onChanged,
  onDeleted,
}: {
  bot: Bot;
  /** Every bot of the workspace, to tell whether the processor is shared. */
  bots: Bot[];
  /** Adds the enable switch (the page header has its own). */
  withToggle?: boolean;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const processor = primaryProcessor(bot);
  const uuid = bot.uuid!;

  async function toggle() {
    setBusy(true);
    try {
      await httpClient.updateBot(uuid, { enable: !bot.enable });
      toast.success(
        t(bot.enable ? 'bots.disableConfirmed' : 'bots.enableConfirmed'),
      );
      onChanged();
    } catch (error) {
      showBotError(error, t('bots.setBotEnableError'), t);
    } finally {
      setBusy(false);
    }
  }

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
            className="relative z-10 size-8"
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
          {withToggle && (
            <DropdownMenuItem onSelect={() => void toggle()}>
              {bot.enable ? <PowerOff /> : <Power />}
              {t(
                bot.enable
                  ? 'asbot.digitalEmployees.disable'
                  : 'asbot.digitalEmployees.enable',
              )}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => void copy()}>
            <Copy />
            {t('asbot.digitalEmployees.copy')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() =>
              navigate(`/home/bots?id=${encodeURIComponent(uuid)}`)
            }
          >
            <BotIcon />
            {t('asbot.digitalEmployees.openBot')}
          </DropdownMenuItem>
          {processor && (
            <DropdownMenuItem
              onSelect={() =>
                navigate(
                  `/home/agents?id=${encodeURIComponent(processor.uuid)}`,
                )
              }
            >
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
  const shared = sharers.length > 0;
  // Only an Agent no other bot uses may go with it. A Chat is never deleted
  // here: it can be the workspace default or a schedule's target, which the
  // backend does not check before deleting it.
  const ownAgent = processor?.kind === 'agent' && !shared;
  const [withProcessor, setWithProcessor] = useState(true);
  const [deleting, setDeleting] = useState(false);

  async function confirm() {
    setDeleting(true);
    try {
      const result = await deleteDigitalEmployee(
        bot.uuid!,
        processor && ownAgent && withProcessor ? processor.uuid : null,
      );
      if (result) {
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t('asbot.digitalEmployees.deleteTitle', { name: bot.name })}
          </DialogTitle>
          <DialogDescription>
            {t('asbot.digitalEmployees.deleteDescription')}
          </DialogDescription>
        </DialogHeader>
        {processor &&
          (shared ? (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.deleteKeepsShared', {
                names: quoteNames(
                  t,
                  sharers.map((other) => other.name),
                ),
              })}
            </p>
          ) : !ownAgent ? (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.deleteKeepsChat')}
            </p>
          ) : (
            <div className="flex items-start gap-2">
              <Checkbox
                id="delete-processor"
                checked={withProcessor}
                onCheckedChange={(checked) =>
                  setWithProcessor(checked === true)
                }
              />
              <Label
                htmlFor="delete-processor"
                className="flex-col items-start gap-0.5 font-normal"
              >
                <span className="text-sm font-medium">
                  {t('asbot.digitalEmployees.deleteProcessor')}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('asbot.digitalEmployees.deleteProcessorHint')}
                </span>
              </Label>
            </div>
          ))}
        <DialogFooter>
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
            disabled={deleting}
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
