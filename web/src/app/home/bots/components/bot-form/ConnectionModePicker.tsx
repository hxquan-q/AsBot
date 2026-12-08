import { useTranslation } from 'react-i18next';
import { Cable, Webhook } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { ConnectionMode } from './adapter-connection';

/** Webhook or persistent connection, for adapters that support both. */
export default function ConnectionModePicker({
  value,
  supported,
  onChange,
}: {
  value: ConnectionMode | null;
  supported: readonly ConnectionMode[];
  onChange: (mode: ConnectionMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-guide="bot-connection-mode"
      className="space-y-3 rounded-md border bg-muted/20 p-4"
    >
      <div>
        <h3 className="text-sm font-medium">{t('bots.connectionMode')}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {t('bots.connectionModeDescription')}
        </p>
      </div>
      <ToggleGroup
        type="single"
        value={value ?? ''}
        onValueChange={(next) => {
          if (next) onChange(next as ConnectionMode);
        }}
        variant="outline"
        className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2"
        spacing={3}
      >
        <ToggleGroupItem
          value="webhook"
          disabled={!supported.includes('webhook')}
          className="h-auto min-h-20 justify-start gap-3 whitespace-normal px-4 py-3 text-left data-[state=on]:border-blue-500/50 data-[state=on]:bg-blue-50 dark:data-[state=on]:bg-blue-500/10"
        >
          <Webhook className="size-5 shrink-0 text-primary" />
          <span>
            <span className="block font-medium">
              {t('bots.connectionWebhook')}
            </span>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {t('bots.connectionWebhookDescription')}
            </span>
          </span>
        </ToggleGroupItem>
        <ToggleGroupItem
          value="persistent"
          disabled={!supported.includes('persistent')}
          className="h-auto min-h-20 justify-start gap-3 whitespace-normal px-4 py-3 text-left data-[state=on]:border-blue-500/50 data-[state=on]:bg-blue-50 dark:data-[state=on]:bg-blue-500/10"
        >
          <Cable className="size-5 shrink-0 text-primary" />
          <span>
            <span className="block font-medium">
              {t('bots.connectionPersistent')}
            </span>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {t('bots.connectionPersistentDescription')}
            </span>
          </span>
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
