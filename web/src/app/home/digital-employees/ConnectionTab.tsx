import { useTranslation } from 'react-i18next';
import { ArrowRight, Settings } from 'lucide-react';
import type { Agent, Bot, EventBinding } from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import { SubsetForm } from '@/app/home/components/runner-layout/RunnerConfigLayout';
import { SectionHeader } from '@/app/home/components/setting-row/SettingRow';
import EventSelectOptionContent from '@/app/home/components/event-patterns/EventSelectOptionContent';
import { eventPatternLabel } from '@/app/home/components/event-patterns/event-pattern-groups';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { Values } from './model';

/**
 * How the business system reaches the digital employee: the chat address and
 * the token settings, edited with the page's Save, and a read-only summary of
 * where its events go.
 */
export default function ConnectionTab({
  bot,
  fields,
  read,
  write,
  processors,
  canManage,
  onOpenSettings,
}: {
  bot: Bot;
  fields: IDynamicFormItemSchema[];
  read: () => Values;
  write: (next: Values) => void;
  /** Processor names for the route summary. */
  processors: Agent[];
  canManage: boolean;
  onOpenSettings: () => void;
}) {
  const { t } = useTranslation();
  const runtime = (bot.adapter_runtime_values ?? {}) as Values;
  const routes = bot.event_bindings ?? [];

  return (
    <>
      <section className="space-y-3">
        <SectionHeader
          title={t('asbot.digitalEmployees.connectionTitle')}
          hint={t('asbot.digitalEmployees.connectionHint')}
        />
        {/* The settings are masked for members without manage rights. */}
        {canManage ? (
          <div className="rounded-lg border bg-card p-4">
            <SubsetForm
              items={fields}
              read={read}
              write={write}
              systemContext={{
                bot_uuid: bot.uuid,
                webhook_url: String(runtime.webhook_full_url ?? ''),
                extra_webhook_url: String(runtime.extra_webhook_full_url ?? ''),
              }}
            />
          </div>
        ) : (
          <p
            className="text-sm text-muted-foreground"
            data-testid="digital-employee-masked"
          >
            {t('asbot.digitalEmployees.needsManage')}
          </p>
        )}
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={t('asbot.digitalEmployees.routesTitle')}
          hint={t('asbot.digitalEmployees.routesHint')}
          action={
            <Button variant="outline" size="sm" onClick={onOpenSettings}>
              <Settings />
              {t(
                canManage
                  ? 'asbot.digitalEmployees.editRoutes'
                  : 'asbot.digitalEmployees.viewRoutes',
              )}
            </Button>
          }
        />
        {routes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('asbot.digitalEmployees.noRoutes')}
          </p>
        ) : (
          <ul
            className="divide-y overflow-hidden rounded-lg border bg-card"
            data-testid="digital-employee-routes"
          >
            {routes.map((route, index) => (
              <RouteRow
                key={route.id ?? index}
                route={route}
                processors={processors}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function RouteRow({
  route,
  processors,
}: {
  route: EventBinding;
  processors: Agent[];
}) {
  const { t } = useTranslation();
  const conditions = (route.filters ?? []).map((filter) => {
    const { field, value } = filter as { field?: string; value?: unknown };
    if (field === 'chat_type' && value === 'person')
      return t('asbot.digitalEmployees.routePrivate');
    if (field === 'chat_type' && value === 'group')
      return t('asbot.digitalEmployees.routeGroup');
    if (field === 'is_at_bot' && value === true)
      return t('asbot.digitalEmployees.routeMentioned');
    return `${field} ${String((filter as Values).operator ?? '')} ${JSON.stringify(value)}`;
  });
  const target =
    route.target_type === 'discard'
      ? t('asbot.digitalEmployees.routeDiscard')
      : (processors.find((item) => item.uuid === route.target_uuid)?.name ??
        route.target_uuid);
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
      <EventSelectOptionContent
        event={route.event_pattern}
        label={eventPatternLabel(route.event_pattern, t)}
      />
      {conditions.map((condition) => (
        <Badge key={condition} variant="secondary" className="font-normal">
          {condition}
        </Badge>
      ))}
      <ArrowRight className="size-3.5 text-muted-foreground" />
      <span className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">
        {target}
      </span>
      {route.enabled === false && (
        <Badge variant="outline" className="font-normal">
          {t('asbot.digitalEmployees.routeOff')}
        </Badge>
      )}
    </li>
  );
}
