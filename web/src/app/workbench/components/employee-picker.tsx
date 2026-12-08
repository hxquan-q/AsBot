// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/AgentChatPicker.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: picks one of the employee's digital employees for a new
// task instead of opening an agent chat, so selecting is synchronous and the
// load error, retry, unread counts and agent statuses are dropped; the trigger
// is a chip in the composer, or the home composer's employee chip with the
// portrait and name (the approved cobalt draft); texts are translated.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotIcon, CheckIcon, ChevronDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { WorkbenchBot } from '../api';
import { EmployeeIcon } from './employee-icon';

interface EmployeePickerProps {
  bots: WorkbenchBot[];
  botUuid: string;
  onSelect: (botUuid: string) => void;
  /** `bar`: the home composer's chip with the employee's portrait. */
  variant?: 'chip' | 'bar';
}

export function EmployeePicker({
  bots,
  botUuid,
  onSelect,
  variant = 'chip',
}: EmployeePickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const picked = bots.find((bot) => bot.uuid === botUuid);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          data-testid="workbench-employee-picker"
          aria-label={t('workbench.home.pickBot')}
          className={
            variant === 'bar'
              ? 'bg-accent/70 text-foreground hover:bg-accent focus-visible:ring-ring/50 flex h-9 max-w-56 min-w-0 shrink-0 items-center gap-2 rounded-xl ps-1 pe-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2'
              : 'border-border text-foreground/80 hover:bg-accent hover:text-foreground flex h-7 max-w-60 min-w-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors'
          }
        >
          {variant === 'bar' && picked ? (
            <EmployeeIcon bot={picked} size="sm" />
          ) : (
            <BotIcon
              className={
                variant === 'bar' ? 'size-4 shrink-0' : 'size-3.5 shrink-0'
              }
              aria-hidden="true"
            />
          )}
          <span className="truncate">
            {picked?.name ?? t('workbench.home.pickBot')}
          </span>
          <ChevronDownIcon
            className="size-3 shrink-0 opacity-60"
            aria-hidden="true"
          />
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-md"
      >
        <div className="px-4 pt-4 pb-3">
          <DialogTitle>{t('workbench.home.pickBot')}</DialogTitle>
        </div>
        <Command>
          <CommandInput
            aria-label={t('workbench.picker.search')}
            placeholder={t('workbench.picker.search')}
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            <CommandEmpty>
              <div className="flex flex-col items-center gap-2 px-4">
                <span>
                  {bots.length
                    ? t('workbench.picker.noMatch')
                    : t('workbench.home.noBots')}
                </span>
                {bots.length ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSearch('')}
                  >
                    {t('workbench.picker.clear')}
                  </Button>
                ) : null}
              </div>
            </CommandEmpty>
            <CommandGroup>
              {bots.map((bot) => (
                <CommandItem
                  key={bot.uuid}
                  value={bot.uuid}
                  keywords={[bot.name, bot.description]}
                  onSelect={() => {
                    onSelect(bot.uuid);
                    setOpen(false);
                    setSearch('');
                  }}
                  className="gap-3 px-3 py-3"
                >
                  <EmployeeIcon bot={bot} size="md" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-medium">{bot.name}</span>
                    <span className="text-muted-foreground truncate text-xs">
                      {bot.description || t(`workbench.bots.kind.${bot.kind}`)}
                    </span>
                  </span>
                  <CheckIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      bot.uuid === botUuid ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
