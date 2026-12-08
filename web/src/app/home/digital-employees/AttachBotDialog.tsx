import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type {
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
import { changeRoutes } from './actions';
import {
  type ProcessorRef,
  isDigitalEmployee,
  movedMessageRoutes,
  primaryProcessor,
  quoteNames,
  routeMessagesTo,
  sendsMessagesTo,
} from './model';

/**
 * Makes a bot the workspace already has a channel of the digital employee:
 * its message routes are pointed here, keeping their ids and policies; its
 * other routes stay as they are.
 */
export default function AttachBotDialog({
  open,
  onOpenChange,
  employee,
  bots,
  processor,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Bot;
  bots: Bot[];
  processor: ProcessorRef;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState('');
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

  const candidates = bots.filter(
    (bot) => !isDigitalEmployee(bot) && !sendsMessagesTo(bot, processor.uuid),
  );
  const chosen = candidates.find((bot) => bot.uuid === selected);
  // Where the message routes that move here lead now, one entry per target.
  const current = new Map<string, EventBinding>();
  for (const binding of movedMessageRoutes(chosen?.event_bindings ?? []))
    if (binding.target_uuid !== processor.uuid)
      current.set(binding.target_uuid, binding);
  const targets = [...current.values()].map((binding) => {
    const owners = bots.filter(
      (bot) =>
        bot.uuid !== employee.uuid &&
        isDigitalEmployee(bot) &&
        primaryProcessor(bot)?.uuid === binding.target_uuid,
    );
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
      const applied = await changeRoutes(chosen.uuid!, (bindings) =>
        routeMessagesTo(t, bindings, processor),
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
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-lg">
        <DialogHeader className="shrink-0">
          <DialogTitle>{t('asbot.digitalEmployees.attachBot')}</DialogTitle>
          <DialogDescription>
            {t('asbot.digitalEmployees.attachBotDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-6 min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-1">
          {candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.noBotsToAttach')}
            </p>
          ) : (
            <RadioGroup
              value={selected}
              onValueChange={setSelected}
              className="gap-2"
              aria-label={t('asbot.digitalEmployees.attachBot')}
            >
              {candidates.map((bot) => (
                <Label
                  key={bot.uuid}
                  htmlFor={`attach-${bot.uuid}`}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2.5 font-normal has-[[data-state=checked]]:border-primary/60 has-[[data-state=checked]]:bg-primary/5"
                >
                  <RadioGroupItem id={`attach-${bot.uuid}`} value={bot.uuid!} />
                  <span className="min-w-0 flex-1 text-sm">
                    <BotOption bot={bot} />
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
          {targets.length > 0 && (
            <Alert
              className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
              data-testid="attach-moves-from"
            >
              <AlertTriangle />
              <AlertDescription className="text-inherit">
                <p>{t('asbot.digitalEmployees.attachMovesFrom')}</p>
                <ul className="mt-1 space-y-1">
                  {targets.map(({ binding, owners, named }) => (
                    <li key={binding.target_uuid}>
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
        <DialogFooter className="shrink-0">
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
            disabled={!chosen || saving}
            onClick={() => void attach()}
          >
            {saving && <Loader2 className="animate-spin" />}
            {t('asbot.digitalEmployees.attachSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
