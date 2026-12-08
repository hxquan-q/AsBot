import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Loader2 } from 'lucide-react';
import type { Bot } from '@/app/infra/entities/api';
import { BotOption } from '@/app/home/components/entity-select/EntityOptions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CheckOption } from './DigitalEmployeeMenu';

/**
 * Before copying shared settings: which channels move along to the copy. A
 * channel of shared settings may belong to either digital employee, so none
 * is checked at first.
 */
export default function MakeDedicatedDialog({
  open,
  onOpenChange,
  channels,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: Bot[];
  busy: boolean;
  onConfirm: (moved: string[]) => void;
}) {
  const { t } = useTranslation();
  const [moved, setMoved] = useState<string[]>([]);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('asbot.digitalEmployees.makeDedicated')}</DialogTitle>
          <DialogDescription>
            {t('asbot.digitalEmployees.makeDedicatedChannels')}
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {channels.map((channel) => (
            <li key={channel.uuid}>
              <CheckOption
                id={`move-${channel.uuid}`}
                checked={moved.includes(channel.uuid!)}
                onChange={(checked) =>
                  setMoved((current) =>
                    checked
                      ? [...current, channel.uuid!]
                      : current.filter((uuid) => uuid !== channel.uuid),
                  )
                }
                title={<BotOption bot={channel} />}
              />
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(moved)}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Copy />}
            {t('asbot.digitalEmployees.makeDedicated')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
