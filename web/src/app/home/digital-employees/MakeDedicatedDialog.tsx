import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Loader2 } from 'lucide-react';
import type { Bot } from '@/app/infra/entities/api';
import { BotOption } from '@/app/home/components/entity-select/EntityOptions';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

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
          {channels.map((channel) => {
            const id = `move-${channel.uuid}`;
            return (
              <li key={channel.uuid} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={moved.includes(channel.uuid!)}
                  onCheckedChange={(checked) =>
                    setMoved((current) =>
                      checked === true
                        ? [...current, channel.uuid!]
                        : current.filter((uuid) => uuid !== channel.uuid),
                    )
                  }
                />
                <Label htmlFor={id} className="font-normal">
                  <BotOption bot={channel} />
                </Label>
              </li>
            );
          })}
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
